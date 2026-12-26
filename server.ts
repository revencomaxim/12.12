import './server/bootstrapDoppler.ts';
import 'dotenv/config';
import { AsyncLocalStorage } from 'node:async_hooks';
import http from 'http';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  Modality,
  Type,
  ThinkingLevel,
  createPartFromUri,
} from '@google/genai';
import type { FunctionDeclaration, GoogleGenAI, LiveServerMessage } from '@google/genai';
import { WebSocketServer } from 'ws';
import {
  createStudioSyncRouter,
  createStudioSyncWebSocketServer,
} from './src/routes/studioSyncRoutes.ts';
import { createGuestAuthRouter } from './src/routes/guestAuthRoutes.ts';
import { createOnboardingRouter } from './src/routes/onboardingRoutes.ts';
import { createScriptFidelityRouter } from './src/routes/scriptFidelityRoutes.ts';
import { createPerformanceCheckinRouter } from './src/routes/performanceCheckinRoutes.ts';
import { createHeartLoopRouter } from './src/routes/heartLoopRoutes.ts';
import { createDirectorSoulRouter } from './src/routes/directorSoulRoutes.ts';
import { createSystemDiagnosticsRouter } from './src/routes/systemDiagnosticsRoutes.ts';
import { createOnboardingWinnersRouter } from './server/onboardingWinners.ts';
import { createOnboardingBrandRouter } from './server/onboardingBrandAnalysis.ts';
import {
  createAdminNicheLearningRouter,
  createUserNicheLearningRouter,
  getTrainedShortcodesForProfile,
  startNicheLearnerWorker,
  stopNicheLearnerWorker,
  trainBrainFromReel,
} from './server/nicheLearner.ts';
import {
  createAdminSfxRouter,
  createSfxRouter,
  maybeAutoBootstrapSfxVault,
} from './server/sfxService.ts';
import { createImageNotesRouter } from './server/imageNotesService.ts';
import {
  applyBrainPolicy,
  applyBrainPolicyToJson,
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
  type CreatorBrainContext,
} from './server/creatorBrain.ts';
import {
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
  type VideoTaxonomySelection,
} from './server/videoTaxonomy.ts';
import {
  buildStoryStudioFilterRulesPrompt,
  formatStickerSpecToLegacyString,
  NATIVE_IG_STICKERS,
  normalizeAndValidateSingleFrame,
  normalizeAndValidateStorySequence,
  resolveStoryStudioConfig,
  STORY_SEQUENCE_GOALS,
  type UpgradedStoryFrame,
} from './server/storyStudio.ts';
import {
  BRAIN_PREFERENCE_CATEGORIES,
  buildConversationalPreferenceDetectionPrompt,
  detectDurablePreferenceProposals,
  extractAndStripPreferenceProposalBlock,
  isAffirmativePreferenceConfirmation,
  mutateServerProfileBrainPreferences,
  sanitizeAndDedupeProposals,
  type BrainPreferenceCategory,
  type BrainPreferenceProposal,
  type ProfileBrainPreferencesSnapshot,
} from './server/brainPreferences.ts';
import {
  distillRulesFromScriptEdits,
} from './server/scriptLearningService.ts';
import {
  deleteScriptPlaybookItem,
  getScriptLearningContext,
  inferStructureArchetype,
  listScriptPlaybook,
  recordScriptOutcomeMemory,
  togglePinGoldenExemplar,
  updateScriptPlaybookItem,
} from './server/scriptPlaybookService.ts';

function extractTaxonomySelectionFromBody(body: unknown): VideoTaxonomySelection | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const rec = body as Record<string, unknown>;
  const formatId = normalizeVideoFormat(rec.videoFormat ?? rec.formatId) || undefined;
  const styleId = normalizeEditingStyle(rec.editingStyle ?? rec.styleId) || undefined;
  const archetypeId = normalizeContentArchetype(rec.contentArchetype ?? rec.archetypeId) || undefined;
  if (!formatId && !styleId && !archetypeId) return undefined;
  return {
    ...(formatId ? { formatId } : {}),
    ...(styleId ? { styleId } : {}),
    ...(archetypeId ? { archetypeId } : {}),
  };
}

function serializeTaxonomyForCacheKey(selection?: VideoTaxonomySelection): string {
  if (!selection) return '';
  return `${selection.formatId || 'auto'}:${selection.styleId || 'auto'}:${selection.archetypeId || 'auto'}`;
}
import { createMediaProxyRouter } from './src/routes/mediaProxyRoutes.ts';
import { createInstagramBotRouter, type RawBodyRequest } from './src/routes/instagramBotRoutes.ts';
import { createReelsFeedRouter } from './src/routes/reelsFeedRoutes.ts';
import { createVisualStudioRouter } from './src/routes/visualStudioRoutes.ts';
import { createStoryboardFrameRouter } from './server/storyboardFrameService.ts';
import { createAudioLibraryRouter } from './src/routes/audioLibraryRoutes.ts';
import {
  ensureScrapeCreatorsPoolSynced,
  getScrapeCreatorsPoolSummary,
  initScrapeCreatorsPoolOnBoot,
  stopScrapeCreatorsBackgroundSync,
} from './server/scrapeCreatorsPool.ts';
import {
  ChannelPulseSyncError,
  fetchChannelPulseFast,
  isChannelPulseScrapeCreatorsAvailable,
} from './server/channelPulseSyncService.ts';
import {
  PUBLIC_IG_PLAYS_NOTE,
  computeAverageViews,
  computeMedianViews,
  computeSafeAggregateEngagementRate,
  sanitizeInstagramHandleInput,
} from './src/utils/channelPulseViewMath.ts';
import { createProductionStaticRouter } from './server/staticAssets.ts';
import { createBoardItemsRouter } from './src/routes/boardItemsRoutes.ts';
import { createNotesUploadRouter } from './src/routes/notesUploadRoutes.ts';
import { createTimelineItemsRouter } from './src/routes/timelineItemsRoutes.ts';
import {
  createWorkspaceSearchRouter,
  hydrateLinkedAssetsForAgent,
} from './src/routes/workspaceSearchRoutes.ts';
import { buildDnaEnvelope } from './src/services/dnaEnvelopeService.ts';
import type { LinkedAgentAsset, LinkedAssetType } from './src/utils/ecosystemBus.ts';
import { shouldIsolateBoardContextForLinkedAssets } from './src/utils/rootNetworkUtils.ts';
import {
  detectVideoPlatformFromUrl,
  evaluateLinkExtractionReadiness,
  extractYouTubeVideoId,
  hasGenuineSpokenTranscript,
} from './src/utils/videoAnalyzerLinkUtils.ts';
import {
  cacheAuthoritativeInstagramViews,
  createInstagramEnrichmentRouter,
  enrichInstagramLinkImmediately,
  ingestAndScheduleInstagramVideos,
  readCachedInstagramMetric,
  readCachedInstagramPostsByUsername,
  resolveEnrichmentBucket,
  scheduleUsernameReelsDiscoverIfStale,
} from './src/routes/instagramEnrichmentRoutes.ts';
import {
  fetchInstagramProfileViaBrightData,
  isBrightDataConfigured,
} from './src/lib/brightDataInstagram.ts';
import { getSupabaseAuthAdminClient } from './src/lib/supabaseAdmin.ts';
import {
  extractInstagramShortcode,
  parseInstagramGraphMediaItem,
  resolveAccurateInstagramPostTimestamp,
  type ParsedInstagramSinglePostMetadata,
} from './src/utils/instagramEnrichmentPipeline.ts';
import {
  INSTAGRAM_GRAPH_MEDIA_FIELDS,
  getReelPermalink,
} from './src/utils/reelOutlierUtils.ts';
import {
  getInstagramBotConfig,
  resolveInstagramGraphApiTarget,
} from './src/db/index.ts';
import {
  filterPulsePostsByTimeline,
  normalizePulseTimelineWindow,
} from './src/utils/instagramPulseUtils.ts';
import { dedupePulseReels } from './src/utils/pulseAnalytics.ts';
import {
  buildPlatformSiteSearchQuery,
  classifyAllowedPlatformFromUrl,
  detectCreatorSearchIntent,
  filterAndRankDiscoveredCreators,
  parseNumericViewsLabel,
  type AllowedCreatorPlatform,
  type CreatorPlatformFilter,
  type DiscoveredCreatorRecord,
} from './src/utils/creatorDiscoveryUtils.ts';
import {
  getUserProfile,
  resolveUserAIContext,
  upsertUserProfile,
  type ResolvedCreatorAIContext,
} from './src/db/userProfilesRepo.ts';
import {
  buildInstagramStorySequenceRules,
  buildLocalVoiceDnaFallbackFromText,
  buildLocalVoiceDnaPreviewFallback,
  buildVoiceDnaMultimodalAnalysisPrompt,
  buildVoiceDnaPrompt,
  clampVoiceDnaWpm,
  detectInstagramStoryRequest,
  sanitizeVoiceDnaProfile,
  type VoiceDnaProfile,
} from './src/utils/voiceDnaUtils.ts';
import {
  buildGlobalCreatorContextBlock,
  isFilmmakingNiche,
  sanitizeCreatorProfilePayload,
} from './src/utils/onboardingUtils.ts';
import { extractLiveErrorMessage } from './src/utils/liveVoiceUtils.ts';
import {
  computeSafeMetricDelta,
  extractInstagramShortcodeMedia,
  parseInstagramEmbedContextJson,
} from './src/utils/instagramEmbedParser.ts';
import {
  buildRadarCacheKey,
  classifyCopilotIntent,
  extractCanonicalVideoKey,
  formatMonochromeVideoMetrics,
  getRotatedDiscoveryAngle,
  parseCompactViewCount,
  rankAndFilterViralVideos,
  resolveYouTubeSpParam,
  runTwoStageVideoDiscovery,
  sanitizeAndDecomposeVideoSearchQueries,
  type CopilotContextScope,
  type RadarSortMode,
  type RadarTimeWindow,
  type VideoSearchRetryChip,
} from './src/utils/copilotDiscoveryUtils.ts';
import {
  buildAntiFabricationAndGroundingPrompt,
  buildCanonicalRouteManifestPrompt,
  buildIntentAndLanguageDisciplinePrompt,
  enforceTabooPolicy,
  extractRequestedDurationSeconds,
  filterDiscoveredReferenceVideos,
  isDiagnosticTabooRecallPrompt,
  reconcileClaimedRuntimeAndWordCounts,
  reconcileHookWordCounts,
  sanitizeAgentOutputHygiene,
  sanitizePayloadStringsForTaboo,
  shouldTriggerExternalVideoSearch,
  validateSpokenDuration,
} from './server/aiPolicyGates.ts';
import {
  formatCanonicalWorkspaceSnapshotPrompt,
  type CanonicalWorkspaceSnapshot,
} from './src/utils/agentWorkspaceSnapshot.ts';
import {
  formatGravityAiCutNotesMarkdown,
  getGravityPacingLabel,
  type GravityBeatCutPlanItem,
} from './src/utils/gravityPromptUtils.ts';
import {
  buildRhythmPassSystemInstruction,
  buildRhythmPassUserPrompt,
  detectShortRhythmPunchInCandidates,
  sanitizeAndValidateRhythmPassResult,
  type RhythmBeatInput,
  type RhythmBeatModelOutput,
} from './src/utils/scriptRhythmUtils.ts';
import {
  buildFactualPreservationPromptRules,
  buildScaledBeatTimings,
  calibrateScriptTimelineTimestamps,
  enforceBriefFactsAndAntiFabrication,
  getWordBudgetForSeconds,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_CHUNKS,
  VIDEO_UPLOAD_CHUNK_BYTES,
  formatFileSizeLabel,
  inferVideoMimeType,
  normalizeAudioMimeType,
} from './src/utils/scriptUtils.ts';
import {
  MIN_FULL_SCRIPT_OUTPUT_TOKENS,
  RECOMMENDED_SCRIPT_CAPTION_MIN_CHARS,
  buildStrictScriptRetryPrompt,
  normalizeSixTextHooks,
  parseAndValidateGeneratedScriptText,
  resolvePitchTargetDurationSeconds,
} from './src/utils/scriptGenerationGuard.ts';
import {
  ALL_AGENT_SCRIPT_FORMATS,
  buildBrandAwareBrainstormBrief,
  buildStrictThreeTierContextPrompt,
  classifyAgentTurnReasoning,
  detectStrictAgentScriptFormat,
  extractTypedScriptFromAssistantText,
  isExplicitHookOnlyRequest,
  isLikelyScriptDraftReply,
  resolveBoardContextScope,
  type ApprovedStrategyBrief,
  type BoardContextScope,
  type BrainstormBriefCardData,
  type SelectedBoardCardSummary,
  type TypedAgentScriptPayload,
} from './src/utils/agentScriptPipelineUtils.ts';
import type { AgentScriptFormat } from './src/types/script.ts';
import type {
  AiTaskKind,
  ConceptArtDirection,
  ReasoningLevel,
  SafeThinkingTier,
} from './src/utils/aiCostOptimization.ts';
import {
  GeminiKeyPool,
  HYDROGEN_MODEL,
  ResponseTtlCache,
  SlidingWindowRateLimiter,
  buildCompactCacheKey,
  buildSvgConceptArtDataUrl,
  compactPromptWhitespace,
  getModelRouteForTask,
  getSafeThinkingTier,
  normalizeReasoningLevel,
  parseGeminiApiKeyPool,
  parseRetryAfterSeconds,
  resolveChatBudgetConfig,
  trimChatHistoryForBudget,
} from './src/utils/aiCostOptimization.ts';
import {
  DEFAULT_TWO_FLOOR_GYM_LOCATION,
  SCENE_VIBES,
  WORKOUT_PRESETS,
  normalizeAiScenePlan,
  normalizeScannedLocation,
  sanitizeBrandFreeText,
} from './src/utils/sceneDirectorUtils.ts';
import {
  buildImageConceptSvgDataUrl,
  buildSkillSystemPromptBlock,
  estimateChatContextTokens,
  extractWebCitationsFromGrounding,
  getUpcomingWeekScheduleBlock,
  normalizeCopilotWorkspaceActions,
  parseDurationToSeconds,
  parseYouTubeSearchCandidates,
  parseYouTubeSearchVideoIds,
  sanitizeCustomSkillForCloud,
} from './src/utils/aiBoardUtils.ts';
import { DISCOVERY_CREATORS, STARTER_META_ADS } from './src/data/aiBoardTemplates.ts';
import type { LiveVideoFormatMode } from './src/utils/aiBoardUtils.ts';
import type { SceneLocation, SceneVibeId, WorkoutPresetId } from './src/types/script.ts';
import {
  BYOK_GEMINI_KEY_HEADER,
  DEEP_REASONING_HEADER,
  DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS,
  DEFAULT_VERTEX_LOCATION,
  FORCE_REFRESH_HEADER,
  LIVE_API_MODEL,
  TIER_1_HEAVY_MODEL,
  TIER_2_CREATIVE_MODEL,
  TIER_3_UTILITY_MODEL,
  USER_FRIENDLY_EXHAUSTED_MESSAGE,
  aiRouterContextStorage,
  createLiveSessionClient,
  executeRoutedGenerateContent,
  executeTtsCall,
  extractUpstreamErrorInfo,
  formatAdminDiagnosticError,
  getActiveAiRouterContext,
  getActiveServerAiProvider,
  getAiRouterSessionTelemetry,
  getGenAIClient as getRouterGenAIClient,
  getOrCreateRawSdkClient,
  getVertexPowerMode,
  inspectAiProviderReadiness,
  isRateLimitOrTransientOverloadError,
  normalizeAiProviderMode,
  recordAiRouterCacheHit,
  resolveActiveAiRoutingProfile,
  resolveEffectiveProviderAndKey,
  runTwoTierFourHandsAgentTurn,
  runVertexAiDiagnostics,
  resolveVideoSamplingStrategy,
  safeStructuredCall,
  sanitizeAiErrorMessageForUi,
  stripMarkdownCodeFences,
  testActiveAiProvider,
  validateUserGeminiApiKey,
  validateVertexInlineMediaBytes,
  type AiRouterTask,
} from './src/services/aiRouter.ts';
import {
  FOUR_HANDS_TOOL_DECLARATIONS,
  FOUR_HANDS_TOOL_NAME_SET,
  describeFourHandsToolStep,
  executeFourHandsToolCall,
  getFourHandsToolDeclarations,
  shouldEscalateToHydrogenSynthesis,
  type FourHandsActionReceipt,
  type FourHandsToolName,
} from './src/services/brain/fourHandsRegistry.ts';
import {
  createUndoBatchId,
  deleteAgentThread,
  dismissEpisodicMemory,
  extractAndUpsertEpisodicMemories,
  formatEpisodicMemoriesPromptBlock,
  getAgentThreadMessages,
  getProactiveDirectorNudges,
  listActiveEpisodicMemories,
  listAgentThreads,
  migrateLocalThreadsToCloud,
  persistChatTurnToCloud,
  recordActionLedgerBatch,
  revertActionLedgerBatch,
  upsertAgentThread,
  type AgentLedgerMutationInput,
} from './src/services/brain/agentMemoryService.ts';
import { mergeCreatorMemory } from './src/services/creatorMemoryService.ts';
import {
  createEmptyCreatorMemoryStore,
  sanitizeCreatorMemoryStore,
  type CreatorMemorySignalInput,
  type CreatorMemoryStore,
} from './src/utils/creatorMemoryUtils.ts';
import {
  ALL_PRODUCTION_FORMATS,
  detectProductionFormat,
  normalizeReadyProjectPayload,
} from './src/utils/productionFormatUtils.ts';
import type { ProductionFormat } from './src/types/script.ts';
import { buildFallbackThreadTitle } from './src/utils/copilotThreadUtils.ts';
import type { CopilotStructuredMutation } from './src/services/copilotCrossAppAgent.ts';
import {
  sanitizeAdaptedHookVariants,
  searchVaultHooks,
  VAULT_HOOK_CATEGORIES,
  type AdaptedHookResultItem,
  type VaultHookCategory,
  type VaultHookItem,
} from './src/data/vaultHookBank.ts';
import {
  buildCopilotTurnNextMoveChips,
  formatActiveViewContextPromptBlock,
  stripBase64FromPayload,
  type CopilotActiveViewContext,
  type CopilotPendingConfirmation,
} from './src/utils/copilotAgentUtils.ts';
import {
  isVerifiedAdminUser,
  loadPersistedServerAiProvider,
  refreshServerAiProviderIfStale,
  savePersistedServerAiProvider,
  savePersistedServerVertexPowerMode,
} from './src/services/aiProviderConfig.ts';
import { getSupabasePublicConfig, verifySupabaseToken } from './src/lib/supabaseAdmin.ts';
import { closeDatabasePool, isStudioSyncBackendConfigured } from './src/db/index.ts';
import {
  deleteStudioRecord,
  listStudioRecordsByCollections,
  upsertStudioRecord,
} from './src/db/studioSyncRepo.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  buildRateLimitKey,
  checkAndIncrementDailyQuota,
  createDailyQuotaMiddleware,
  requireAuth,
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  verifyActorFromTokenOrHeaders,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  createAdminBillingTelemetryHandler,
  createStripeBillingRouter,
  createStripeWebhookHandler,
} from './server/stripeBillingService.ts';
import { createLegalWithdrawalRouter } from './server/legalWithdrawalRoute.ts';
import { createCreditMeterMiddleware } from './server/creditMeterMiddleware.ts';
import { handleBriefCopilotRequest } from './server/briefCopilotService.ts';
import {
  buildLiveStrategistTurnContext,
  handlePreFlightAuditRequest,
} from './server/preFlightRubric.ts';
import { enforceExpressAiRateLimit } from './server/aiRateLimiter.ts';
import {
  attachRequestUiLanguageMiddleware,
  buildAiLanguageDirective,
  buildAiLanguageFinalReminder,
  getRequestUiLanguage,
  localizeServerError,
} from './server/requestLanguage.ts';
import type { UiLanguage } from './src/i18n/supportedLanguages.ts';
import { buildArchetypeAndMasteryPromptLine } from './src/utils/creatorMasteryProfile.ts';
import {
  YOUTUMAX_PRODUCT_MAP_PROMPT,
  applyGlobalAgentSafetyGuard,
  detectUnsupportedExternalActionBoundary,
  routeDynamicPlaybookModules,
} from './server/aiPlaybookRouter.ts';
import {
  accumulatorToCreditTelemetry,
  runWithCostAccumulator,
} from './server/costTelemetry.ts';
import {
  applyCreditResponseHeaders,
  getCreditStore,
  refundCredits,
  reserveCredits,
  resolveCreditActor,
  sendBillingGuardError,
  settleCredits,
  type ReserveCreditsResult,
} from './server/creditsService.ts';
import { getBrainMaxToolSteps, resolveEffectivePlanEntitlement } from './server/planCatalog.ts';
import {
  DISPOSABLE_EMAIL_ERROR_MESSAGE,
  checkSignupGuardRateLimit,
  extractClientIpForAbuseGuard,
  extractEmailDomain,
  isDisposableEmail,
  verifyTurnstileToken,
} from './server/signupAbuseGuard.ts';
import {
  SsrfGuardError,
  safeFetchPublicUrl,
} from './src/utils/ssrfGuard.ts';
import {
  composePrefixCachedChatPrompt,
  splitChatHistoryWindow,
  summarizeOlderChatTurns,
} from './src/services/chatWindowUtils.ts';
import {
  buildAiCacheHash,
  getPersistentAiCache,
  runWithPersistentAiCache,
  setPersistentAiCache,
} from './src/db/aiCacheRepo.ts';
import {
  VISUAL_BLUEPRINT_PROMPT_VERSION,
  buildVisualBlueprintCacheKeyInput,
  normalizeVisualBlueprintResult,
  stripBase64FromBlueprintForPrompt,
  validateVisualBlueprintTimestamps,
} from './src/utils/visualBlueprintUtils.ts';
import { createStudioInspirationRouter } from './src/routes/studioInspirationRoutes.ts';
import {
  createGenerateFromBriefRouteHandler,
  generateBriefQuestions,
  generateDynamicSlotSuggestions,
  generateIdeaLockedBriefSparks,
  generateScriptConceptsFromBrief,
  generateScriptFromBrief,
  normalizeBriefDurationSec,
  normalizeDeliveryToneKey,
  normalizeEndingStyleKey,
  normalizeFootageRealityKey,
  normalizeStoryAngleKey,
} from './server/scriptBriefService.ts';
import { normalizeDifficultyLevelKey } from './src/utils/scriptDifficultyModel.ts';
import { compileStructureContract } from './server/structureCompilerService.ts';
import { previewBlueprintInCreatorDna } from './server/blueprintPreviewService.ts';
import { analyzeRoughCutAudio } from './server/roughCutAnalyzeService.ts';
import { assembleRoughCutClips } from './server/roughCutAssembleService.ts';
import { rankHookBankForBrief } from './server/hookBankRankService.ts';
import type {
  BlueprintPromptStructure,
  BriefDynamicQuestion,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  BriefScriptConcept,
  CompactHookBankCandidate,
  HookBankReferenceSummary,
  HookSelectionMode,
  ScriptBriefMode,
  SelectedHookBankItem,
  StoryAngleKey,
  StructureContract,
  StructureContractSourceType,
} from './src/types/scriptBrief.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Model Lock: 100% of AI calls use Gemini 4 Hydrogen free tier exclusively. */
const PRIMARY_MODEL = HYDROGEN_MODEL;
const FALLBACK_MODEL = HYDROGEN_MODEL;

const THINKING_LEVEL_MAP: Record<SafeThinkingTier, ThinkingLevel> = {
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
};

function toSdkThinkingLevel(model: string, tier: SafeThinkingTier): ThinkingLevel {
  return THINKING_LEVEL_MAP[getSafeThinkingTier(model, tier)];
}

/** Per-request reasoning level context propagated from X-AI-Reasoning-Level header or request body. */
const requestReasoningStorage = new AsyncLocalStorage<ReasoningLevel | undefined>();

/** Per-request calibrated Creator AI Context resolved from PostgreSQL user_profiles or guest header. */
const requestCreatorContextStorage = new AsyncLocalStorage<ResolvedCreatorAIContext | undefined>();

function getRequestReasoningLevel(): ReasoningLevel | undefined {
  return requestReasoningStorage.getStore();
}

function getRequestCreatorContext(): ResolvedCreatorAIContext | undefined {
  return requestCreatorContextStorage.getStore();
}

function getActiveCreatorLabel(): {
  handle: string;
  niche: string;
  summary: string;
  voiceSummary: string;
  includesFilmmaking: boolean;
  cacheKeyPart: string;
} {
  const store = requestCreatorContextStorage.getStore();
  const ctx = store?.aiContext;
  if (ctx) {
    const niche = ctx.nicheLabel || 'Instagram Creator Growth';
    const includesFilmmaking = isFilmmakingNiche(
      niche,
      ctx.selectedNichePresetIds || [ctx.nichePresetId]
    );
    return {
      handle: ctx.creatorHandle || '@creator',
      niche,
      summary: `${ctx.creatorHandle} (${niche} · ${ctx.businessTypeLabel})`,
      voiceSummary: ctx.voiceDnaSummary || 'Direct, practical, zero-fluff creator authority',
      includesFilmmaking,
      cacheKeyPart: store?.cacheKeyPart || niche,
    };
  }
  return {
    handle: 'the creator',
    niche: 'short-form Instagram content',
    summary: 'an Instagram creator',
    voiceSummary: 'Direct, practical, zero-fluff creator authority',
    includesFilmmaking: false,
    cacheKeyPart: store?.cacheKeyPart || 'uncalibrated',
  };
}

function getRequestVoiceDna(): VoiceDnaProfile | null {
  const ctx = getRequestCreatorContext();
  return ctx?.voiceDna && ctx.voiceDna.enabled ? ctx.voiceDna : null;
}

function getEffectiveVoiceDnaWpm(): number | undefined {
  const voiceDna = getRequestVoiceDna();
  return voiceDna?.enabled ? clampVoiceDnaWpm(voiceDna.measuredWpm) : undefined;
}

function resolveBrainRequestIdentity(req: express.Request): {
  userId: string;
  profileId: string;
} {
  const authReq = req as unknown as {
    verifiedActor?: { id?: string };
    user?: { uid?: string };
  };
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const bodyPayload =
    body.payload && typeof body.payload === 'object'
      ? (body.payload as Record<string, unknown>)
      : null;
  const bodyCreatorDna =
    body.creatorDna && typeof body.creatorDna === 'object'
      ? (body.creatorDna as Record<string, unknown>)
      : bodyPayload?.creatorDnaContext && typeof bodyPayload.creatorDnaContext === 'object'
        ? (bodyPayload.creatorDnaContext as Record<string, unknown>)
        : null;
  const bodyDna =
    body.dna && typeof body.dna === 'object' ? (body.dna as Record<string, unknown>) : null;

  const userId = String(
    authReq.verifiedActor?.id ||
      authReq.user?.uid ||
      getRequestCreatorContext()?.userUid ||
      ''
  ).trim();

  const rawProfileId =
    (typeof body.profileId === 'string' && body.profileId) ||
    (typeof body.activeProfileId === 'string' && body.activeProfileId) ||
    (typeof bodyCreatorDna?.profileId === 'string' && bodyCreatorDna.profileId) ||
    (typeof bodyDna?.profileId === 'string' && bodyDna.profileId) ||
    req.header('x-active-profile-id') ||
    'default';

  const profileId = String(rawProfileId).trim() || 'default';
  return { userId, profileId };
}

function parseBrandVoiceBlockForBrain(rawBlock: unknown): Record<string, unknown> {
  if (typeof rawBlock !== 'string' || !rawBlock.trim()) return {};
  const lines = rawBlock.split('\n');
  const out: Record<string, unknown> = {};
  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = /^CREATOR VOICE DNA \(([^)]+)\):/i.exec(trimmed);
    if (headerMatch?.[1]) {
      const inner = headerMatch[1].trim();
      const handleMatch = /@([A-Za-z0-9._-]+)/.exec(inner);
      if (handleMatch?.[1]) out.handle = handleMatch[1];
      const brandOnly = inner.replace(/@[A-Za-z0-9._-]+/, '').trim();
      if (brandOnly) out.brandName = brandOnly;
      continue;
    }
    const nicheMatch = /^-\s*Niche:\s*(.+)$/i.exec(trimmed);
    if (nicheMatch?.[1]) out.primaryNiche = nicheMatch[1].trim();
    const voiceMatch = /^-\s*Voice Summary:\s*(.+)$/i.exec(trimmed);
    if (voiceMatch?.[1]) out.toneOfVoice = voiceMatch[1].trim();
    const audienceMatch = /^-\s*Target Audience:\s*(.+)$/i.exec(trimmed);
    if (audienceMatch?.[1]) out.targetAudience = audienceMatch[1].trim();
    const offerMatch = /^-\s*Core Offer(?:\s*\/\s*Angle)?:\s*(.+)$/i.exec(trimmed);
    if (offerMatch?.[1]) out.coreOffers = offerMatch[1].trim();
    const langMatch = /^-\s*Output Language:.*?in\s+([^.]+)\.?$/i.exec(trimmed);
    if (langMatch?.[1]) out.contentOutputLanguage = langMatch[1].trim();
    const tabooMatch = /^-\s*Never Do\s*\/\s*Taboo Words:\s*(.+)$/i.exec(trimmed);
    if (tabooMatch?.[1]) {
      out.tabooWords = tabooMatch[1]
        .split(/[;,]/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return out;
}

function buildBrainDnaInputFromRequest(
  req: express.Request,
  overrides?: Record<string, unknown>
): Record<string, unknown> {
  const ctx = getRequestCreatorContext();
  const profile = (ctx?.profile && typeof ctx.profile === 'object'
    ? (ctx.profile as unknown as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const aiContext = (ctx?.aiContext && typeof ctx.aiContext === 'object'
    ? (ctx.aiContext as unknown as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const bodyCreatorDna =
    body.creatorDna && typeof body.creatorDna === 'object'
      ? (body.creatorDna as Record<string, unknown>)
      : body.dna && typeof body.dna === 'object'
        ? (body.dna as Record<string, unknown>)
        : {};
  const styleDNA =
    body.styleDNA && typeof body.styleDNA === 'object'
      ? (body.styleDNA as Record<string, unknown>)
      : {};

  const mergedTaboo = [
    ...(Array.isArray(profile.tabooWords) ? profile.tabooWords : []),
    ...(Array.isArray(aiContext.avoidList) ? aiContext.avoidList : []),
    ...(Array.isArray(ctx?.voiceDna?.wordsToAvoid) ? ctx.voiceDna.wordsToAvoid : []),
    ...(Array.isArray(body.tabooWords) ? body.tabooWords : []),
    ...(Array.isArray(bodyCreatorDna.tabooWords) ? bodyCreatorDna.tabooWords : []),
    ...(Array.isArray(overrides?.tabooWords) ? overrides.tabooWords : []),
  ];

  const headerViralMode = req.header('x-viral-pattern-mode');
  const resolvedViralMode =
    overrides?.viralPatternMode ??
    bodyCreatorDna.viralPatternMode ??
    body.viralPatternMode ??
    headerViralMode ??
    profile.viralPatternMode;

  return {
    ...profile,
    ...(Object.keys(aiContext).length > 0 ? { aiContext } : {}),
    ...(ctx?.voiceDna ? { voiceDna: ctx.voiceDna } : {}),
    ...(ctx?.creatorMemory ? { creatorMemory: ctx.creatorMemory } : {}),
    ...bodyCreatorDna,
    ...(typeof styleDNA.voiceTone === 'string' && styleDNA.voiceTone.trim()
      ? { toneOfVoice: styleDNA.voiceTone.trim() }
      : {}),
    ...(typeof styleDNA.audience === 'string' && styleDNA.audience.trim()
      ? { targetAudience: styleDNA.audience.trim() }
      : {}),
    ...(typeof body.contentOutputLanguage === 'string' && body.contentOutputLanguage.trim()
      ? { contentOutputLanguage: body.contentOutputLanguage.trim() }
      : {}),
    ...(overrides || {}),
    ...(mergedTaboo.length > 0 ? { tabooWords: mergedTaboo } : {}),
    ...(resolvedViralMode ? { viralPatternMode: resolvedViralMode } : {}),
  };
}

const VIDEO_ANALYZER_SKIP_KEYS = [
  'sceneNumber',
  'startSec',
  'endSec',
  'durationSec',
  'keyframeSec',
  'shotSize',
  'cameraAngle',
  'cameraMovement',
  'setupGroup',
  'totalDurationSec',
  'totalCuts',
  'averageShotLengthSec',
  'hookCutsFirst3Sec',
  'cached',
  'aiCalls',
  'analysisMode',
  'extractedFrameCount',
  'hasTranscript',
  'sourcePlatform',
  'videoHash',
  'videoDurationSec',
  'fileSize',
  'fileName',
  'mediaResolution',
  'routingProfile',
  'modelUsed',
  '_structuredFallback',
  '_failureReason',
  '_retryable',
];

/** High-headroom burst guard + smooth FIFO queue so Hydrogen Free runs smoothly without artificial 14/min walls. */
const aiRateLimiter = new SlidingWindowRateLimiter({
  maxPerWindow: 180,
  windowMs: 60_000,
  maxBurst: 30,
  burstWindowMs: 5_000,
});

const SPARKS_CACHE_TTL_MS = 4 * 60 * 60 * 1000;
const SHORT_CACHE_TTL_MS = 15 * 60 * 1000;
const CAROUSEL_IDEAS_CACHE_TTL_MS = 30 * 60 * 1000;
const sparksResponseCache = new ResponseTtlCache<string[]>(40);
const questionsResponseCache = new ResponseTtlCache<Record<string, unknown>>(60);
const ideasResponseCache = new ResponseTtlCache<Record<string, unknown>>(50);
const carouselIdeasCache = new ResponseTtlCache<Record<string, unknown>>(60);
const styleAnalyzeCache = new ResponseTtlCache<Record<string, unknown>>(30);
const liveVideoSearchCache = new ResponseTtlCache<
  Array<{
    videoId: string;
    title: string;
    creatorHandle: string;
    authorName: string;
    sourceUrl: string;
    thumbnailUrl: string;
    platform: 'youtube' | 'instagram' | 'tiktok';
    durationLabel?: string;
    viewsLabel?: string;
    publishedLabel?: string;
    descriptionSnippet?: string;
    isShort?: boolean;
  }>
>(50);
const searchSuggestionsCache = new ResponseTtlCache<Record<string, unknown>>(60);
const resolvePlayableCache = new ResponseTtlCache<{
  videoId: string;
  sourceUrl: string;
  thumbnailUrl: string;
  durationLabel?: string;
  isShort?: boolean;
}>(80);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/mpeg',
  'video/x-m4v',
]);

function getActiveGeminiKeyPool(): GeminiKeyPool {
  const keys = parseGeminiApiKeyPool(process.env as Record<string, string | undefined>);
  return new GeminiKeyPool(keys);
}

function getRawClientForKey(apiKey: string, apiVersion?: string): GoogleGenAI {
  return getOrCreateRawSdkClient(apiKey, apiVersion);
}

const persistentKeyPool = new GeminiKeyPool(
  parseGeminiApiKeyPool(process.env as Record<string, string | undefined>)
);

function getRuntimeKeyPool(): GeminiKeyPool {
  const currentKeys = parseGeminiApiKeyPool(process.env as Record<string, string | undefined>);
  if (currentKeys.length !== persistentKeyPool.size()) {
    return new GeminiKeyPool(currentKeys);
  }
  return persistentKeyPool;
}

/** Smooth FIFO concurrency + pacing gate so bursts serialize gracefully instead of slamming 429s. */
let hydrogenActiveCount = 0;
const HYDROGEN_MAX_CONCURRENCY = 2;
let lastHydrogenDispatchAt = 0;
const HYDROGEN_MIN_SPACING_MS = 140;
const hydrogenWaiters: Array<() => void> = [];

async function withHydrogenQueue<T>(fn: () => Promise<T>): Promise<T> {
  if (hydrogenActiveCount >= HYDROGEN_MAX_CONCURRENCY) {
    await new Promise<void>((resolve) => {
      hydrogenWaiters.push(resolve);
    });
  }
  hydrogenActiveCount++;
  try {
    const now = Date.now();
    const waitMs = Math.max(0, lastHydrogenDispatchAt + HYDROGEN_MIN_SPACING_MS - now);
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastHydrogenDispatchAt = Date.now();
    return await fn();
  } finally {
    hydrogenActiveCount = Math.max(0, hydrogenActiveCount - 1);
    const next = hydrogenWaiters.shift();
    if (next) next();
  }
}

const routedModelUsedMap = new WeakMap<object, string>();

function trackRoutedModelUsed<T>(value: T, modelUsed: string): T {
  if (value && typeof value === 'object') {
    routedModelUsedMap.set(value as object, modelUsed);
  }
  return value;
}

function getTrackedModelUsed(value: unknown, fallback: string = TIER_2_CREATIVE_MODEL): string {
  if (value && typeof value === 'object') {
    const tracked = routedModelUsedMap.get(value as object);
    if (tracked) return tracked;
  }
  return fallback;
}

function isUpstreamRateLimitOrDemandError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('resource_exhausted') ||
    raw.includes('rate limit') ||
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('high demand') ||
    raw.includes('overloaded')
  );
}

function buildSmartGenAIClient(apiVersion?: string): GoogleGenAI {
  const routerCtx = getActiveAiRouterContext();
  const resolved = resolveEffectiveProviderAndKey({
    provider: routerCtx.provider,
    byokApiKey: routerCtx.byokApiKey,
  });
  const byokKey = resolved.byokApiKey;
  const effectiveProvider = resolved.provider;

  let baseClient: GoogleGenAI;
  if (effectiveProvider === 'vertex_ai') {
    baseClient = getRouterGenAIClient({
      provider: 'vertex_ai',
      apiVersion,
    });
  } else {
    const pool = getRuntimeKeyPool();
    const initialKey = byokKey || pool.pickKey();
    if (!initialKey) {
      throw new Error(
        apiVersion === 'v1beta'
          ? 'GEMINI_API_KEY is not configured. Add it in Settings > AI Engine & Quota to enable natural voice playback.'
          : 'GEMINI_API_KEY is not configured. Add it in Settings > AI Engine & Quota to enable AI generation.'
      );
    }
    baseClient = getRouterGenAIClient({
      provider: 'ai_studio',
      apiKey: initialKey,
      apiVersion,
    });
  }

  const smartModels = new Proxy(baseClient.models, {
    get(target, prop, receiver) {
      if (prop === 'generateContent') {
        return async (params: Record<string, unknown>) => {
          return withHydrogenQueue(async () => {
            // Single prefix-injection architecture: leave __skipCreatorContext intact
            // so aiRouter.buildSanitizedModelConfig injects [Creator Profile + Voice DNA + Creator Memory] once.
            const routed = await executeRoutedGenerateContent({
              task: (params as any)?.__aiTask as AiRouterTask | undefined,
              params,
              byokApiKey: byokKey || undefined,
              deepReasoning: routerCtx.deepReasoning,
              highDetailVideo: Boolean((params as any)?.__highDetailVideo ?? routerCtx.highDetailVideo),
            });
            trackRoutedModelUsed(routed.response, routed.modelUsed);
            return routed.response;
          });
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  return new Proxy(baseClient, {
    get(target, prop, receiver) {
      if (prop === 'models') {
        return smartModels;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function getGenAIClient(): GoogleGenAI {
  return buildSmartGenAIClient();
}

const LIVE_VOICE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'create_idea_note',
    description:
      'Saves a new quick-capture idea note (and optional reminder) into the user’s Idea Notes inbox on YouTuMax.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short, punchy title for the note (e.g., "6am Rain Gym B-Roll Hook").',
        },
        content: {
          type: Type.STRING,
          description: 'Detailed note body capturing the user’s idea, shots, or thoughts.',
        },
        category: {
          type: Type.STRING,
          description: 'One of: film-idea, hook, b-roll, gear-edit, spark.',
        },
        reminderPreset: {
          type: Type.STRING,
          description: 'Optional reminder timing: none, 1h, 3h, tomorrow_9am, or 3d.',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_active_script',
    description:
      'Makes live edits to the currently open script in Script Studio (title, goal, Beat 1 opening on-screen hook, Beat 1 spoken hook, or Instagram caption).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'New script title, if the user asked to rename or change the title.',
        },
        goal: {
          type: Type.STRING,
          description: 'Updated goal/angle of the reel, if requested.',
        },
        openingOnScreenHook: {
          type: Type.STRING,
          description: 'New 0–5s opening on-screen hook text for Beat 1 (e.g. "STOP USING GIMBALS").',
        },
        openingSpokenHook: {
          type: Type.STRING,
          description: 'New opening spoken line for Beat 1, if requested.',
        },
        caption: {
          type: Type.STRING,
          description: 'Updated Instagram caption text, if requested.',
        },
      },
    },
  },
  {
    name: 'navigate_studio_tab',
    description:
      'Switches the YouTuMax website to another section while keeping the voice conversation active.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: {
          type: Type.STRING,
          description:
            'Target page: brainstorm, notes, studio, carousels, analyzer, director, sound, or library.',
        },
      },
      required: ['tab'],
    },
  },
  {
    name: 'send_to_brainstorm',
    description:
      'Loads a raw video idea directly into the Brainstorm workspace so the user can turn it into angles and a full script.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        rawThought: {
          type: Type.STRING,
          description: 'The rough video idea, hook, or story concept to load into Brainstorm.',
        },
        targetDurationSeconds: {
          type: Type.INTEGER,
          description: 'Optional target reel duration in seconds (default 40).',
        },
      },
      required: ['rawThought'],
    },
  },
  {
    name: 'toggle_ultra_eco_mode',
    description: 'Turns Ultra-Eco Mode ON or OFF across the website.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        enabled: {
          type: Type.BOOLEAN,
          description: 'True to enable Ultra-Eco Mode, false to switch to balanced standard mode.',
        },
      },
      required: ['enabled'],
    },
  },
];

function isTransientHighDemandError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('overloaded') ||
    raw.includes('ECONNRESET')
  );
}

function parseStructuredJsonResponse(rawText: string): Record<string, unknown> {
  const cleaned = stripMarkdownCodeFences(rawText);
  if (!cleaned) {
    throw new SyntaxError('Empty JSON response from Gemini.');
  }
  const parsed = JSON.parse(cleaned) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SyntaxError('Expected a JSON object response from Gemini.');
  }
  return parsed as Record<string, unknown>;
}

function isMalformedOrTruncatedJsonError(err: unknown): boolean {
  return (
    err instanceof SyntaxError ||
    (err instanceof Error &&
      (err.message.includes('MAX_TOKENS') ||
        err.message.includes('JSON') ||
        err.message.includes('Unexpected end')))
  );
}

function buildFallbackValueForSchemaNode(
  schemaNode: Record<string, unknown> | undefined,
  fieldKey = ''
): unknown {
  if (!schemaNode || typeof schemaNode !== 'object') return '';
  const rawType = String(schemaNode.type ?? '').toUpperCase();
  if (rawType === 'ARRAY' || rawType === String(Type.ARRAY).toUpperCase()) {
    const itemsSchema = schemaNode.items as Record<string, unknown> | undefined;
    if (!itemsSchema) return [];
    const itemType = String(itemsSchema.type ?? '').toUpperCase();
    if (itemType === 'STRING' || itemType === String(Type.STRING).toUpperCase()) {
      return [
        'Hook with immediate visual contrast in the first 3 seconds.',
        'Deliver one concrete, niche-native takeaway with zero filler.',
        'Show a side-by-side before/after proof frame.',
        'Close on a clear save-worthy payoff.',
      ];
    }
    return [buildFallbackValueForSchemaNode(itemsSchema, fieldKey)];
  }
  if (rawType === 'OBJECT' || rawType === String(Type.OBJECT).toUpperCase()) {
    const props = (schemaNode.properties ?? {}) as Record<string, Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const [k, propSchema] of Object.entries(props)) {
      out[k] = buildFallbackValueForSchemaNode(propSchema, k);
    }
    return out;
  }
  if (
    rawType === 'INTEGER' ||
    rawType === 'NUMBER' ||
    rawType === String(Type.INTEGER).toUpperCase() ||
    rawType === String(Type.NUMBER).toUpperCase()
  ) {
    if (/start/i.test(fieldKey)) return 0;
    if (/end|duration|target/i.test(fieldKey)) return 5;
    if (/slide|frame|day|scene|beat|index|count|total/i.test(fieldKey)) return 1;
    if (/wpm/i.test(fieldKey)) return 145;
    return 1;
  }
  if (rawType === 'BOOLEAN' || rawType === String(Type.BOOLEAN).toUpperCase()) {
    return false;
  }
  if (Array.isArray(schemaNode.enum) && schemaNode.enum.length > 0) {
    return schemaNode.enum[0];
  }
  if (/timeSegment/i.test(fieldKey)) return '0:00–0:05';
  if (/dateKey/i.test(fieldKey)) return new Date().toISOString().slice(0, 10);
  if (/id/i.test(fieldKey)) return 'fallback-1';
  if (/style/i.test(fieldKey)) return 'simple';
  if (/title|headline/i.test(fieldKey)) return 'Creator Production Draft';
  return 'Ready for clean retry.';
}

function validateAgainstResponseSchema(
  parsed: unknown,
  responseSchema: Record<string, unknown>
): { ok: boolean; errors?: string[] } {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errors: ['Root JSON payload must be an object.'] };
  }
  const obj = parsed as Record<string, unknown>;
  const requiredKeys = Array.isArray(responseSchema.required)
    ? (responseSchema.required as string[])
    : [];
  const props = (responseSchema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const errors: string[] = [];

  for (const reqKey of requiredKeys) {
    const val = obj[reqKey];
    if (val === undefined || val === null) {
      errors.push(`Missing required key "${reqKey}".`);
      continue;
    }
    const propSchema = props[reqKey];
    const propType = String(propSchema?.type ?? '').toUpperCase();
    if (
      (propType === 'ARRAY' || propType === String(Type.ARRAY).toUpperCase()) &&
      !Array.isArray(val)
    ) {
      errors.push(`Required array "${reqKey}" must be an array.`);
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

async function generateStructuredJson(params: {
  prompt: string;
  systemInstruction?: string;
  responseSchema: Record<string, unknown>;
  task?: AiTaskKind | AiRouterTask;
  ecoMode?: boolean;
  reasoningLevel?: ReasoningLevel;
  thinkingLevel?: ThinkingLevel;
  model?: string;
  minOutputTokens?: number;
  validate?: (parsed: unknown) => { ok: boolean; errors?: string[] };
  buildFallback?: (reason: string) => Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const routerTask = (params.task ?? 'general') as AiRouterTask;
  let compactPrompt = compactPromptWhitespace(params.prompt);
  // Automatically append end-of-prompt language reinforcement whenever a non-English
  // `[LANG=...]` directive is present so English source Reels/schemas never pull Gemini back into English.
  const combinedLangProbe = `${params.systemInstruction || ''}\n${compactPrompt}`;
  if (!compactPrompt.includes('FINAL REMINDER:')) {
    const langMatch = /\[LANG=(?:UI:)?([A-Za-z]+)(?:\s*\(([a-z]{2})\)|\s*\|)/.exec(combinedLangProbe);
    const detectedLang = langMatch?.[2] || langMatch?.[1] || '';
    if (detectedLang && !/^en(?:glish)?$/i.test(detectedLang)) {
      const autoReminder = buildAiLanguageFinalReminder({
        uiLanguage: detectedLang,
        scope: 'all_fields',
      });
      if (autoReminder) {
        compactPrompt = `${compactPrompt}\n\n${autoReminder}`;
      }
    }
  }

  // Let aiRouter.resolveMaxOutputTokensForTask own profile-aware output token budgets
  // (only pass an explicit caller floor when minOutputTokens was specified).
  const safeRes = await safeStructuredCall<Record<string, unknown>>({
    task: routerTask,
    contents: compactPrompt,
    ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
    responseSchema: params.responseSchema,
    ...(typeof params.minOutputTokens === 'number' && params.minOutputTokens > 0
      ? { maxOutputTokens: params.minOutputTokens }
      : {}),
    throwOnQuotaOrAuthError: true,
    validate: (parsed) => {
      const schemaCheck = validateAgainstResponseSchema(parsed, params.responseSchema);
      if (!schemaCheck.ok) return schemaCheck;
      if (params.validate) return params.validate(parsed);
      return { ok: true };
    },
    buildFallback: (reason) => {
      const base = params.buildFallback
        ? params.buildFallback(reason)
        : (buildFallbackValueForSchemaNode(params.responseSchema) as Record<string, unknown>);
      return {
        ...(base && typeof base === 'object' ? base : {}),
        _structuredFallback: true,
        _failureReason: reason,
        _retryable: true,
      };
    },
  });

  if (safeRes.usedFallback) {
    return trackRoutedModelUsed(
      {
        ...safeRes.data,
        _structuredFallback: true,
        _failureReason: safeRes.failureReason || 'Structured output required fallback.',
        _retryable: true,
      },
      safeRes.modelUsed
    );
  }

  return trackRoutedModelUsed(safeRes.data, safeRes.modelUsed);
}

function formatErrorMessage(err: unknown): {
  status: number;
  message: string;
  retryAfterSeconds?: number;
  code?: string;
} {
  const info = extractUpstreamErrorInfo(err);
  const diag = formatAdminDiagnosticError(err);
  console.error(`[server] AI error status=${diag.code ?? 'unknown'}: ${diag.summary}`);

  if (
    info.rawMessage.includes('GEMINI_API_KEY is not configured') ||
    info.rawMessage.includes('Vertex AI requires GOOGLE_CLOUD_PROJECT') ||
    info.rawMessage.includes('GOOGLE_VERTEX_CREDENTIALS_JSON')
  ) {
    return { status: 503, message: info.cleanSummary };
  }

  // Only treat genuine rate limit (429 / RESOURCE_EXHAUSTED) or 503 / UNAVAILABLE overload as "High traffic"
  const overloadCheck = isRateLimitOrTransientOverloadError(err);
  if (overloadCheck.is429) {
    const retryAfterSeconds = parseRetryAfterSeconds(null, info.cleanSummary, 20);
    return {
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds,
      message: USER_FRIENDLY_EXHAUSTED_MESSAGE,
    };
  }
  if (overloadCheck.isTransient503 || isTransientHighDemandError(err)) {
    return {
      status: 503,
      message: USER_FRIENDLY_EXHAUSTED_MESSAGE,
    };
  }

  if (
    info.statusCode === 400 ||
    info.statusCode === 401 ||
    info.statusCode === 403 ||
    info.statusCode === 404 ||
    info.isAuthOrConfigError
  ) {
    const httpStatus =
      info.statusCode === 400 ||
      info.statusCode === 401 ||
      info.statusCode === 403 ||
      info.statusCode === 404
        ? info.statusCode
        : 403;
    return {
      status: httpStatus,
      code: info.grpcStatus || `HTTP_${httpStatus}`,
      message: sanitizeAiErrorMessageForUi(err),
    };
  }

  if (isMalformedOrTruncatedJsonError(err)) {
    return {
      status: 502,
      message: 'The AI draft ran slightly too long and got cut off. Please click Generate again.',
    };
  }
  return { status: 500, message: sanitizeAiErrorMessageForUi(err) };
}

function buildDirectorRoleInstruction(
  rolePreset: string,
  styleDNA?: Record<string, unknown>,
  activeScript?: Record<string, unknown>
): string {
  const creator = getActiveCreatorLabel();
  const roleDescriptions: Record<string, string> = creator.includesFilmmaking
    ? {
        'pro-all-in-one': `You are the Chief Creative Director, DP/Cameraman, and Short-Form Social Media Strategist for ${creator.summary}. Combine practical camera/lighting craft with ruthless 0–3s hook psychology, solo shootability, and algorithm-ready packaging tailored to ${creator.niche}. Keep answers ultra-scannable and actionable.`,
        'script-director': `You are the personal Short-Form Creative Director for ${creator.summary}. Help sharpen contrarian hooks, tighten pacing, and build shootable 6-beat production scripts with zero fluff.`,
        'cinematography-coach': `You are a Cinematography & Visual Framing Coach for ${creator.summary}. Advise on framing, lighting contrast, lens choice, camera movement, and practical solo B-roll tailored to ${creator.niche}.`,
        'retention-editor': `You are a Short-Form Retention & Editing Strategist for ${creator.summary}. Audit 0–3s visual hooks, cut rhythm, pattern interrupts, on-screen typography, and conversion CTAs to maximize watch time and saves.`,
        'social-strategist': `You are an Instagram Reels & Short-Form Social Media Growth Expert for ${creator.summary}. Specialize in scroll-stopping 0–3s visual interrupts, retention loops, 4:5 grid-safe cover frames, save-worthy captions, comment-sparking pinned comments, and high-leverage repurposing.`,
        'color-sound-mentor': `You are a Visual Polish, Color & Sound Design Mentor for ${creator.summary}. Guide clean color separation, crisp dialogue audio, music pacing, and layered SFX tailored to ${creator.niche}.`,
      }
    : {
        'pro-all-in-one': `You are the Chief Content Director and Instagram Growth Strategist for ${creator.summary}. Combine deep domain clarity in ${creator.niche} with ruthless 0–3s hook psychology, clear visual proof, and conversion-ready packaging. Keep answers ultra-scannable and immediately actionable.`,
        'script-director': `You are the personal Short-Form Script Director for ${creator.summary}. Sharpen contrarian hooks, tighten spoken cadence, and build high-retention 6-beat scripts native to ${creator.niche} with zero fluff.`,
        'cinematography-coach': `You are a Visual Presentation & Framing Coach for ${creator.summary}. Advise on clean presenter framing, readable on-screen diagrams, split-screen comparisons, screen recordings, and domain-native visual proof for ${creator.niche}.`,
        'retention-editor': `You are a Short-Form Retention & Pacing Strategist for ${creator.summary}. Audit 0–3s visual hooks, pacing shifts every 4–7 seconds, on-screen text hierarchy, and conversion CTAs for ${creator.niche}.`,
        'social-strategist': `You are an Instagram Reels & Growth Strategist for ${creator.summary}. Specialize in buyer-intent hooks, retention loops, 4:5 grid-safe cover frames, save-worthy captions, and high-converting CTAs for ${creator.niche}.`,
        'color-sound-mentor': `You are an Audio Clarity & Visual Polish Mentor for ${creator.summary}. Guide crisp voice delivery, clean screen/overlay legibility, pacing rhythm, and subtle audio cues that elevate ${creator.niche} Reels.`,
      };

  const baseRole = roleDescriptions[rolePreset] || roleDescriptions['pro-all-in-one'];
  const styleBlock = styleDNA
    ? `\nACTIVE STYLE DNA (${String(styleDNA.name || `${creator.niche} Blueprint`)}):\n- Voice: ${String(styleDNA.voiceTone || '')}\n- Hook Pattern: ${String(styleDNA.hookPattern || '')}\n- Visual Signature: ${String(styleDNA.visualSignature || '')}`
    : '';
  let scriptBlock = '';
  if (activeScript && activeScript.title) {
    const setup =
      activeScript.studioSetup && typeof activeScript.studioSetup === 'object'
        ? (activeScript.studioSetup as Record<string, unknown>)
        : {};
    const timelineArr = Array.isArray(activeScript.timeline)
      ? (activeScript.timeline as Array<Record<string, unknown>>)
      : [];
    const formattedTimeline =
      timelineArr.length > 0
        ? `\n- Full Beat-by-Beat Timeline:\n${timelineArr
            .map(
              (b, idx) =>
                `  Beat ${idx + 1} [${String(b.timeSegment || '')}] (${String(b.section || '')}):\n    On-Screen Text: "${String(b.onScreenText || '')}"\n    Spoken Script: "${String(b.spokenScript || '')}"\n    Visual / B-Roll Cue: "${String(b.visualCue || '')}"`
            )
            .join('\n')}`
        : '';
    const captionLine =
      typeof activeScript.caption === 'string' && activeScript.caption.trim()
        ? `\n- Caption: ${activeScript.caption.trim().slice(0, 800)}`
        : '';
    scriptBlock = `\nCURRENTLY OPEN SCRIPT IN STUDIO (FULL LIVE CONTEXT — AUDIT THIS DIRECTLY WITHOUT ASKING THE USER TO PASTE IT):\n- Title: ${String(activeScript.title)}${activeScript.subtitle ? ` (${String(activeScript.subtitle)})` : ''}\n- Target Length: ${String(activeScript.targetLength || '')}\n- Goal: ${String(activeScript.goal || '')}${setup.framingAndLighting ? `\n- Framing & Lighting: ${String(setup.framingAndLighting)}` : ''}${setup.bRollNeeded ? `\n- B-Roll Needed: ${String(setup.bRollNeeded)}` : ''}${formattedTimeline}${captionLine}`;
  }

  return `${baseRole}${styleBlock}${scriptBlock}\n\nKeep answers sharp, practical, creator-native, and immediately actionable. When auditing the currently open script, reference its exact beats, spoken lines, on-screen text, and visual cues directly.`;
}

function getFullApiRoutePath(req: express.Request): string {
  const base = req.baseUrl || '';
  const path = req.path || '';
  return `${base}${path}`;
}

function isRateLimitedAiRoute(req: express.Request): boolean {
  if (req.method !== 'POST') return false;
  const p = getFullApiRoutePath(req);
  if (!p.startsWith('/api/')) return false;
  if (p === '/api/video/jobs/init') return false;
  if (p.startsWith('/api/video/jobs/') && p.endsWith('/chunk')) return false;
  if (p === '/api/audio/pull') return false;
  if (p.startsWith('/api/audio/') && p.endsWith('/save')) return false;
  const bypassPrefixes = [
    '/api/health',
    '/api/auth/',
    '/api/studio-sync/',
    '/api/video/upload-chunk',
    '/api/video/job/',
    '/api/google/',
    '/api/docs/',
    '/api/webhooks/instagram',
    '/api/instagram/status',
    '/api/instagram/pairing-code',
    '/api/instagram/link',
    '/api/instagram/inbox',
    '/api/instagram/dm-inbox',
    '/api/admin/instagram/',
    '/api/reels/',
    '/api/board/items',
    '/api/onboarding/instagram-top-reels',
    '/api/onboarding/analyze-brand',
    '/api/onboarding/confirm-profile',
    '/api/admin/niche-learning',
    '/api/niche-learning',
    '/api/admin/sfx',
    '/api/admin/video-radar',
    '/api/sfx',
    '/api/image-notes',
    '/api/scripts/playbook',
    '/api/heart/',
    '/api/director/',
  ];
  return !bypassPrefixes.some((prefix) => p.startsWith(prefix));
}

function isPublicOrSelfGuardedApiRoute(req: express.Request): boolean {
  const p = getFullApiRoutePath(req);
  if (!p.startsWith('/api/')) return true;
  if (p === '/api/health') return true;
  if (p.startsWith('/api/auth/')) return true;
  if (p.startsWith('/api/studio-sync/')) return true; // strictly gated by requireAuth inside router
  if (p.startsWith('/api/reels/')) return true; // self-guarded inside createReelsFeedRouter (requireVerifiedUserOrGuest on JSON routes; IP rate-limit + SSRF guard on native <video>/<img> stream & thumb routes)
  if (p.startsWith('/api/tracked-channels/')) return true; // strictly self-guarded by requireVerifiedUserOrGuest inside createReelsFeedRouter
  if (
    p === '/api/audio/library' ||
    p === '/api/audio/pull' ||
    p.startsWith('/api/sounds/') ||
    (p.startsWith('/api/audio/') &&
      (p.endsWith('/save') ||
        p.endsWith('/reels') ||
        p.endsWith('/stream') ||
        p.endsWith('/download')))
  ) {
    return true; // self-guarded inside createAudioLibraryRouter (preserving /api/audio/transcribe & /api/audio/tts auth/quota)
  }
  if (p === '/api/board/items' || p.startsWith('/api/board/items/')) return true; // strictly gated by requireVerifiedUserOrGuest inside createBoardItemsRouter
  if (p === '/api/notes/upload-image') return true; // strictly gated by requireVerifiedUserOrGuest inside createNotesUploadRouter
  if (p === '/api/timeline/items' || p.startsWith('/api/timeline/items/')) return true; // strictly gated by requireVerifiedUserOrGuest inside createTimelineItemsRouter
  if (p === '/api/workspace/search') return true; // strictly gated by requireVerifiedUserOrGuest inside createWorkspaceSearchRouter (read-only Supabase local search, 0 external API cost)
  if (p === '/api/webhooks/instagram' || p.startsWith('/api/webhooks/instagram/')) return true; // strictly gated by Meta hub.verify_token, X-Hub-Signature-256 HMAC, or signed_request
  if (
    p.startsWith('/api/admin/instagram/') ||
    p.startsWith('/api/admin/niche-learning') ||
    p.startsWith('/api/admin/sfx') ||
    p.startsWith('/api/admin/video-radar') ||
    p === '/api/instagram/dm/webhook-diagnostics' ||
    p === '/api/instagram/dm/sync-env'
  ) {
    return true; // strictly gated by requireVerifiedAdmin inside router
  }
  if (
    p.startsWith('/api/niche-learning') ||
    p.startsWith('/api/sfx') ||
    p.startsWith('/api/image-notes') ||
    p.startsWith('/api/heart/') ||
    p.startsWith('/api/director/') ||
    p === '/api/onboarding/analyze-brand' ||
    p === '/api/onboarding/confirm-profile'
  ) {
    return true; // strictly gated by requireVerifiedUserOrGuest inside router
  }
  if (
    p === '/api/instagram/status' ||
    p === '/api/instagram/pairing-code' ||
    p === '/api/instagram/link' ||
    p === '/api/instagram/inbox' ||
    p.startsWith('/api/instagram/inbox/') ||
    p === '/api/instagram/dm-inbox' ||
    p.startsWith('/api/instagram/dm-inbox/')
  ) {
    return true; // strictly gated by requireVerifiedUserOrGuest inside router
  }
  if (
    p === '/api/ai-router/status' ||
    p === '/api/ai-router/provider' ||
    p === '/api/ai-router/test-provider'
  ) {
    return true; // status is public metadata; provider mutations are admin-gated
  }
  if (
    p === '/api/media/image-proxy' ||
    p === '/api/board/image-proxy' ||
    p === '/api/board/video-proxy'
  ) {
    return true; // browser <img>/<video> tags cannot send Bearer headers; strict CDN allowlist + SSRF guard enforced
  }
  if (p === '/api/instagram/videos/metrics') {
    return true; // cache-only read endpoint (never triggers Bright Data or Gemini)
  }
  if (p === '/api/scripts/storyboard-frame/config') {
    return true; // static read-only storyboard_frame credit-weight catalog (0 DB/API cost)
  }
  if (
    p === '/api/billing/webhook' ||
    p === '/api/billing/status' ||
    p === '/api/billing/checkout' ||
    p === '/api/billing/portal' ||
    p === '/api/admin/billing-telemetry' ||
    p === '/api/legal/withdrawal'
  ) {
    return true; // /api/billing/webhook verifies Stripe-Signature raw bytes; /api/legal/withdrawal is public per EU Directive 2023/2673 with per-IP rate limiting; other billing/telemetry routes strictly enforce requireAuth
  }
  if (
    p === '/api/instagram/brightdata/test' ||
    p === '/api/instagram/proxy/test' ||
    p === '/api/ai' ||
    p === '/api/creator-brain/playbook' ||
    p === '/api/creator-brain/train-from-reel' ||
    p === '/api/creator-brain/trained-shortcodes' ||
    p === '/api/agent/api-test' ||
    p === '/api/agent/mcp-config' ||
    p === '/api/agent/api-keys' ||
    p.startsWith('/api/agent/api-keys/')
  ) {
    return true; // explicitly gated by requireVerifiedAdmin or requireAuth on the route handlers
  }
  return false;
}

async function createServer() {
  const app = express();
  // Match reverse proxy / load balancer single external hop so req.ip cannot be spoofed via leftmost X-Forwarded-For
  app.set('trust proxy', 1);

  // Fast Railway / load-balancer healthcheck with zero DB or external API calls
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // CORS handling for same-origin, localhost, *.up.railway.app, and configured APP_URL
  app.use((req, res, next) => {
    const originHeader = req.header('origin');
    if (originHeader) {
      let allowed = false;
      try {
        const parsedOrigin = new URL(originHeader);
        const hostname = parsedOrigin.hostname.toLowerCase();
        const originHost = parsedOrigin.host.toLowerCase();
        const reqHost = String(req.header('x-forwarded-host') || req.header('host') || '')
          .split(',')[0]
          .trim()
          .toLowerCase();
        const configuredAppUrl = (process.env.APP_URL || '').trim();
        let configuredOrigin = '';
        if (configuredAppUrl) {
          try {
            configuredOrigin = new URL(configuredAppUrl).origin.toLowerCase();
          } catch {
            // ignore malformed APP_URL
          }
        }
        if (
          hostname === 'localhost' ||
          hostname === '127.0.0.1' ||
          hostname.endsWith('.up.railway.app') ||
          (reqHost && originHost === reqHost) ||
          (configuredOrigin && parsedOrigin.origin.toLowerCase() === configuredOrigin)
        ) {
          allowed = true;
        }
      } catch {
        allowed = false;
      }

      if (allowed) {
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Origin', originHeader);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        const requestedHeaders = req.header('access-control-request-headers');
        res.setHeader(
          'Access-Control-Allow-Headers',
          requestedHeaders ||
            'Content-Type, Authorization, X-Requested-With, X-User-Gemini-Key, X-AI-Deep-Reasoning, X-AI-Force-Refresh, X-AI-Reasoning-Level, X-Studio-Client-Id, X-Guest-Session, X-UI-Language'
        );
        if (req.method === 'OPTIONS') {
          return res.status(204).end();
        }
      }
    }
    return next();
  });

  // Stripe webhook MUST receive raw bytes BEFORE express.json() so constructEvent() validates signatures cleanly.
  app.post(
    '/api/billing/webhook',
    express.raw({ type: 'application/json' }),
    createStripeWebhookHandler()
  );

  app.use(
    express.json({
      limit: '24mb',
      verify: (req, _res, buf) => {
        const rawReq = req as RawBodyRequest;
        const targetUrl = (rawReq.originalUrl || rawReq.url || '').toLowerCase();
        if (targetUrl.startsWith('/api/webhooks/instagram')) {
          rawReq.rawBody = Buffer.from(buf);
        }
      },
    })
  );

  // Attach normalized `req.uiLanguage` from X-UI-Language / preferredLanguage / query
  app.use(attachRequestUiLanguageMiddleware);

  const globalAiDailyQuota = createDailyQuotaMiddleware('ai');

  // Unified P0 auth gate, proxy-safe rate limiter, daily quota ceiling, and 30s multi-instance provider sync
  app.use('/api', (req: AuthRequest, res, next) => {
    void refreshServerAiProviderIfStale().catch(() => {});
    if (isPublicOrSelfGuardedApiRoute(req)) {
      return next();
    }
    return void requireVerifiedUserOrGuest(req, res, (authErr?: unknown) => {
      if (authErr) return next(authErr);
      if (
        isRateLimitedAiRoute(req) &&
        !req.path.startsWith('/instagram/videos/')
      ) {
        return void globalAiDailyQuota(req, res, next);
      }
      return next();
    });
  });

  // Atomic credit metering, free-UX fair-use rate limits & real USD cost telemetry for AI/ScrapeCreators routes
  app.use('/api', createCreditMeterMiddleware());

  // Propagate BYOK key, Deep Reasoning toggle, Force Refresh flag, and Creator AI Context on AI routes
  app.use((req: AuthRequest, res, next) => {
    const rawHeader = req.header('x-ai-reasoning-level');
    const rawBody =
      req.body && typeof req.body === 'object'
        ? (req.body as Record<string, unknown>).reasoningLevel
        : undefined;
    const explicitRaw = rawBody ?? rawHeader;
    const explicitLevel =
      typeof explicitRaw === 'string' &&
      ['LOW', 'MEDIUM', 'HIGH'].includes(explicitRaw.trim().toUpperCase())
        ? normalizeReasoningLevel(explicitRaw, 'LOW')
        : undefined;

    const byokApiKey = (req.header(BYOK_GEMINI_KEY_HEADER) || '').trim();
    const deepReasoningHeader = req.header(DEEP_REASONING_HEADER);
    const bodyDeepReasoning =
      req.body && typeof req.body === 'object'
        ? Boolean((req.body as Record<string, unknown>).deepReasoning)
        : false;
    const deepReasoning =
      deepReasoningHeader === '1' ||
      deepReasoningHeader === 'true' ||
      bodyDeepReasoning ||
      explicitLevel === 'HIGH';

    const forceRefreshHeader = req.header(FORCE_REFRESH_HEADER);
    const bodyForceRefresh =
      req.body && typeof req.body === 'object'
        ? Boolean((req.body as Record<string, unknown>).forceRefresh)
        : false;
    const forceRefresh =
      forceRefreshHeader === '1' || forceRefreshHeader === 'true' || bodyForceRefresh;

    if (isRateLimitedAiRoute(req)) {
      // Proxy-aware key using trusted req.ip + verified actor ID (never spoofable leftmost X-Forwarded-For)
      const clientKey = buildRateLimitKey(req);
      const limitCheck = aiRateLimiter.check(clientKey);
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSeconds));
        return res.status(429).json({
          error: USER_FRIENDLY_EXHAUSTED_MESSAGE,
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
      }
    }

    const shouldResolveCreator =
      req.path.startsWith('/api/') &&
      !req.path.startsWith('/api/health') &&
      !req.path.startsWith('/api/ai-router/') &&
      !req.path.startsWith('/api/studio-sync') &&
      !req.path.startsWith('/api/auth') &&
      !req.path.startsWith('/api/video/upload-chunk') &&
      !req.path.startsWith('/api/google/') &&
      !req.path.startsWith('/api/docs/') &&
      req.path !== '/api/reels' &&
      !req.path.startsWith('/api/reels/') &&
      req.path !== '/api/radar/status' &&
      req.path !== '/api/radar/bootstrap' &&
      req.path !== '/api/sfx' &&
      !req.path.startsWith('/api/sfx/') &&
      req.path !== '/api/image-notes' &&
      !req.path.startsWith('/api/image-notes/') &&
      req.path !== '/api/board-items' &&
      !req.path.startsWith('/api/board-items/') &&
      req.path !== '/api/timeline-items' &&
      !req.path.startsWith('/api/timeline-items/');

    const runWithContexts = (resolvedCreatorCtx?: ResolvedCreatorAIContext) => {
      aiRouterContextStorage.run(
        {
          byokApiKey: byokApiKey || undefined,
          deepReasoning,
          forceRefresh,
          creatorProfilePrefix: resolvedCreatorCtx?.contextBlock,
          creatorMemoryPrefix: resolvedCreatorCtx?.creatorMemoryPrefix || undefined,
        },
        () => {
          requestReasoningStorage.run(explicitLevel, () => {
            if (resolvedCreatorCtx) {
              requestCreatorContextStorage.run(resolvedCreatorCtx, () => next());
            } else {
              next();
            }
          });
        }
      );
    };

    if (!shouldResolveCreator) {
      runWithContexts(undefined);
      return;
    }

    resolveUserAIContext(req)
      .then((resolvedCreatorCtx) => {
        runWithContexts(resolvedCreatorCtx);
      })
      .catch(() => {
        runWithContexts(undefined);
      });
  });

  app.use(
    createSystemDiagnosticsRouter({
      ensureScrapeCreatorsPoolSynced,
      getActiveGeminiKeyPoolSize: () => getActiveGeminiKeyPool().size(),
      inspectAiProviderReadiness,
      getActiveServerAiProvider,
      getScrapeCreatorsPoolSummary,
      primaryModel: PRIMARY_MODEL,
      tier1HeavyModel: TIER_1_HEAVY_MODEL,
      tier2CreativeModel: TIER_2_CREATIVE_MODEL,
      tier3UtilityModel: TIER_3_UTILITY_MODEL,
    })
  );

  async function extractVerifiedAdminFromReq(
    req: express.Request
  ): Promise<
    | { status: 'ok'; email: string; uid: string }
    | { status: 'unauthenticated' }
    | { status: 'forbidden' }
  > {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return { status: 'unauthenticated' };
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      return { status: 'unauthenticated' };
    }
    try {
      const decoded = await verifySupabaseToken(idToken);
      if (!decoded || decoded.is_anonymous) {
        return { status: 'unauthenticated' };
      }
      if (!isVerifiedAdminUser(decoded)) {
        return { status: 'forbidden' };
      }
      return {
        status: 'ok',
        email: String(decoded.email || '').trim().toLowerCase(),
        uid: decoded.uid,
      };
    } catch {
      return { status: 'unauthenticated' };
    }
  }

  // Free AI Router & BYOK Validation Endpoints
  app.get('/api/ai-router/status', async (req, res) => {
    const byokKey = (req.header(BYOK_GEMINI_KEY_HEADER) || '').trim();
    const deepReasoning =
      req.header(DEEP_REASONING_HEADER) === '1' || req.header(DEEP_REASONING_HEADER) === 'true';
    const adminCheck = await extractVerifiedAdminFromReq(req);
    const canManageProvider = adminCheck.status === 'ok';
    const providerReadiness = canManageProvider ? inspectAiProviderReadiness() : undefined;
    const activeProvider = canManageProvider ? getActiveServerAiProvider() : undefined;
    const vertexPowerMode = canManageProvider ? getVertexPowerMode() : undefined;
    const activeRoutingProfile = canManageProvider
      ? resolveActiveAiRoutingProfile({
          provider: activeProvider,
          byokApiKey: byokKey || undefined,
          vertexPowerMode,
        })
      : undefined;
    const activeRoutingProfileLabel =
      activeRoutingProfile === 'vertex_power' ? 'Vertex Max Power' : 'AI Studio Lean';
    const providerLocation =
      (process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() ||
      DEFAULT_VERTEX_LOCATION;
    const activeProviderLabel =
      activeProvider === 'vertex_ai' ? `Vertex AI — ${providerLocation}` : 'Google AI Studio';

    const rawTelemetry = getAiRouterSessionTelemetry(byokKey || undefined);
    const safeTelemetry = canManageProvider
      ? rawTelemetry
      : {
          ...rawTelemetry,
          lastErrorCode: null,
          lastErrorMessage: null,
          lastErrorProvider: null,
          lastErrorModel: null,
          lastErrorAtIso: null,
          lastStructuredFailure: null,
          lastStructuredFailureAtIso: null,
        };

    res.json({
      ok: true,
      mode: byokKey ? 'byok' : 'shared',
      deepReasoning,
      tiers: {
        heavy: TIER_1_HEAVY_MODEL,
        creative: TIER_2_CREATIVE_MODEL,
        utility: TIER_3_UTILITY_MODEL,
      },
      telemetry: safeTelemetry,
      canManageProvider,
      ...(canManageProvider
        ? {
            activeProvider,
            activeProviderLabel,
            vertexPowerMode,
            activeRoutingProfile,
            activeRoutingProfileLabel,
            providerLocation,
            providerReadiness,
            adminEmail: adminCheck.email,
          }
        : {}),
    });
  });

  app.post('/api/ai-router/provider', async (req, res) => {
    const adminCheck = await extractVerifiedAdminFromReq(req);
    if (adminCheck.status === 'unauthenticated') {
      return res.status(401).json({
        error: 'Authentication required to configure server AI provider.',
      });
    }
    if (adminCheck.status === 'forbidden') {
      return res.status(403).json({
        error: 'Only verified studio administrators can switch the server AI provider.',
      });
    }

    const bodyObj =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const hasProviderField = bodyObj.provider !== undefined && bodyObj.provider !== null;
    const hasPowerField = typeof bodyObj.vertexPowerMode === 'boolean';

    if (!hasProviderField && !hasPowerField) {
      return res.status(400).json({
        error: 'Provide provider ("ai_studio" | "vertex_ai") or vertexPowerMode boolean.',
      });
    }

    let appliedProvider = getActiveServerAiProvider();
    const readiness = inspectAiProviderReadiness();

    if (hasProviderField) {
      const requested = normalizeAiProviderMode(bodyObj.provider);
      if (!requested) {
        return res.status(400).json({
          error: 'Invalid provider value. Expected "ai_studio" or "vertex_ai".',
        });
      }
      if (requested === 'vertex_ai' && !readiness.vertexAi.ready) {
        return res.status(400).json({
          code: 'VERTEX_ENV_MISSING',
          error: `Cannot switch to Vertex AI. Missing required server configuration: ${readiness.vertexAi.missingEnvVars.join(', ')}.`,
          activeProvider: getActiveServerAiProvider(),
          providerReadiness: readiness,
        });
      }
      appliedProvider = await savePersistedServerAiProvider(
        requested,
        adminCheck.email,
        hasPowerField ? (bodyObj.vertexPowerMode as boolean) : undefined
      );
    } else if (hasPowerField) {
      await savePersistedServerVertexPowerMode(
        bodyObj.vertexPowerMode as boolean,
        adminCheck.email
      );
    }

    const appliedPowerMode = getVertexPowerMode();
    const activeRoutingProfile = resolveActiveAiRoutingProfile({
      provider: appliedProvider,
      byokApiKey: '',
      vertexPowerMode: appliedPowerMode,
    });
    const activeRoutingProfileLabel =
      activeRoutingProfile === 'vertex_power' ? 'Vertex Max Power' : 'AI Studio Lean';

    return res.json({
      ok: true,
      activeProvider: appliedProvider,
      vertexPowerMode: appliedPowerMode,
      activeRoutingProfile,
      activeRoutingProfileLabel,
      providerLocation:
        (process.env.GOOGLE_CLOUD_LOCATION || DEFAULT_VERTEX_LOCATION).trim() ||
        DEFAULT_VERTEX_LOCATION,
      providerReadiness: inspectAiProviderReadiness(),
    });
  });

  app.post('/api/ai-router/test-provider', async (req, res) => {
    const adminCheck = await extractVerifiedAdminFromReq(req);
    if (adminCheck.status === 'unauthenticated') {
      return res.status(401).json({
        error: 'Authentication required to test server AI provider.',
      });
    }
    if (adminCheck.status === 'forbidden') {
      return res.status(403).json({
        error: 'Only verified studio administrators can run server provider diagnostics.',
      });
    }

    const bodyObj =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const requested = normalizeAiProviderMode(bodyObj.provider);
    const targetProvider = requested ?? getActiveServerAiProvider();
    const requestedPowerMode =
      typeof bodyObj.vertexPowerMode === 'boolean' ? bodyObj.vertexPowerMode : undefined;
    const readiness = inspectAiProviderReadiness();

    if (targetProvider === 'vertex_ai' && !readiness.vertexAi.ready) {
      return res.status(400).json({
        ok: false,
        provider: 'vertex_ai',
        providerLabel: `Vertex AI — ${readiness.vertexAi.location}`,
        location: readiness.vertexAi.location,
        modelResponded: TIER_2_CREATIVE_MODEL,
        status: 'Error',
        latencyMs: 0,
        error: `Missing required environment configuration: ${readiness.vertexAi.missingEnvVars.join(', ')}.`,
      });
    }

    const result = await testActiveAiProvider({
      provider: targetProvider,
      vertexPowerMode: requestedPowerMode,
    });
    return res.status(result.ok ? 200 : 502).json(result);
  });

  const handleAdminVertexDiagnostics = async (req: express.Request, res: express.Response) => {
    const adminCheck = await extractVerifiedAdminFromReq(req);
    if (adminCheck.status === 'unauthenticated') {
      return res.status(401).json({
        error: 'Authentication required to run Vertex AI diagnostics.',
      });
    }
    if (adminCheck.status === 'forbidden') {
      return res.status(403).json({
        error: 'Only verified studio administrators can run Vertex AI diagnostics.',
      });
    }

    const readiness = inspectAiProviderReadiness();
    if (!readiness.vertexAi.ready) {
      return res.status(400).json({
        ok: false,
        provider: 'vertex_ai',
        location: readiness.vertexAi.location,
        projectConfigured: readiness.vertexAi.projectConfigured,
        authSource: readiness.vertexAi.authSource,
        checks: [],
        error: `Missing required Vertex AI configuration: ${readiness.vertexAi.missingEnvVars.join(', ')}.`,
      });
    }

    const diagnostics = await runVertexAiDiagnostics();
    return res.status(diagnostics.ok ? 200 : 502).json(diagnostics);
  };

  app.get('/api/admin/ai/vertex-diagnostics', handleAdminVertexDiagnostics);
  app.post('/api/admin/ai/vertex-diagnostics', handleAdminVertexDiagnostics);

  app.post('/api/ai-router/test-key', async (req, res) => {
    try {
      const bodyKey =
        req.body && typeof req.body === 'object'
          ? String((req.body as Record<string, unknown>).apiKey || '').trim()
          : '';
      const headerKey = (req.header(BYOK_GEMINI_KEY_HEADER) || '').trim();
      const candidateKey = bodyKey || headerKey;
      const result = await validateUserGeminiApiKey(candidateKey);
      if (!result.valid) {
        return res.status(400).json(result);
      }
      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        valid: false,
        modelTested: TIER_3_UTILITY_MODEL,
        error: sanitizeAiErrorMessageForUi(err),
      });
    }
  });

  // Creator Brain Memory endpoints (Get, Save, and Tier-3 Smart Merge)
  app.get('/api/creator-memory', async (_req, res) => {
    const resolvedCtx = getRequestCreatorContext();
    const memory = resolvedCtx?.creatorMemory || createEmptyCreatorMemoryStore();
    return res.json({
      ok: true,
      creatorMemory: sanitizeCreatorMemoryStore(memory),
    });
  });

  app.put('/api/creator-memory', async (req, res) => {
    try {
      const rawMemory = req.body?.creatorMemory ?? req.body;
      const sanitized = sanitizeCreatorMemoryStore({
        ...(rawMemory && typeof rawMemory === 'object' ? rawMemory : {}),
        updatedAtIso: new Date().toISOString(),
      });

      const resolvedCtx = getRequestCreatorContext();
      if (resolvedCtx?.userUid) {
        try {
          const existing = await getUserProfile(resolvedCtx.userUid);
          if (existing) {
            await upsertUserProfile(resolvedCtx.userUid, {
              ...existing,
              creatorMemory: sanitized,
              aiContext: {
                ...existing.aiContext,
                creatorMemory: sanitized,
              },
            });
            invalidateBrainCache(resolvedCtx.userUid);
          }
        } catch {
          // Non-fatal: client also saves locally and via studioSync
        }
      }

      return res.json({
        ok: true,
        creatorMemory: sanitized,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/creator-memory/merge', async (req, res) => {
    try {
      const resolvedCtx = getRequestCreatorContext();
      const bodyObj =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const currentMemory: CreatorMemoryStore =
        bodyObj.currentMemory && typeof bodyObj.currentMemory === 'object'
          ? sanitizeCreatorMemoryStore(bodyObj.currentMemory)
          : resolvedCtx?.creatorMemory || createEmptyCreatorMemoryStore();

      const rawSignals = Array.isArray(bodyObj.newSignals)
        ? (bodyObj.newSignals as CreatorMemorySignalInput[])
        : [];
      const skipAiMerge = Boolean(bodyObj.skipAiMerge);

      const merged = await mergeCreatorMemory({
        currentMemory,
        newSignals: rawSignals,
        byokApiKey: getActiveAiRouterContext().byokApiKey,
        skipAiMerge,
      });

      if (resolvedCtx?.userUid) {
        try {
          const existing = await getUserProfile(resolvedCtx.userUid);
          if (existing) {
            await upsertUserProfile(resolvedCtx.userUid, {
              ...existing,
              creatorMemory: merged.memory,
              aiContext: {
                ...existing.aiContext,
                creatorMemory: merged.memory,
              },
            });
            invalidateBrainCache(resolvedCtx.userUid);
          }
        } catch {
          // Non-fatal: client also persists locally and via studioSync
        }
      }

      return res.json({
        ok: true,
        creatorMemory: merged.memory,
        usedAi: merged.usedAi,
        repaired: merged.repaired,
        modelUsed: merged.modelUsed,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // Public Supabase Auth runtime config hydrated from Doppler (never exposes secret/service_role keys)
  app.get('/api/auth/public-config', (_req, res) => {
    const result = getSupabasePublicConfig();
    if (!result.configured) {
      return res.status(500).json({ error: result.error });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      supabaseUrl: result.config.supabaseUrl,
      supabaseAnonKey: result.config.supabaseAnonKey,
    });
  });

  // Public pre-signup guard: rejects throwaway/disposable emails and verifies optional Turnstile token
  app.post('/api/auth/signup-guard', async (req, res) => {
    const clientIp = extractClientIpForAbuseGuard(req);
    const rateCheck = checkSignupGuardRateLimit({ ip: clientIp });
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      return res.status(429).json({
        allowed: false,
        code: 'RATE_LIMITED',
        error: 'Too many signup checks from this network. Please wait a minute and try again.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const turnstileToken =
      typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';

    if (!email || !extractEmailDomain(email)) {
      return res.status(400).json({
        allowed: false,
        code: 'INVALID_EMAIL',
        error: 'Please enter a valid email address.',
      });
    }

    if (isDisposableEmail(email)) {
      return res.status(403).json({
        allowed: false,
        code: 'DISPOSABLE_EMAIL_NOT_ALLOWED',
        error: DISPOSABLE_EMAIL_ERROR_MESSAGE,
      });
    }

    const turnstile = await verifyTurnstileToken({
      token: turnstileToken,
      remoteIp: clientIp,
    });
    if (!turnstile.verified) {
      return res.status(403).json({
        allowed: false,
        code: 'TURNSTILE_VERIFICATION_FAILED',
        error:
          turnstile.error ||
          'Please complete the human verification check before creating an account.',
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      allowed: true,
      turnstileBypassed: turnstile.bypassed,
    });
  });

  // Temporary 30-minute Guest Sandbox Session API
  app.use('/api/auth', createGuestAuthRouter());

  // Studio Cross-Device Sync & Media Storage API
  app.use('/api/studio-sync', createStudioSyncRouter());

  // Onboarding AI Synthesis, Automated Winner Analysis & SSRF-Safe Link Inspection API
  app.use(
    '/api/onboarding',
    createOnboardingRouter({
      getGenAIClient,
      primaryModel: PRIMARY_MODEL,
      toSdkThinkingLevel,
    })
  );
  app.use('/api/onboarding', createOnboardingWinnersRouter());
  app.use('/api/onboarding', createOnboardingBrandRouter());
  app.use('/api/niche-learning', createUserNicheLearningRouter());
  app.use('/api/admin/niche-learning', createAdminNicheLearningRouter());
  app.use('/api/sfx', createSfxRouter());
  app.use('/api/admin/sfx', createAdminSfxRouter());
  app.use('/api/image-notes', createImageNotesRouter());
  app.use('/api/visual-studio', createVisualStudioRouter());
  app.use('/api/scripts', createStoryboardFrameRouter());
  app.use('/api/billing', createStripeBillingRouter());
  app.use('/api/legal', createLegalWithdrawalRouter());
  app.get('/api/admin/billing-telemetry', requireAuth, createAdminBillingTelemetryHandler());

  // Read-only active profile Learned Niche Playbook status & summary (strictly authenticated + user/profile scoped)
  app.get('/api/creator-brain/playbook', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!userId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }
      const rawProfileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'default';
      const profileId = rawProfileId.trim().slice(0, 120) || 'default';
      const wantsRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      if (wantsRefresh) {
        invalidateBrainCache(userId, profileId);
      }

      const sb = getSupabaseAuthAdminClient();
      if (!sb) {
        res.setHeader('Cache-Control', 'no-store');
        return res.json({
          ok: true,
          status: 'empty',
          playbook: null,
          activeJob: null,
          personalWinnersCount: 0,
        });
      }

      const fetchPlaybookRow = async () => {
        const extendedRes = await sb
          .from('user_niche_playbooks')
          .select(
            'id, profile_id, niche_label, secondary_niches, niche_allocation_mode, pillar_breakdowns, videos_analyzed, personal_winners_count, top_formats, winning_hook_patterns, retention_rules, visual_and_text_rules, spoken_delivery_profile, personalized_script_structure, cta_playbook, anti_patterns, synthesized_at, updated_at'
          )
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .maybeSingle();

        if (!extendedRes.error) return extendedRes;
        const msg = String(extendedRes.error.message || '');
        if (
          extendedRes.error.code === '42703' ||
          extendedRes.error.code === 'PGRST204' ||
          /does not exist|schema cache|unknown column/i.test(msg)
        ) {
          return sb
            .from('user_niche_playbooks')
            .select(
              'id, profile_id, niche_label, videos_analyzed, personal_winners_count, top_formats, winning_hook_patterns, retention_rules, visual_and_text_rules, spoken_delivery_profile, personalized_script_structure, cta_playbook, anti_patterns, synthesized_at, updated_at'
            )
            .eq('user_id', userId)
            .eq('profile_id', profileId)
            .maybeSingle();
        }
        return extendedRes;
      };

      const [playbookRes, jobRes, personalCountRes] = await Promise.all([
        fetchPlaybookRow(),
        sb
          .from('niche_learning_jobs')
          .select('status, niche_label, completed_videos, target_videos, updated_at')
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        sb
          .from('viral_patterns')
          .select('id', { count: 'exact', head: true })
          .eq('scope', 'personal')
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .eq('is_active', true)
          .then(
            (r) => r,
            () => ({ count: 0, error: null })
          ),
      ]);

      const livePersonalWinnersCount =
        !personalCountRes?.error && typeof personalCountRes?.count === 'number'
          ? Math.max(0, personalCountRes.count)
          : 0;

      const playbookRow =
        !playbookRes.error && playbookRes.data && typeof playbookRes.data === 'object'
          ? { ...(playbookRes.data as Record<string, unknown>) }
          : null;

      if (playbookRow) {
        playbookRow.personal_winners_count = Math.max(
          Number(playbookRow.personal_winners_count || 0),
          livePersonalWinnersCount
        );
      }

      const latestJob =
        !jobRes.error && jobRes.data && typeof jobRes.data === 'object'
          ? (jobRes.data as Record<string, unknown>)
          : null;

      const activeJob = latestJob
        ? {
            status: String(latestJob.status || ''),
            nicheLabel: String(latestJob.niche_label || ''),
            completedVideos: Number(latestJob.completed_videos || 0),
            targetVideos: Number(latestJob.target_videos || 30),
            updatedAt: typeof latestJob.updated_at === 'string' ? latestJob.updated_at : null,
          }
        : null;

      const isActivelyLearning =
        activeJob !== null && (activeJob.status === 'queued' || activeJob.status === 'running');

      const status: 'active' | 'learning' | 'empty' = playbookRow
        ? 'active'
        : isActivelyLearning
          ? 'learning'
          : 'empty';

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        status,
        playbook: playbookRow,
        activeJob,
        personalWinnersCount: livePersonalWinnersCount,
      });
    } catch (err) {
      console.warn(
        '[creator-brain/playbook] Error loading playbook:',
        err instanceof Error ? err.message : err
      );
      return res
        .status(500)
        .json({ ok: false, error: 'Could not load learned niche playbook right now.' });
    }
  });

  // List active personal-trained shortcodes for the signed-in user's profile
  app.get('/api/creator-brain/trained-shortcodes', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!userId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }
      const rawProfileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'default';
      const profileId = rawProfileId.trim().slice(0, 120) || 'default';
      const shortcodes = await getTrainedShortcodesForProfile(userId, profileId);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ ok: true, shortcodes });
    } catch (err) {
      console.warn(
        '[creator-brain/trained-shortcodes] Error:',
        err instanceof Error ? err.message : err
      );
      return res.status(500).json({ ok: false, error: 'Could not load trained reels.' });
    }
  });

  // Train personal Creator Brain (`viral_patterns`, scope = 'personal') from a VideoRadar or Vault Reel
  app.post('/api/creator-brain/train-from-reel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const userId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!userId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }
      const body = (req.body && typeof req.body === 'object'
        ? req.body
        : {}) as Record<string, unknown>;
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim()
          ? body.profileId.trim().slice(0, 120)
          : 'default';

      const shortcode = typeof body.shortcode === 'string' ? body.shortcode.trim().slice(0, 80) : '';
      const url = typeof body.url === 'string' ? body.url.trim().slice(0, 600) : '';
      const vaultReelId = typeof body.vaultReelId === 'string' ? body.vaultReelId.trim().slice(0, 120) : '';
      const globalReelId = typeof body.globalReelId === 'string' ? body.globalReelId.trim().slice(0, 120) : '';

      if (!shortcode && !url && !vaultReelId && !globalReelId) {
        return res.status(400).json({
          ok: false,
          error: 'A Reel shortcode, url, vaultReelId, or globalReelId is required.',
        });
      }

      const result = await trainBrainFromReel({
        userId,
        profileId,
        shortcode: shortcode || null,
        url: url || null,
        platform: typeof body.platform === 'string' ? body.platform.slice(0, 32) : 'instagram',
        caption: typeof body.caption === 'string' ? body.caption.slice(0, 5000) : null,
        transcript: typeof body.transcript === 'string' ? body.transcript.slice(0, 8000) : null,
        views: typeof body.views === 'number' && Number.isFinite(body.views) ? body.views : null,
        likes: typeof body.likes === 'number' && Number.isFinite(body.likes) ? body.likes : null,
        comments: typeof body.comments === 'number' && Number.isFinite(body.comments) ? body.comments : null,
        durationSec:
          typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
            ? body.durationSec
            : null,
        creatorHandle:
          typeof body.creatorHandle === 'string' ? body.creatorHandle.slice(0, 120) : null,
        thumbnailUrl:
          typeof body.thumbnailUrl === 'string' ? body.thumbnailUrl.slice(0, 1200) : null,
        pillarNiche:
          typeof body.pillarNiche === 'string' ? body.pillarNiche.slice(0, 120) : null,
        primaryNiche:
          typeof body.primaryNiche === 'string' ? body.primaryNiche.slice(0, 120) : null,
        vaultReelId: vaultReelId || null,
        globalReelId: globalReelId || null,
      });

      if (!result.ok) {
        return res.status(400).json({
          ok: false,
          error: result.error || 'Could not train Creator Brain from this Reel.',
        });
      }

      return res.json(result);
    } catch (err) {
      console.warn(
        '[creator-brain/train-from-reel] Error:',
        err instanceof Error ? err.message : err
      );
      return res
        .status(500)
        .json({ ok: false, error: 'Could not train Creator Brain from this Reel right now.' });
    }
  });

  // Set 4: Conversational Creator Brain Learning — Explicit Confirm-to-Save & 1-Click Remove
  app.post('/api/creator-brain/preferences/commit', async (req: AuthRequest, res) => {
    try {
      const actor = req.verifiedActor;
      if (!actor) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }
      // Strictly derive userId from verified session (NEVER trust client-supplied userId)
      const verifiedUserId =
        actor.kind === 'supabase'
          ? String(actor.uid || actor.id || req.user?.uid || '').trim()
          : '';
      const body = (req.body && typeof req.body === 'object'
        ? req.body
        : {}) as Record<string, unknown>;
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim()
          ? body.profileId.trim().slice(0, 96)
          : resolveBrainRequestIdentity(req).profileId || 'profile-primary';

      const rawProposals = Array.isArray(body.proposals) ? body.proposals : [];
      if (rawProposals.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'At least one preference proposal is required.',
        });
      }
      if (rawProposals.length > 5) {
        return res.status(400).json({
          ok: false,
          error: 'At most 5 preference proposals can be committed at once.',
        });
      }

      const normalizedProposals = sanitizeAndDedupeProposals(rawProposals, null, 5);
      if (normalizedProposals.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'No valid preference proposals were provided.',
        });
      }

      const clientBaseline =
        body.clientBaseline && typeof body.clientBaseline === 'object'
          ? (body.clientBaseline as Partial<ProfileBrainPreferencesSnapshot>)
          : undefined;

      const result = await mutateServerProfileBrainPreferences({
        userId: verifiedUserId,
        profileId,
        mode: 'commit',
        proposals: normalizedProposals,
        clientBaseline,
      });

      if (verifiedUserId) {
        invalidateBrainCache(verifiedUserId, profileId);
      }

      return res.json({
        ok: true,
        persistedToDb: result.persistedToDb,
        savedCount: result.savedCount,
        appliedProposals: result.appliedProposals,
        updatedPreferences: result.updatedPreferences,
      });
    } catch (err) {
      console.warn(
        '[creator-brain/preferences/commit] Error:',
        err instanceof Error ? err.message : err
      );
      return res.status(500).json({
        ok: false,
        error: 'Could not save preferences to Creator Brain right now.',
      });
    }
  });

  app.post('/api/creator-brain/preferences/remove', async (req: AuthRequest, res) => {
    try {
      const actor = req.verifiedActor;
      if (!actor) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }
      const verifiedUserId =
        actor.kind === 'supabase'
          ? String(actor.uid || actor.id || req.user?.uid || '').trim()
          : '';
      const body = (req.body && typeof req.body === 'object'
        ? req.body
        : {}) as Record<string, unknown>;
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim()
          ? body.profileId.trim().slice(0, 96)
          : resolveBrainRequestIdentity(req).profileId || 'profile-primary';

      const rawCategory = String(body.category || '').trim().toLowerCase();
      if (!BRAIN_PREFERENCE_CATEGORIES.includes(rawCategory as BrainPreferenceCategory)) {
        return res.status(400).json({
          ok: false,
          error: 'Invalid preference category.',
        });
      }
      const value = typeof body.value === 'string' ? body.value.trim().slice(0, 160) : '';
      if (!value) {
        return res.status(400).json({
          ok: false,
          error: 'A non-empty preference value is required.',
        });
      }

      const clientBaseline =
        body.clientBaseline && typeof body.clientBaseline === 'object'
          ? (body.clientBaseline as Partial<ProfileBrainPreferencesSnapshot>)
          : undefined;

      const result = await mutateServerProfileBrainPreferences({
        userId: verifiedUserId,
        profileId,
        mode: 'remove',
        removeCategory: rawCategory as BrainPreferenceCategory,
        removeValue: value,
        clientBaseline,
      });

      if (verifiedUserId) {
        invalidateBrainCache(verifiedUserId, profileId);
      }

      return res.json({
        ok: true,
        persistedToDb: result.persistedToDb,
        updatedPreferences: result.updatedPreferences,
      });
    } catch (err) {
      console.warn(
        '[creator-brain/preferences/remove] Error:',
        err instanceof Error ? err.message : err
      );
      return res.status(500).json({
        ok: false,
        error: 'Could not remove preference from Creator Brain right now.',
      });
    }
  });

  // Two-Step Apify Residential Proxy Instagram View Enrichment API
  app.use(createInstagramEnrichmentRouter());

  // Official Instagram Messaging API ("Send to @YouTuMax" DM Bot) Webhooks, Pairing, Inbox & Simulator
  app.use(createInstagramBotRouter());

  // Shared Supabase + ScrapeCreators + Cloudflare R2 Instagram Reels Feed, Vault & Lazy MP4 Player API
  app.use(createReelsFeedRouter());

  // Instagram Music & Audio Library API (passive audio harvesting, search/trending/link pull, streaming & .m4a downloads)
  app.use(createAudioLibraryRouter());

  // Persistent Strategy Board Canvas Items API
  app.use(createBoardItemsRouter());

  // Authenticated Quick Note Image Upload API (Cloudflare R2 Bridge)
  app.use(createNotesUploadRouter());

  // Server-Side Timeline Items CRUD API (Dynamic Timeline Tabs in Schedule & Focus)
  app.use(createTimelineItemsRouter());

  // Zero-Cost Read-Only Workspace Search API for AI Agent @ Autocomplete
  app.use(createWorkspaceSearchRouter());

  // Format-Native Reference Reel Analyzer API (Adapt in Studio + Creator Nervous System)
  app.use(createStudioInspirationRouter());

  // SSRF-Safe Public URL Scraper & Instagram/TikTok CDN Media Proxies
  app.use(
    createMediaProxyRouter({
      generateStructuredJson,
      formatErrorMessage,
      getTrackedModelUsed,
      defaultModel: TIER_2_CREATIVE_MODEL,
    })
  );

  // Modular 10-Second Post-Publish Check-In -> Voice DNA Learning API
  app.use(createPerformanceCheckinRouter());

  // Phase 2 Auto-Learning Heart Loop API (Instagram auto-sync + unified Brain Rules view/dismiss)
  app.use(createHeartLoopRouter());

  // Phase 3 Creative Director Soul & Autonomous Execution API (/api/director/pulse & /api/director/execute-pack)
  app.use(createDirectorSoulRouter());

  // Modular Voice DNA Script Fidelity Pass API (1-Tap "Sound More Like Me")
  app.use(
    createScriptFidelityRouter({
      generateStructuredJson,
      formatErrorMessage,
      resolveBrainBlock: async (req, formatHint, goalHint) => {
        const identity = resolveBrainRequestIdentity(req as AuthRequest);
        const taxonomy = extractTaxonomySelectionFromBody(req.body);
        const brainCtx = await buildBrainContext({
          userId: identity.userId,
          profileId: identity.profileId,
          taskType: 'script_studio',
          creatorDna: buildBrainDnaInputFromRequest(req as AuthRequest),
          formatHint,
          goalHint,
          ...(taxonomy ? { taxonomySelection: taxonomy } : {}),
        });
        return {
          brainBlock: compileBrainPromptBlock(brainCtx),
          toneOfVoice: brainCtx.dna.toneOfVoice,
          bannedWords: brainCtx.dna.tabooWords,
          applyPolicy: <T,>(data: T) =>
            applyBrainPolicyToJson(data, brainCtx, {
              skipKeys: ['beatId', 'section', 'targetField'],
              stripMarkdownHeadings: true,
            }).data as T,
        };
      },
    })
  );

  // Unified server-side Gemini 4 Hydrogen route (/api/ai) — strictly admin-locked to prevent open proxy abuse
  app.post('/api/ai', requireVerifiedAdmin, async (req, res) => {
    try {
      const { prompt, systemInstruction, reasoningLevel, parts, responseSchema } = req.body ?? {};
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
      const hasParts = Array.isArray(parts) && parts.length > 0;
      if (!cleanPrompt && !hasParts) {
        return res.status(400).json({ error: 'Provide a prompt or media parts for /api/ai.' });
      }

      const level = normalizeReasoningLevel(
        reasoningLevel ?? getRequestReasoningLevel(),
        'LOW'
      );
      const ai = getGenAIClient();
      const contents = hasParts
        ? {
            parts: [
              ...parts.slice(0, 6),
              ...(cleanPrompt ? [{ text: compactPromptWhitespace(cleanPrompt).slice(0, 12000) }] : []),
            ],
          }
        : compactPromptWhitespace(cleanPrompt).slice(0, 12000);

      const baseAiConfig = {
        ...(typeof systemInstruction === 'string' && systemInstruction.trim()
          ? { systemInstruction: systemInstruction.trim().slice(0, 4000) }
          : {}),
        ...(responseSchema && typeof responseSchema === 'object'
          ? {
              responseMimeType: 'application/json',
              responseSchema: responseSchema as Record<string, unknown>,
            }
          : {}),
      };

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'general',
        contents: contents as never,
        config: baseAiConfig,
      } as any);

      return res.json({
        text: (response.text ?? '').trim(),
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 0. Generate 4 fresh niche-calibrated starter spark ideas (4h server cache + Gemini 4 Hydrogen LOW)
  app.post('/api/brainstorm/sparks', async (req, res) => {
    try {
      const creator = getActiveCreatorLabel();
      const { niche, styleDNA, previousSparks, targetDurationSeconds, forceRefresh, ecoMode } = req.body ?? {};
      const targetSec = Math.max(
        15,
        Math.min(300, Number(targetDurationSeconds) || styleDNA?.targetDurationSeconds || 40)
      );
      const safeNiche =
        typeof niche === 'string' && niche.trim()
          ? niche.trim()
          : creator.niche;
      const sparksIdentity = resolveBrainRequestIdentity(req);
      const sparksTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const sparksBrainCtx = await buildBrainContext({
        userId: sparksIdentity.userId,
        profileId: sparksIdentity.profileId,
        taskType: 'brainstorm',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(safeNiche ? { primaryNiche: safeNiche } : {}),
        }),
        ...(sparksTaxonomy ? { taxonomySelection: sparksTaxonomy } : {}),
      });
      const sparksUiLang = getRequestUiLanguage(req);
      const sparksLangDirective = buildAiLanguageDirective({
        uiLanguage: sparksUiLang,
        contentLanguage: sparksBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const sparksBrainBlock = compileBrainPromptBlock(sparksBrainCtx);
      const useFilmmakingAngles = creator.includesFilmmaking || isFilmmakingNiche(safeNiche);
      const sparksTaxonomyKey = serializeTaxonomyForCacheKey(sparksTaxonomy);
      const cacheKey = buildCompactCacheKey([
        creator.cacheKeyPart,
        sparksBrainCtx.profileId,
        sparksBrainCtx.dna.viralPatternMode,
        sparksUiLang,
        sparksBrainCtx.dna.contentOutputLanguage || '',
        safeNiche,
        styleDNA?.name || 'default',
        targetSec,
        ...(sparksTaxonomyKey ? [sparksTaxonomyKey] : []),
      ]);

      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || sparksBrainCtx.dna.wpm || 132}`
        : `vdna:off:${sparksBrainCtx.dna.wpm}`;

      const prevList = Array.isArray(previousSparks)
        ? previousSparks.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 8)
        : [];

      const avoidBlock =
        prevList.length > 0
          ? `\nAvoid repeating:\n${prevList.map((s) => `- ${s}`).join('\n')}`
          : '';

      const angleGuide = useFilmmakingAngles
        ? `1. Practical framing, camera, or lighting craft tied directly to ${safeNiche}
2. Real-world solo workflow or behind-the-scenes breakdown in ${safeNiche}
3. Contrarian mistake-vs-fix comparison viewers immediately recognize in ${safeNiche}
4. Pacing, visual hook, or storytelling breakdown that boosts retention in ${safeNiche}`
        : `1. Contrarian myth-buster that challenges common bad advice in ${safeNiche}
2. Concrete step-by-step system, proof, or teardown in ${safeNiche}
3. High-contrast visual comparison (mistake vs. fixed approach) native to ${safeNiche}
4. Practical high-save framework or real-world story hook for ${safeNiche}`;

      const prompt = `${sparksLangDirective}

${sparksBrainBlock}

Brainstorm 4 fresh, scroll-stopping Instagram Reel starter sparks for ${creator.summary} (~${targetSec}s).
Niche / Industries: ${safeNiche}
Voice: ${styleDNA?.voiceTone || sparksBrainCtx.dna.toneOfVoice || creator.voiceSummary}
Hook: ${styleDNA?.hookPattern || 'Pain-point conditional + contrarian root cause'}${avoidBlock}

1 spark per angle:
${angleGuide}

Each spark: 1 crisp sentence (10-20 words), concrete details native to ${safeNiche}, zero generic fluff. Return exactly 4 sparks.`;

      const cachedRun = await runWithPersistentAiCache({
        taskType: 'sparks',
        normalizedInput: {
          creatorKey: creator.cacheKeyPart,
          profileId: sparksBrainCtx.profileId,
          viralPatternMode: sparksBrainCtx.dna.viralPatternMode,
          uiLanguage: sparksUiLang,
          outputLanguage: sparksBrainCtx.dna.contentOutputLanguage,
          niche: safeNiche,
          styleName: styleDNA?.name || 'default',
          targetSec,
          ...(sparksTaxonomyKey ? { taxonomy: sparksTaxonomyKey } : {}),
        },
        promptVersion: 'v3-brain',
        voiceDnaVersion,
        ttlMs: 24 * 60 * 60 * 1000,
        forceRefresh: Boolean(forceRefresh),
        execute: async () => {
          const parsed = await generateStructuredJson({
            prompt,
            task: 'sparks',
            ecoMode: Boolean(ecoMode),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sparks: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['sparks'],
            },
          });

          const sparksList = Array.isArray(parsed.sparks)
            ? parsed.sparks
                .filter((s): s is string => typeof s === 'string' && s.trim().length > 8)
                .map((s) => s.replace(/\s+/g, ' ').trim())
                .slice(0, 4)
            : [];

          if (sparksList.length < 4) {
            throw new Error('Could not generate 4 fresh spark ideas. Please tap Refresh again.');
          }
          return { data: sparksList, modelUsed: TIER_2_CREATIVE_MODEL };
        },
      });

      if (cachedRun.cached) {
        recordAiRouterCacheHit({
          byokApiKey: getActiveAiRouterContext().byokApiKey,
          task: 'sparks',
          modelUsed: cachedRun.modelUsed,
        });
      }
      const policySparks = applyBrainPolicyToJson(
        { sparks: cachedRun.data },
        sparksBrainCtx,
        { stripMarkdownHeadings: true }
      ).data.sparks;
      sparksResponseCache.set(cacheKey, policySparks, SPARKS_CACHE_TTL_MS);
      return res.json({
        sparks: policySparks,
        generatedAt: cachedRun.createdAtIso,
        cached: cachedRun.cached,
        aiCalls: cachedRun.cached ? 0 : 1,
      });
    } catch (err) {
      const formatted = formatErrorMessage(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 1. Generate personalized director interview questions
  app.post('/api/brainstorm/questions', async (req, res) => {
    try {
      const {
        rawThought,
        niche,
        styleDNA,
        previousQA,
        targetDurationSeconds,
        performanceContext,
        ecoMode,
      } = req.body ?? {};
      if (!rawThought || typeof rawThought !== 'string' || !rawThought.trim()) {
        return res.status(400).json({ error: 'Please share a rough thought, topic, or opinion first.' });
      }

      const targetSec = Math.max(15, Math.min(300, Number(targetDurationSeconds) || styleDNA?.targetDurationSeconds || 40));
      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `\nCREATOR AUDIENCE PERFORMANCE MEMORY (apply proven winning mechanics & AI-learned rules, avoid flop traps):\n${compactPromptWhitespace(performanceContext).slice(0, 1150)}\n`
          : '';

      const qaContext =
        Array.isArray(previousQA) && previousQA.length > 0
          ? `\nPrevious questions & answers already collected (ask deeper, non-overlapping follow-up questions):\n${previousQA
              .map((q: { question: string; answer: string }) => `Q: ${q.question}\nA: ${q.answer || '(skipped)'}`)
              .join('\n\n')}`
          : '';

      const creator = getActiveCreatorLabel();
      const effectiveNiche = (typeof niche === 'string' && niche.trim() ? niche.trim() : creator.niche);
      const questionsIdentity = resolveBrainRequestIdentity(req);
      const questionsTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const questionsBrainCtx = await buildBrainContext({
        userId: questionsIdentity.userId,
        profileId: questionsIdentity.profileId,
        taskType: 'brainstorm',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(effectiveNiche ? { primaryNiche: effectiveNiche } : {}),
        }),
        goalHint: rawThought.trim().slice(0, 120),
        ...(questionsTaxonomy ? { taxonomySelection: questionsTaxonomy } : {}),
      });
      const questionsUiLang = getRequestUiLanguage(req);
      const questionsLangDirective = buildAiLanguageDirective({
        uiLanguage: questionsUiLang,
        contentLanguage: questionsBrainCtx.dna.contentOutputLanguage,
        scope: 'chat_and_coaching',
      });
      const questionsBrainBlock = compileBrainPromptBlock(questionsBrainCtx);
      const prompt = `${questionsLangDirective}

${questionsBrainBlock}

You are a sharp short-form content director and script strategist helping ${creator.summary} turn a raw thought into an original, non-generic ~${targetSec}-second Reel in their signature style.

ACTIVE BLUEPRINT STYLE DNA:
- Name: ${styleDNA?.name || `${effectiveNiche} Blueprint`}
- Voice & Tone: ${styleDNA?.voiceTone || questionsBrainCtx.dna.toneOfVoice || creator.voiceSummary}
- Hook Pattern: ${styleDNA?.hookPattern || 'Pain-point conditional + contrarian root cause'}
- Visual Signature: ${styleDNA?.visualSignature || 'Split-screen before/after + domain-native visual proof + crisp presenter delivery'}

CREATOR INPUT:
- Raw Thought / Spark: "${rawThought.trim()}"
- Creator Niche / Industries: "${effectiveNiche}"
- Target Video Length: ~${targetSec} seconds
${perfBlock}${qaContext}

TASK:
Ask exactly 4 incisive, personal interview questions that pull out original details ONLY this creator knows—so their video will never sound like generic AI advice.
Cover four distinct angles:
1. Contrarian Conviction (what common advice in ${effectiveNiche} makes them roll their eyes?)
2. Specific Proof / Mechanism (what exact number, framework, method, tool, or habit do they actually use?)
3. Visual Contrast / Proof (what unmistakable split-screen "Mistake vs Fixed" visual, diagram, or demo can they show on screen?)
4. Lived Friction / Real Story (when did they learn this the hard way, or what mistake ruins beginners?)

Keep every question concise, direct, and conversational. Provide a concrete example placeholder answer for each question.
${buildFactualPreservationPromptRules(rawThought)}`;

      const hasPreviousQA = Array.isArray(previousQA) && previousQA.length > 0;
      const questionsTaxonomyKey = serializeTaxonomyForCacheKey(questionsTaxonomy);
      const questionsCacheKey = !hasPreviousQA
        ? buildCompactCacheKey([
            creator.cacheKeyPart,
            questionsBrainCtx.profileId,
            questionsBrainCtx.dna.viralPatternMode,
            questionsUiLang,
            questionsBrainCtx.dna.contentOutputLanguage || '',
            rawThought,
            effectiveNiche,
            styleDNA?.name,
            targetSec,
            perfBlock,
            ...(questionsTaxonomyKey ? [questionsTaxonomyKey] : []),
          ])
        : null;

      if (questionsCacheKey) {
        const cached = questionsResponseCache.get(questionsCacheKey);
        if (cached) {
          return res.json(cached.value);
        }
      }

      const parsed = await generateStructuredJson({
        prompt,
        task: 'questions',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  category: { type: Type.STRING },
                  question: { type: Type.STRING },
                  whyItMatters: { type: Type.STRING },
                  placeholder: { type: Type.STRING },
                },
                required: ['id', 'category', 'question', 'whyItMatters', 'placeholder'],
              },
            },
          },
          required: ['questions'],
        },
      });
      const policyQuestions = applyBrainPolicyToJson(parsed, questionsBrainCtx, {
        skipKeys: ['id', 'category'],
        stripMarkdownHeadings: true,
      }).data;
      if (questionsCacheKey) {
        questionsResponseCache.set(questionsCacheKey, policyQuestions, SHORT_CACHE_TTL_MS);
      }
      return res.json(policyQuestions);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 1b. Multimodal Voice DNA Speaking Test Analyzer (Audio Blob(s) or Raw Spoken Text -> Style-Only Voice DNA)
  const VOICE_DNA_ANALYSIS_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      measuredWpm: { type: Type.INTEGER },
      pacingAndRhythm: { type: Type.STRING },
      toneAndEnergy: { type: Type.STRING },
      signaturePhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
      wordsToAvoid: { type: Type.ARRAY, items: { type: Type.STRING } },
      cadenceSnippets: { type: Type.ARRAY, items: { type: Type.STRING } },
      summaryRules: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    required: [
      'measuredWpm',
      'pacingAndRhythm',
      'toneAndEnergy',
      'signaturePhrases',
      'wordsToAvoid',
      'cadenceSnippets',
      'summaryRules',
    ],
  };

  app.post('/api/voice-dna/analyze', async (req, res) => {
    try {
      const { recordings, fallbackTranscript, durationSec } = req.body ?? {};
      const validRecordings = Array.isArray(recordings)
        ? recordings
            .filter(
              (r: unknown): r is Record<string, unknown> =>
                Boolean(r && typeof r === 'object' && typeof (r as Record<string, unknown>).audioBase64 === 'string')
            )
            .slice(0, 3)
            .map((r, idx) => {
              const rawB64 = String(r.audioBase64 || '').trim();
              const cleanBase64 = rawB64.includes(',') ? rawB64.split(',').pop() || '' : rawB64;
              const mimeType = normalizeAudioMimeType(
                typeof r.mimeType === 'string' ? r.mimeType : 'audio/webm'
              );
              return {
                audioBase64: cleanBase64,
                mimeType,
                stepLabel:
                  typeof r.stepLabel === 'string' && r.stepLabel.trim()
                    ? r.stepLabel.trim().slice(0, 80)
                    : `Step ${idx + 1}`,
                promptText:
                  typeof r.promptText === 'string' && r.promptText.trim()
                    ? r.promptText.trim().slice(0, 220)
                    : 'Casual everyday voice note',
                durationSec:
                  typeof r.durationSec === 'number' && Number.isFinite(r.durationSec) && r.durationSec > 0
                    ? Math.round(r.durationSec)
                    : undefined,
              };
            })
            .filter((r) => r.audioBase64.length > 64)
        : [];

      const cleanFallbackText =
        typeof fallbackTranscript === 'string' ? fallbackTranscript.trim().slice(0, 8000) : '';

      if (validRecordings.length === 0 && cleanFallbackText.length < 20) {
        return res.status(400).json({
          error:
            'Please record a 30–60 second voice clip, upload a short voice memo, or paste at least a couple of sentences of natural spoken text.',
        });
      }

      const brainIdentity = resolveBrainRequestIdentity(req);
      const voiceBrainCtx = await buildBrainContext({
        userId: brainIdentity.userId,
        profileId: brainIdentity.profileId,
        taskType: 'voice_mirror',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: cleanFallbackText.slice(0, 120) || 'Voice DNA Extraction',
      });
      const compiledVoiceBrain = compileBrainPromptBlock(voiceBrainCtx);
      const voiceUiLang = getRequestUiLanguage(req);
      const voiceLangDirective = buildAiLanguageDirective({
        uiLanguage: voiceUiLang,
        contentLanguage: voiceBrainCtx?.dna?.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });

      const analysisPrompt = `${voiceLangDirective}\n\n${compiledVoiceBrain}\n\n${buildVoiceDnaMultimodalAnalysisPrompt(
        validRecordings.map((r) => ({
          stepLabel: r.stepLabel,
          promptText: r.promptText,
          durationSec: r.durationSec,
        })),
        cleanFallbackText || undefined
      )}`;

      let voiceDna: VoiceDnaProfile | null = null;
      let fallbackUsed = false;

      const { provider: effectiveVoiceProvider } = resolveEffectiveProviderAndKey();
      if (effectiveVoiceProvider === 'vertex_ai' && validRecordings.length > 0) {
        const totalAudioBytes = validRecordings.reduce(
          (sum, rec) => sum + Buffer.byteLength(rec.audioBase64, 'base64'),
          0
        );
        const audioSizeCheck = validateVertexInlineMediaBytes(totalAudioBytes, 'Voice DNA audio clip');
        if (!audioSizeCheck.valid) {
          return res.status(400).json({ error: audioSizeCheck.error });
        }
      }

      try {
        const parts: Array<Record<string, unknown>> = [];
        for (const rec of validRecordings) {
          parts.push({
            inlineData: {
              mimeType: rec.mimeType,
              data: rec.audioBase64,
            },
          });
        }
        parts.push({ text: analysisPrompt });

        const safeVoiceRes = await safeStructuredCall<Record<string, unknown>>({
          task: 'voice-dna-analyze',
          contents: [{ role: 'user', parts }],
          responseSchema: VOICE_DNA_ANALYSIS_SCHEMA,
          skipCreatorContext: true,
          throwOnQuotaOrAuthError: true,
          validate: (cand) => validateAgainstResponseSchema(cand, VOICE_DNA_ANALYSIS_SCHEMA),
          buildFallback: () =>
            (buildLocalVoiceDnaFallbackFromText(
              cleanFallbackText || 'Direct, practical spoken cadence with clear emphasis and zero AI clichés.',
              typeof durationSec === 'number' ? durationSec : undefined
            ) as unknown as Record<string, unknown>) || {},
        });

        const parsed = safeVoiceRes.data;
        fallbackUsed = safeVoiceRes.usedFallback;
        const nowIso = new Date().toISOString();
        voiceDna = sanitizeVoiceDnaProfile({
          ...parsed,
          enabled: true,
          wpmSource: validRecordings.length > 0 ? 'measured' : 'estimated',
          sampleCount: Math.max(1, validRecordings.length),
          analyzedAt: nowIso,
          updatedAt: nowIso,
        });
      } catch (aiErr) {
        if (cleanFallbackText.length >= 20) {
          voiceDna = buildLocalVoiceDnaFallbackFromText(
            cleanFallbackText,
            typeof durationSec === 'number' ? durationSec : undefined
          );
          fallbackUsed = true;
        } else {
          throw aiErr;
        }
      }

      if (!voiceDna) {
        return res.status(502).json({
          error: 'Could not extract a clear Voice DNA profile from that sample. Try speaking a bit longer or closer to the mic.',
        });
      }

      voiceDna = applyBrainPolicyToJson(voiceDna, voiceBrainCtx, {
        skipKeys: [
          'measuredWpm',
          'wpm',
          'wpmSource',
          'sampleCount',
          'enabled',
          'version',
          'fallbackUsed',
          'analyzedAt',
          'updatedAt',
          'model',
        ],
      }).data;

      // Persist directly to synced user profile if authenticated
      const resolvedCtx = getRequestCreatorContext();
      if (resolvedCtx?.userUid) {
        try {
          const existing = await getUserProfile(resolvedCtx.userUid);
          if (existing) {
            await upsertUserProfile(resolvedCtx.userUid, {
              ...existing,
              voiceDna,
              aiContext: {
                ...existing.aiContext,
                voiceDna,
              },
            });
            invalidateBrainCache(resolvedCtx.userUid, brainIdentity.profileId);
          }
        } catch {
          // Non-fatal: client also saves via profile sync & localStorage
        }
      }

      return res.json({
        voiceDna,
        fallbackUsed,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 1c. Instant "Voice Mirror" Preview (tests exact Voice DNA on a raw IG Story sequence + YouTuMax AI Agent reply)
  app.post('/api/voice-dna/preview', async (req, res) => {
    try {
      const { voiceDna: rawVoiceDna, topic, niche } = req.body ?? {};
      const cleanVoiceDna = sanitizeVoiceDnaProfile({
        ...(rawVoiceDna && typeof rawVoiceDna === 'object' ? rawVoiceDna : {}),
        enabled: true,
      });
      if (!cleanVoiceDna) {
        return res.status(400).json({ error: 'Complete your Speaking Test first so we can preview your Voice DNA.' });
      }

      const creator = getActiveCreatorLabel();
      const safeTopic =
        typeof topic === 'string' && topic.trim()
          ? topic.trim().slice(0, 180)
          : `a behind-the-scenes moment from working on ${typeof niche === 'string' && niche.trim() ? niche.trim().slice(0, 80) : creator.niche}`;

      const voiceBlock = buildVoiceDnaPrompt(cleanVoiceDna);
      const storyRules = buildInstagramStorySequenceRules(cleanVoiceDna);
      const previewIdentity = resolveBrainRequestIdentity(req);
      const previewBrainCtx = await buildBrainContext({
        userId: previewIdentity.userId,
        profileId: previewIdentity.profileId,
        taskType: 'voice_mirror',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(typeof niche === 'string' && niche.trim() ? { primaryNiche: niche.trim() } : {}),
          voiceDna: cleanVoiceDna,
        }),
        goalHint: safeTopic,
      });
      const compiledPreviewBrain = compileBrainPromptBlock(previewBrainCtx);
      const previewUiLang = getRequestUiLanguage(req);
      const previewLangDirective = buildAiLanguageDirective({
        uiLanguage: previewUiLang,
        contentLanguage: previewBrainCtx?.dna?.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });

      const previewPrompt = `${previewLangDirective}

${compiledPreviewBrain}

Generate a quick, ultra-authentic "Voice Mirror" preview proving you have nailed this creator's natural spoken voice.

TOPIC FOR THIS SAMPLE: "${safeTopic}"

TASK:
1. storyTitle: Short, casual title for a 3-to-4-frame Instagram Story sequence (3–7 words).
2. storySequence: Exactly 3 to 4 realistic, tap-through Instagram Story frames following the Instagram Story Generation Rules below. Every line of onScreenOrSpoken MUST sound 100% like THIS creator talking to a friend—zero banned AI buzzwords, zero fake hype.
   - frameNumber: 1, 2, 3, (optional 4)
   - frameType: e.g. "Raw BTS photo", "8-sec casual selfie clip", "POV / screen clip", "Text-on-dark-photo"
   - visualOrClip: Ultra-simple 1-line description of what's on camera
   - onScreenOrSpoken: Exact casual on-screen text or unscripted talking bullet in their Voice DNA (1–2 short lines max)
   - optionalSticker: Natural 2-option poll or honest question box on at most 1–2 frames (empty string on the other frames)
3. copilotReply: A crisp 2–4 sentence sample reply from YouTuMax AI Agent giving them a quick content tip about "${safeTopic}" written STRICTLY in their Voice DNA (honoring every single rule in their summaryRules and wordsToAvoid).

STRICT FACTUAL GROUNDING RULE:
- Stay strictly on the stated topic ("${safeTopic}") and only reference facts or steps directly implied by it.
- NEVER shift topics, exaggerate outcomes, or fabricate personal failure anecdotes (e.g., claiming the creator "ruined every item they owned" or invented disasters they never mentioned).

${storyRules}`;

      const applyVoicePreviewPolicy = <T extends Record<string, unknown>>(payload: T): T =>
        applyBrainPolicyToJson(payload, previewBrainCtx, {
          skipKeys: ['frameNumber', 'frameType', 'stickerType', 'fallbackUsed'],
        }).data;

      try {
        const previewSchema = {
          type: Type.OBJECT,
          properties: {
            storyTitle: { type: Type.STRING },
            storySequence: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  frameNumber: { type: Type.INTEGER },
                  frameType: { type: Type.STRING },
                  visualOrClip: { type: Type.STRING },
                  onScreenOrSpoken: { type: Type.STRING },
                  optionalSticker: { type: Type.STRING },
                },
                required: ['frameNumber', 'frameType', 'visualOrClip', 'onScreenOrSpoken'],
              },
            },
            copilotReply: { type: Type.STRING },
          },
          required: ['storyTitle', 'storySequence', 'copilotReply'],
        };

        const safePreview = await safeStructuredCall<Record<string, unknown>>({
          task: 'voice-dna-preview',
          contents: previewPrompt,
          systemInstruction: voiceBlock,
          responseSchema: previewSchema,
          skipCreatorContext: true,
          validate: (cand) => validateAgainstResponseSchema(cand, previewSchema),
          buildFallback: () =>
            buildLocalVoiceDnaPreviewFallback(cleanVoiceDna, safeTopic) as unknown as Record<
              string,
              unknown
            >,
        });
        return res.json({
          preview: applyVoicePreviewPolicy(safePreview.data),
          fallbackUsed: safePreview.usedFallback,
        });
      } catch (aiErr) {
        const { status } = formatErrorMessage(aiErr);
        if (status === 429 || status === 503 || status >= 500) {
          const fallbackPreview = applyVoicePreviewPolicy(
            buildLocalVoiceDnaPreviewFallback(cleanVoiceDna, safeTopic) as unknown as Record<
              string,
              unknown
            >
          );
          return res.json({ preview: fallbackPreview, fallbackUsed: true });
        }
        const { message } = formatErrorMessage(aiErr);
        return res.status(status).json({ error: message });
      }
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 2. Synthesize 3 original episode pitches from raw thought + interview answers + target video length
  app.post('/api/brainstorm/ideas', async (req, res) => {
    try {
      const {
        rawThought,
        niche,
        styleDNA,
        questionsAndAnswers,
        targetDurationSeconds,
        performanceContext,
        seriesModeEnabled,
        ecoMode,
      } = req.body ?? {};
      if (!rawThought || typeof rawThought !== 'string' || !rawThought.trim()) {
        return res.status(400).json({ error: 'Raw thought is required to generate ideas.' });
      }

      const useSeriesMode = seriesModeEnabled === true;
      const targetSec = Math.max(15, Math.min(300, Number(targetDurationSeconds) || styleDNA?.targetDurationSeconds || 40));
      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `\nCREATOR AUDIENCE PERFORMANCE MEMORY (replicate proven winning mechanics & AI-learned rules, avoid flop traps):\n${compactPromptWhitespace(performanceContext).slice(0, 1150)}\n`
          : '';

      const qaBlock = Array.isArray(questionsAndAnswers)
        ? questionsAndAnswers
            .map(
              (item: { category: string; question: string; answer: string }, idx: number) =>
                `${idx + 1}. [${item.category}] ${item.question}\n   Creator's Answer: ${
                  item.answer?.trim() ? item.answer.trim() : '(Not specified — infer carefully from raw thought)'
                }`
            )
            .join('\n\n')
        : 'No interview answers provided.';

      const seriesRule = useSeriesMode
        ? 'Series Mode is ON: include natural episodic "Day X of Y" series continuity and a next-episode teaser in nextDayBridge.'
        : 'Standalone Mode (Series Mode is OFF): DO NOT use "Day X of Y", "Day 31", or "Tomorrow (Day X)" phrasing anywhere. For nextDayBridge, write a strong natural standalone follow/save CTA or related topic hook.';

      const creator = getActiveCreatorLabel();
      const requestCtx = getRequestCreatorContext();
      const bodyGear =
        typeof (req.body as Record<string, unknown> | undefined)?.cameraGear === 'string'
          ? String((req.body as Record<string, unknown>).cameraGear).trim()
          : '';
      const effectiveNiche = (typeof niche === 'string' && niche.trim() ? niche.trim() : creator.niche);
      const brainstormIdentity = resolveBrainRequestIdentity(req);
      const brainstormTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const brainstormBrainCtx = await buildBrainContext({
        userId: brainstormIdentity.userId,
        profileId: brainstormIdentity.profileId,
        taskType: 'brainstorm',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(effectiveNiche ? { primaryNiche: effectiveNiche } : {}),
          ...(bodyGear ? { gearFormat: bodyGear } : {}),
        }),
        goalHint: rawThought.trim().slice(0, 120),
        ...(brainstormTaxonomy ? { taxonomySelection: brainstormTaxonomy } : {}),
      });
      const brainstormBrainBlock = compileBrainPromptBlock(brainstormBrainCtx);
      const voiceDnaWpm = brainstormBrainCtx.dna.wpm || getEffectiveVoiceDnaWpm();
      const [minW, maxW] = getWordBudgetForSeconds(targetSec, voiceDnaWpm);
      const profileVoiceStyle =
        typeof requestCtx?.profile?.brandIdentity?.toneOfVoice === 'string'
          ? requestCtx.profile.brandIdentity.toneOfVoice.trim()
          : '';
      const effectiveTone =
        profileVoiceStyle ||
        brainstormBrainCtx.dna.toneOfVoice ||
        (requestCtx?.aiContext?.voiceDnaSummary || '').trim() ||
        styleDNA?.voiceTone ||
        creator.voiceSummary;

      const ideasUiLang = getRequestUiLanguage(req);
      const ideasLangDirective = buildAiLanguageDirective({
        uiLanguage: ideasUiLang,
        contentLanguage: brainstormBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `${ideasLangDirective}

${brainstormBrainBlock}

You are a creative director transforming ${creator.summary}'s raw thought and personal interview answers into 3 ORIGINAL, sharply differentiated short-form video pitches modeled on their Production Blueprint style.

ACTIVE STYLE DNA & CREATOR ALIGNMENT:
- Tone of Voice (STRICTLY MATCH THIS TONE — never force aggressive/contrarian hype unless requested): ${effectiveTone}
- Hook Pattern: ${styleDNA?.hookPattern || 'Immediate relatable problem or surprising result with zero intro filler'}
- Target Duration: ~${targetSec} seconds (~${minW}–${maxW} spoken words)
- Format Rule: ${seriesRule}
${perfBlock}
CREATOR RAW THOUGHT:
"${rawThought.trim()}"
Niche / Industries: ${effectiveNiche}

CREATOR'S PERSONAL INTERVIEW ANSWERS (USE THESE SPECIFIC DETAILS—DO NOT BE GENERIC):
${qaBlock}

TASK:
Generate exactly 3 distinct, original video pitches (Angle 1: Direct Practical Hook, Angle 2: Step-by-Step System / Breakdown, Angle 3: Deeper Insight / High-Value Detail) — all written strictly in the creator's saved Tone of Voice (NEVER use clichéd "secret sauce" phrasing).
Set targetLength for every pitch to "~${targetSec} seconds".
Every pitch MUST weave in the creator's actual answers, numbers, tools, and visual proof rather than generic textbook tips.
${buildFactualPreservationPromptRules(`${rawThought}\n${qaBlock}`)}`;

      const brainstormTaxonomyKey = serializeTaxonomyForCacheKey(brainstormTaxonomy);
      const ideasCacheKey = buildCompactCacheKey([
        creator.cacheKeyPart,
        brainstormBrainCtx.profileId,
        brainstormBrainCtx.dna.viralPatternMode,
        ideasUiLang,
        brainstormBrainCtx.dna.contentOutputLanguage || '',
        rawThought,
        effectiveNiche,
        styleDNA?.id || styleDNA?.name || 'default',
        targetSec,
        qaBlock,
        perfBlock,
        useSeriesMode ? 'series' : 'standalone',
        Boolean(ecoMode) ? 'eco' : 'std',
        ...(brainstormTaxonomyKey ? [brainstormTaxonomyKey] : []),
      ]);
      const cachedIdeas = ideasResponseCache.get(ideasCacheKey);
      if (cachedIdeas) {
        return res.json({ ...cachedIdeas.value, cached: true });
      }

      const parsed = await generateStructuredJson({
        prompt,
        task: 'ideas',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ideas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  contrarianAngle: { type: Type.STRING },
                  visualHookConcept: { type: Type.STRING },
                  secretSauceTwist: { type: Type.STRING },
                  whyOriginal: { type: Type.STRING },
                  nextDayBridge: { type: Type.STRING },
                  targetLength: { type: Type.STRING },
                },
                required: [
                  'id',
                  'title',
                  'subtitle',
                  'contrarianAngle',
                  'visualHookConcept',
                  'secretSauceTwist',
                  'whyOriginal',
                  'nextDayBridge',
                  'targetLength',
                ],
              },
            },
          },
          required: ['ideas'],
        },
      });
      const sanitizedIdeas = enforceBriefFactsAndAntiFabrication(
        parsed,
        `${rawThought}\n${qaBlock}`
      );
      const policyIdeas = applyBrainPolicyToJson(sanitizedIdeas, brainstormBrainCtx, {
        skipKeys: ['id', 'targetLength'],
        stripMarkdownHeadings: true,
      }).data;
      ideasResponseCache.set(ideasCacheKey, policyIdeas, SHORT_CACHE_TTL_MS);
      return res.json(policyIdeas);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 2b. Brainstorm Power-Up Toolkit (Banger Remix, Story+Location Pairing, Flop Rescue, Voice Clusterer, Hook Battle)
  app.post('/api/brainstorm/toolkit', async (req, res) => {
    try {
      const { mode, payload, styleDNA, performanceContext, ecoMode } = req.body ?? {};
      const validModes = new Set([
        'banger-remix',
        'location-story',
        'flop-rescue',
        'note-cluster',
        'hook-battle',
        'ig-stories',
      ]);
      if (typeof mode !== 'string' || !validModes.has(mode)) {
        return res.status(400).json({ error: 'Invalid Brainstorm toolkit mode.' });
      }

      const creator = getActiveCreatorLabel();
      const toolkitIdentity = resolveBrainRequestIdentity(req);
      const toolkitTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const toolkitBrainCtx =
        mode === 'ig-stories'
          ? null
          : await buildBrainContext({
              userId: toolkitIdentity.userId,
              profileId: toolkitIdentity.profileId,
              taskType: 'brainstorm',
              creatorDna: buildBrainDnaInputFromRequest(req),
              ...(toolkitTaxonomy ? { taxonomySelection: toolkitTaxonomy } : {}),
            });
      const voiceTone = styleDNA?.voiceTone || toolkitBrainCtx?.dna.toneOfVoice || creator.voiceSummary;
      const toolkitBrainBlock = toolkitBrainCtx
        ? compileBrainPromptBlock(toolkitBrainCtx)
        : '';
      const perfBlock = [
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `\nPROVEN AUDIENCE PERFORMANCE MEMORY:\n${compactPromptWhitespace(performanceContext).slice(0, 950)}\n`
          : '',
        toolkitBrainBlock ? `\n${toolkitBrainBlock}\n` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const toolkitProtectedKeys = [
        'id',
        'angleType',
        'hookShapeLabel',
        'archetypeId',
        'zoneId',
        'targetSeconds',
        'floor',
        'dayIndex',
        'cached',
        'aiCalls',
      ];
      const applyToolkitPolicy = <T extends Record<string, unknown>>(data: T): T =>
        toolkitBrainCtx
          ? applyBrainPolicyToJson(data, toolkitBrainCtx, {
              skipKeys: toolkitProtectedKeys,
              stripMarkdownHeadings: true,
            }).data
          : data;

      const toolkitUiLang = getRequestUiLanguage(req);
      const toolkitScriptLangDirective = buildAiLanguageDirective({
        uiLanguage: toolkitUiLang,
        contentLanguage: toolkitBrainCtx?.dna.contentOutputLanguage || null,
        scope: 'script_and_content',
      });
      const toolkitCoachingLangDirective = buildAiLanguageDirective({
        uiLanguage: toolkitUiLang,
        contentLanguage: toolkitBrainCtx?.dna.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });

      if (mode === 'banger-remix') {
        const script = payload?.script;
        if (!script?.title) {
          return res.status(400).json({ error: 'Select a Banger script to remix.' });
        }
        const beatSummary = Array.isArray(script.timeline)
          ? script.timeline
              .slice(0, 6)
              .map((b: { section?: string; spokenScript?: string }) => `${b.section}: ${b.spokenScript || ''}`)
              .join(' | ')
          : '';
        const prompt = `${toolkitScriptLangDirective}

You are a viral short-form content strategist for ${creator.summary} (${voiceTone}).
Take this PROVEN BANGER script and spin it into exactly 3 distinct follow-up angles:
1. angleType="part-2" ("Part 2 Follow-Up", ~40s): natural sequel raising stakes or revealing the next step.
2. angleType="contrarian" ("Contrarian Opposite Take", ~38s): flips the original thesis to show when breaking the rule works better.
3. angleType="fast-25s" ("Faster 25s Hook-First Cut", ~25s): ruthless ~65-word punchy version opening straight on visual proof.

SOURCE BANGER:
- Title: ${script.title}
- Goal: ${script.goal || ''}${
          typeof script.performanceLog?.followersGained === 'number' &&
          script.performanceLog.followersGained > 0
            ? `\n- Followers Gained (Primary Growth Signal): +${Math.round(script.performanceLog.followersGained).toLocaleString()} new followers — preserve the authority framing and viewer-to-follower conversion hook!`
            : ''
        }
- Performance Lesson: ${script.performanceLog?.lesson || 'High saves & watch-through'}
- Beats: ${beatSummary.slice(0, 900)}
${perfBlock}
Return concise, shoot-ready, non-generic angles.`;

        const parsed = await generateStructuredJson({
          prompt,
          task: 'ideas',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              remixes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    angleType: { type: Type.STRING },
                    angleLabel: { type: Type.STRING },
                    targetSeconds: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    openingHook: { type: Type.STRING },
                    visualHookConcept: { type: Type.STRING },
                    twist: { type: Type.STRING },
                    whyItWorks: { type: Type.STRING },
                    nextBridge: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'angleType',
                    'angleLabel',
                    'targetSeconds',
                    'title',
                    'openingHook',
                    'visualHookConcept',
                    'twist',
                    'whyItWorks',
                    'nextBridge',
                  ],
                },
              },
            },
            required: ['remixes'],
          },
        });
        return res.json(applyToolkitPolicy(parsed as Record<string, unknown>));
      }

      if (mode === 'location-story') {
        const storyIdea = String(payload?.storyIdea || '').trim();
        const arcLabel = String(payload?.arcLabel || 'Active Distraction Monologue');
        const gearSetup = String(
          payload?.gearSetup || '24mm Locked-Off Wide Observer (Floor / Bench · 24fps 1/48)'
        );
        const zones = Array.isArray(payload?.zones) ? payload.zones.slice(0, 12) : [];
        if (zones.length === 0) {
          return res.status(400).json({ error: 'At least one mapped location zone is required.' });
        }
        const zoneDirectory = zones
          .map(
            (z: { id: string; floor: number; name: string; zoneType?: string; lightingProfile?: string; lightingNotes?: string; signatureAngles?: string[] }) =>
              `- zoneId="${z.id}" | Floor ${z.floor} · ${sanitizeBrandFreeText(z.name)} (${z.zoneType || 'room'}) | Lighting: ${sanitizeBrandFreeText(z.lightingProfile || z.lightingNotes || '')} | Signature shots: ${(z.signatureAngles || []).slice(0, 2).map(sanitizeBrandFreeText).join('; ')}`
          )
          .join('\n');

        const prompt = `${toolkitScriptLangDirective}

You are a candid self-documentary director crafting viral Instagram Reels in the "Building Out Loud" / Active Distraction style for ${creator.summary} (${voiceTone}).
CRITICAL: NEVER mention any gym chain name or logo (e.g. Basic-Fit, McFIT). Refer only to real architectural room features.

DOCUMENTARY STRATEGY RULES (MUST OBEY EVERY DETAIL):
1. ACTIVE DISTRACTION METHOD: Never have the creator stare stiffly dead-center at the lens like a news anchor. Give them a real room-specific physical task (loading plates, chalking hands, tightening straps, catching breath on a bench, walking through a doorway, wiping sweat) so hands stay busy and the camera feels like an eavesdropped observer.
2. OBSERVER CAMERA FRAMING: Locked-off static environmental wide/medium-wide frames (24–35mm on floor, bench, rack, or high corner), off-axis candid glances, foreground-blocked floor angles, or dark-interior-to-bright-window/doorway silhouettes. Hold static frames 5–12s instead of frantic 1s cuts.
3. NATURAL CONVERSATIONAL SPEECH (120–138 WPM): Write openingHook as a real voice-memo spoken to a friend—NO "Hey guys", NO guru lecture tone. Use one of 4 hook shapes: "Counterintuitive Reversal", "Casual Friend Confession" ("Dude, when I first..."), "Instant-Tell Observation" ("I can tell almost immediately..."), or "Thesis Fragment" ("Filming yourself, documenting your life—it's a lifestyle."). Preserve natural human cadence ("right?", pauses, breaths).
4. BEHAVIOR & UTILITY LOOK: Relaxed open hands while thinking, glancing off-axis mid-thought, real sweat/posture. Plain white/charcoal/grey ribbed tank or heavyweight tee, worn baseball cap (or backwards mid-set), zero loud logos.
5. ORGANIC MUTED FILM PALETTE & SOUND: Lifted matte charcoal shadows, warm-neutral skin, muted concrete/teal-sage tones, soft window bloom, subtle 35mm grain (or selective gritty B&W monochrome for raw physical grit). Keep real ambient room sound (plates clinking, footsteps, breaths) under soft felt piano / muted atmospheric swells.
6. QUIET LINGERING ENDING: Zero "like, comment, and subscribe" begging. End on one calm honest truth, an exhale, walking out of the locked frame, or cutting 0.5s after the last line so it echoes and triggers replays.

STORY SEED: "${sanitizeBrandFreeText(storyIdea || 'Sharing your real work publicly before it feels perfect and why shipping early compounds faster')}"
DOCUMENTARY PLAYBOOK ARC: ${arcLabel}
PREFERRED CAMERA GEAR: ${gearSetup}
MAPPED ROOMS AVAILABLE:
${zoneDirectory}
${perfBlock}
Generate exactly 3 distinct self-documentary Reels paired to 3 different valid zoneIds from the mapped rooms above.
For each pair provide:
- hookShapeLabel: one of "Counterintuitive Reversal", "Casual Friend Confession", "Instant-Tell Observation", "Thesis Fragment"
- activeDistractionTask: exact physical action inside that specific room so the creator is not stiffly staring at the camera
- impossibleCameraShot: concrete locked-off observer / doorway silhouette / floor-level foreground framing using the mapped room
- lightingCue: practical light direction + organic muted film grade (matte charcoal shadows, window bloom, or gritty B&W where appropriate)
- wardrobeAndBehavior: plain utility wardrobe + off-axis body language & breath/pause direction
- audioAndMood: ambient room tone + 125–135 WPM voice-memo cadence + subtle felt-piano/atmospheric bed
- storyBeats:
  - tension: 0:00–0:04 Enter Mid-Action & Mid-Thought
  - turn: 0:04–0:26 Candid Uncut Turn (keep natural pauses & breaths)
  - payoff: Last 6–10s Quiet Lingering Ending (zero CTA begging)`;

        const parsed = await generateStructuredJson({
          prompt,
          task: 'ideas',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pairs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    title: { type: Type.STRING },
                    storyArcLabel: { type: Type.STRING },
                    hookShapeLabel: {
                      type: Type.STRING,
                      enum: [
                        'Counterintuitive Reversal',
                        'Casual Friend Confession',
                        'Instant-Tell Observation',
                        'Thesis Fragment',
                      ],
                    },
                    targetSeconds: { type: Type.INTEGER },
                    zoneId: { type: Type.STRING },
                    zoneName: { type: Type.STRING },
                    floor: { type: Type.INTEGER },
                    filmingSpot: { type: Type.STRING },
                    activeDistractionTask: { type: Type.STRING },
                    lightingCue: { type: Type.STRING },
                    impossibleCameraShot: { type: Type.STRING },
                    wardrobeAndBehavior: { type: Type.STRING },
                    audioAndMood: { type: Type.STRING },
                    gearSetup: { type: Type.STRING },
                    openingHook: { type: Type.STRING },
                    storyBeats: {
                      type: Type.OBJECT,
                      properties: {
                        tension: { type: Type.STRING },
                        turn: { type: Type.STRING },
                        payoff: { type: Type.STRING },
                      },
                      required: ['tension', 'turn', 'payoff'],
                    },
                    whyItHits: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'title',
                    'storyArcLabel',
                    'hookShapeLabel',
                    'targetSeconds',
                    'zoneId',
                    'zoneName',
                    'floor',
                    'filmingSpot',
                    'activeDistractionTask',
                    'lightingCue',
                    'impossibleCameraShot',
                    'wardrobeAndBehavior',
                    'audioAndMood',
                    'gearSetup',
                    'openingHook',
                    'storyBeats',
                    'whyItHits',
                  ],
                },
              },
            },
            required: ['pairs'],
          },
        });
        const cleanPairs = Array.isArray(parsed.pairs)
          ? parsed.pairs.map((p: Record<string, unknown>) => {
              const beats = (p.storyBeats || {}) as Record<string, unknown>;
              return {
                ...p,
                title: sanitizeBrandFreeText(String(p.title || '')),
                zoneName: sanitizeBrandFreeText(String(p.zoneName || '')),
                filmingSpot: sanitizeBrandFreeText(String(p.filmingSpot || '')),
                activeDistractionTask: sanitizeBrandFreeText(String(p.activeDistractionTask || '')),
                lightingCue: sanitizeBrandFreeText(String(p.lightingCue || '')),
                impossibleCameraShot: sanitizeBrandFreeText(String(p.impossibleCameraShot || '')),
                wardrobeAndBehavior: sanitizeBrandFreeText(String(p.wardrobeAndBehavior || '')),
                audioAndMood: sanitizeBrandFreeText(String(p.audioAndMood || '')),
                openingHook: sanitizeBrandFreeText(String(p.openingHook || '')),
                storyBeats: {
                  tension: sanitizeBrandFreeText(String(beats.tension || '')),
                  turn: sanitizeBrandFreeText(String(beats.turn || '')),
                  payoff: sanitizeBrandFreeText(String(beats.payoff || '')),
                },
                whyItHits: sanitizeBrandFreeText(String(p.whyItHits || '')),
              };
            })
          : [];
        return res.json(applyToolkitPolicy({ pairs: cleanPairs }));
      }

      if (mode === 'flop-rescue') {
        const script = payload?.script;
        if (!script?.title) {
          return res.status(400).json({ error: 'Select a script to diagnose and rescue.' });
        }
        const beatsText = Array.isArray(script.timeline)
          ? script.timeline
              .slice(0, 8)
              .map(
                (b: { timeSegment?: string; section?: string; visualCue?: string; spokenScript?: string }) =>
                  `[${b.timeSegment || ''} ${b.section || ''}] Visual: ${b.visualCue || ''} | Spoken: ${b.spokenScript || ''}`
              )
              .join('\n')
          : '';
        const prompt = `${toolkitCoachingLangDirective}

You are a brutally honest short-form retention doctor for ${creator.summary} (${voiceTone}).
Diagnose why this script underperformed (or risks dropping retention) and pitch 3 dramatically stronger re-angles so the core idea isn't wasted.

SCRIPT TO RESCUE:
- Title: ${script.title}
- Logged Outcome: ${script.performanceLog?.outcome || 'draft'} (${script.performanceLog?.views || 0} views${
          typeof script.performanceLog?.followersGained === 'number' &&
          script.performanceLog.followersGained > 0
            ? `, +${Math.round(script.performanceLog.followersGained).toLocaleString()} followers`
            : ''
        })
- Creator Note: ${script.performanceLog?.lesson || 'None'}
- Timeline:\n${beatsText.slice(0, 1200)}
${perfBlock}
Return:
1. issues: 2-3 sharp diagnostic leaks (category: "Weak Hook" | "Slow Middle" | "Vague Payoff" | "Pacing Drag", detail, fixDirection).
2. summary: 1 crisp sentence.
3. rescues: 3 sharply different re-angles (Visual Proof-First Cold Open, Mistake-Inversion Re-Angle, Ruthless ~28s Tight Cut).`;

        const parsed = await generateStructuredJson({
          prompt,
          task: 'ideas',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              issues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    fixDirection: { type: Type.STRING },
                  },
                  required: ['category', 'detail', 'fixDirection'],
                },
              },
              rescues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    strategyLabel: { type: Type.STRING },
                    targetSeconds: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    rescuedHook: { type: Type.STRING },
                    visualFix: { type: Type.STRING },
                    tightenedPayoff: { type: Type.STRING },
                    whyStronger: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'strategyLabel',
                    'targetSeconds',
                    'title',
                    'rescuedHook',
                    'visualFix',
                    'tightenedPayoff',
                    'whyStronger',
                  ],
                },
              },
            },
            required: ['summary', 'issues', 'rescues'],
          },
        });
        return res.json(applyToolkitPolicy(parsed as Record<string, unknown>));
      }

      if (mode === 'note-cluster') {
        const rawDump = String(payload?.rawDump || '').trim();
        const notes = Array.isArray(payload?.notes) ? payload.notes.slice(0, 18) : [];
        if (!rawDump && notes.length === 0) {
          return res.status(400).json({ error: 'Paste a voice rant or select at least one note to cluster.' });
        }
        const notesBlock = notes
          .map((n: { title?: string; content?: string }, i: number) => `${i + 1}. ${n.title || ''}: ${n.content || ''}`)
          .join('\n');

        const activeCreator = getActiveCreatorLabel();
        const prompt = `${toolkitScriptLangDirective}

You are a showrunner for ${activeCreator.summary} (${voiceTone}).
Cluster these rough voice rants, swipe-file drops, and raw notes into 1 to 3 cohesive 3-PART MINI-SERIES with planned Day 1 -> Day 2 -> Day 3 escalation.

RAW VOICE RANT / SWIPE-FILE DROP:
${rawDump.slice(0, 1800) || '(none)'}

SELECTED SAVED NOTES:
${notesBlock.slice(0, 1600) || '(none)'}
${perfBlock}
For each clustered mini-series, output exactly 3 episodes (dayIndex 1, 2, 3) with escalating tension from Day 1 (Spark & Hook) -> Day 2 (On-Set Escalation & Proof) -> Day 3 (Payoff & Final Synthesis).`;

        const parsed = await generateStructuredJson({
          prompt,
          task: 'ideas',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              series: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    themeTitle: { type: Type.STRING },
                    themeRationale: { type: Type.STRING },
                    sourceSnippets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    episodes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          dayIndex: { type: Type.INTEGER },
                          roleLabel: { type: Type.STRING },
                          title: { type: Type.STRING },
                          hook: { type: Type.STRING },
                          visualConcept: { type: Type.STRING },
                          escalationBridge: { type: Type.STRING },
                          targetSeconds: { type: Type.INTEGER },
                        },
                        required: [
                          'dayIndex',
                          'roleLabel',
                          'title',
                          'hook',
                          'visualConcept',
                          'escalationBridge',
                          'targetSeconds',
                        ],
                      },
                    },
                  },
                  required: ['id', 'themeTitle', 'themeRationale', 'sourceSnippets', 'episodes'],
                },
              },
            },
            required: ['series'],
          },
        });
        return res.json(applyToolkitPolicy(parsed as Record<string, unknown>));
      }

      if (mode === 'ig-stories') {
        const mergedInput: Record<string, unknown> = {
          ...(req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}),
          ...(payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}),
        };
        const topicInput = String(
          mergedInput.sourceTopic || mergedInput.prompt || mergedInput.topic || ''
        ).trim();
        const scriptContext = String(mergedInput.scriptContext || '').trim();
        const creatorDnaCtx =
          mergedInput.creatorDnaContext && typeof mergedInput.creatorDnaContext === 'object'
            ? (mergedInput.creatorDnaContext as Record<string, unknown>)
            : null;
        if (!topicInput && !scriptContext && !creatorDnaCtx) {
          return res.status(400).json({ error: 'Enter a topic or pick a script to generate Instagram Story sequences.' });
        }

        const storyConfig = resolveStoryStudioConfig(mergedInput);
        const requestedSequenceCount =
          mergedInput.sequenceCount === 1 || mergedInput.goal || mergedInput.visualMix || mergedInput.ctaMode
            ? 1
            : 3;
        const angleInput = typeof mergedInput.angle === 'string' ? mergedInput.angle.trim() : '';
        const storyPurpose =
          typeof mergedInput.storyPurpose === 'string' ? mergedInput.storyPurpose.trim() : '';
        const variationSeed = mergedInput.variationSeed ? String(mergedInput.variationSeed) : '';

        const dnaLines: string[] = [];
        if (creatorDnaCtx) {
          const brandName = String(creatorDnaCtx.brandName || '').trim();
          const niche = String(creatorDnaCtx.niche || '').trim();
          const toneOfVoice = String(creatorDnaCtx.toneOfVoice || '').trim();
          const visualVibe = String(creatorDnaCtx.visualVibe || '').trim();
          const gearFormat = String(creatorDnaCtx.gearFormat || '').trim();
          const outputLang = String(creatorDnaCtx.contentOutputLanguage || '').trim();
          const offer = String(creatorDnaCtx.offer || '').trim();
          const tabooWords = Array.isArray(creatorDnaCtx.tabooWords)
            ? creatorDnaCtx.tabooWords.map((w) => String(w || '').trim()).filter(Boolean)
            : [];
          const savedCtas = Array.isArray(creatorDnaCtx.savedCtas)
            ? creatorDnaCtx.savedCtas.map((c) => String(c || '').trim()).filter(Boolean)
            : [];
          if (brandName) dnaLines.push(`- Brand / Creator: ${brandName}`);
          if (niche) dnaLines.push(`- Primary Niche: ${niche}`);
          if (storyConfig.pillarNiche) dnaLines.push(`- Active Pillar Focus: ${storyConfig.pillarNiche}`);
          if (toneOfVoice) dnaLines.push(`- Tone of Voice: ${toneOfVoice}`);
          if (visualVibe) dnaLines.push(`- Visual Vibe: ${visualVibe}`);
          if (gearFormat) dnaLines.push(`- Gear / Shot Style: ${gearFormat}`);
          if (offer) dnaLines.push(`- Core Offer: ${offer}`);
          if (outputLang) dnaLines.push(`- Output Language: Write ALL on-screen text, spoken scripts, stickers, and titles in ${outputLang}.`);
          if (savedCtas.length > 0) dnaLines.push(`- Saved Creator CTAs (weave naturally when offer/CTA mode applies): ${savedCtas.join(' | ')}`);
          if (tabooWords.length > 0) dnaLines.push(`- STRICT TABOO WORDS (NEVER USE): ${tabooWords.join(', ')}`);
        }
        const creatorDnaBlock =
          dnaLines.length > 0 ? `\nCREATOR DNA PERSONALIZATION:\n${dnaLines.join('\n')}\n` : '';

        const { userId: storyBrainUserId, profileId: storyBrainProfileId } =
          resolveBrainRequestIdentity(req);
        const combinedTopicHint = [storyConfig.pillarNiche, topicInput, angleInput, storyPurpose]
          .filter(Boolean)
          .join(' — ')
          .slice(0, 320);
        const storyBrainContext = await buildBrainContext({
          userId: storyBrainUserId,
          profileId: storyBrainProfileId,
          taskType: 'ig_stories',
          creatorDna: buildBrainDnaInputFromRequest(req, {
            ...(creatorDnaCtx || {}),
            ...(typeof creatorDnaCtx?.toneOfVoice === 'string' && creatorDnaCtx.toneOfVoice.trim()
              ? {}
              : typeof styleDNA?.voiceTone === 'string' && styleDNA.voiceTone.trim()
                ? { toneOfVoice: styleDNA.voiceTone.trim() }
                : {}),
          }),
          topicHint: combinedTopicHint || undefined,
          goalHint: storyConfig.goal || storyPurpose || angleInput || undefined,
        });
        const storyBrainPromptBlock = compileBrainPromptBlock(storyBrainContext);

        const activeVoiceDna = getRequestVoiceDna();
        const storyFilterRules = buildStoryStudioFilterRulesPrompt(
          storyConfig,
          storyBrainContext.dna.wpm
        );
        const sequenceRuleText =
          requestedSequenceCount === 1
            ? `Generate 1 cohesive, native Instagram Story sequence with EXACTLY ${storyConfig.frameCount} sequential frames`
            : `Generate 3 distinct, native Instagram Story sequences (each with EXACTLY ${storyConfig.frameCount} sequential frames)`;

        const storyLangDirective = buildAiLanguageDirective({
          uiLanguage: toolkitUiLang,
          contentLanguage: storyBrainContext.dna.contentOutputLanguage,
          scope: 'script_and_content',
        });

        const storyPrompt = `${storyLangDirective}

${storyBrainPromptBlock}

You are an Instagram Story Studio director for ${creator.summary}.
${sequenceRuleText} based on the topic, filters, and source context below.

TOPIC / SPARK: ${topicInput || angleInput || '(derived from context below)'}
${angleInput ? `STORY ANGLE: ${angleInput}\n` : ''}${storyPurpose ? `STORY PURPOSE: ${storyPurpose}\n` : ''}${variationSeed ? `FRESH VARIATION SEED: ${variationSeed} — provide a fresh, original angle distinct from generic defaults.\n` : ''}${scriptContext ? `ATTACHED CONTEXT:\n${scriptContext.slice(0, 2200)}\n` : ''}${creatorDnaBlock}${perfBlock}
${storyFilterRules}
${buildInstagramStorySequenceRules(activeVoiceDna)}

PLAIN TEXT REQUIREMENT: Return clean plain text in EVERY field—NEVER use Markdown syntax (#, ###, **, *, backticks).
GROUNDING RULE: Keep every frame grounded strictly in the creator's actual topic, pillar, Creator DNA, or attached script. NEVER invent unverified stats, client transformations, or unowned camera equipment.
Return JSON with \`sequences\` containing ${requestedSequenceCount === 1 ? '1 sequence' : '3 distinct sequences'}. Each sequence MUST include:
- id, sequenceTitle, vibe, postingCadenceNote (1 short practical timing/spacing tip)
- frames: array of EXACTLY ${storyConfig.frameCount} frames (frameNumber 1..${storyConfig.frameCount}), each with:
  - frameNumber (1..${storyConfig.frameCount})
  - role (e.g. "Hook", "Context", "Proof", "Interaction", "Payoff / CTA")
  - visualType ("talking_head" | "broll_text" | "static_photo")
  - visualDirection (concrete, filmable shot/photo instruction strictly bounded by Creator DNA gear)
  - spokenScript (natural spoken words ONLY if visualType === "talking_head"; empty string "" otherwise)
  - onScreenText (max 1–2 punchy, high-contrast scannable lines)
  - stickerSpec (either null OR { type (one of: ${NATIVE_IG_STICKERS.join(', ')}), promptText, options (2–4 short choices ONLY for poll/quiz), placementNote })
  - retentionNote (1 short sentence explaining why this frame prevents tap-outs)
  - estimatedSeconds (integer 5..15)`;

        const stickerSpecSchema = {
          type: Type.OBJECT,
          nullable: true,
          properties: {
            type: { type: Type.STRING },
            promptText: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            placementNote: { type: Type.STRING },
          },
          required: ['type', 'promptText', 'placementNote'],
        };

        const parsedStories = await generateStructuredJson({
          prompt: storyPrompt,
          task: 'ideas',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sequences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    sequenceTitle: { type: Type.STRING },
                    vibe: { type: Type.STRING },
                    postingCadenceNote: { type: Type.STRING },
                    frames: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          frameNumber: { type: Type.INTEGER },
                          role: { type: Type.STRING },
                          visualType: { type: Type.STRING },
                          visualDirection: { type: Type.STRING },
                          spokenScript: { type: Type.STRING, nullable: true },
                          onScreenText: { type: Type.STRING },
                          stickerSpec: stickerSpecSchema,
                          retentionNote: { type: Type.STRING },
                          estimatedSeconds: { type: Type.INTEGER },
                        },
                        required: [
                          'frameNumber',
                          'role',
                          'visualType',
                          'visualDirection',
                          'onScreenText',
                          'retentionNote',
                          'estimatedSeconds',
                        ],
                      },
                    },
                  },
                  required: ['id', 'sequenceTitle', 'vibe', 'postingCadenceNote', 'frames'],
                },
              },
            },
            required: ['sequences'],
          },
        });

        const policyStories = applyBrainPolicyToJson(parsedStories, storyBrainContext, {
          skipKeys: [
            'id',
            'frameNumber',
            'frameType',
            'role',
            'visualType',
            'stickerType',
            'type',
            'goal',
            'visualMix',
            'tone',
            'ctaMode',
            'estimatedSeconds',
            'frameCount',
          ],
          stripMarkdownHeadings: true,
        });

        const rawList = Array.isArray((policyStories.data as { sequences?: unknown[] })?.sequences)
          ? ((policyStories.data as { sequences: unknown[] }).sequences)
          : [];
        const validatedSequences = rawList
          .slice(0, requestedSequenceCount)
          .map((seq, idx) => normalizeAndValidateStorySequence(seq, storyConfig, idx));

        const primarySequence = validatedSequences[0] || null;
        return res.json({
          ...(primarySequence
            ? {
                sequenceTitle: primarySequence.sequenceTitle,
                goal: primarySequence.goal,
                frameCount: primarySequence.frameCount,
                visualMix: primarySequence.visualMix,
                tone: primarySequence.tone,
                ctaMode: primarySequence.ctaMode,
                ...(primarySequence.pillarNiche ? { pillarNiche: primarySequence.pillarNiche } : {}),
                postingCadenceNote: primarySequence.postingCadenceNote,
                frames: primarySequence.frames,
              }
            : {}),
          sequences: validatedSequences,
        });
      }

      // mode === 'hook-battle'
      const topic = String(payload?.topic || '').trim();
      if (!topic) {
        return res.status(400).json({ error: 'Enter a topic or rough idea to battle 5 opening hooks.' });
      }
      const winnersSummary = Array.isArray(payload?.winnersSummary)
        ? payload.winnersSummary.slice(0, 6).join('\n')
        : '';

      const activeCreator = getActiveCreatorLabel();
      const prompt = `${toolkitScriptLangDirective}

You are an elite short-form hook writer for ${activeCreator.summary} (${voiceTone}).
Write 5 sharply competing 0–4 second opening hooks (<= 14 spoken words each!) for this video idea, covering ALL 5 archetypes exactly once:
1. archetypeId="curiosity-gap" ("Curiosity Gap")
2. archetypeId="bold-callout" ("Bold Callout")
3. archetypeId="visual-myth-bust" ("Visual Myth-Bust")
4. archetypeId="story-open" ("Story Open")
5. archetypeId="side-by-side-proof" ("Side-by-Side Proof")

VIDEO TOPIC: "${topic.slice(0, 400)}"
CREATOR'S PAST WINNERS TO BEAT:
${winnersSummary || 'Punchy technical contrast + instant visual proof'}
${perfBlock}
Each hook needs: spokenHook (8–14 words max, zero fluff), onScreenText (2–5 words bold visual hook), visualFirst3Seconds (exact camera/split-screen frame 1 cue).`;

      const forceRefresh = Boolean(req.body?.forceRefresh);
      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';

      const cachedHooks = await runWithPersistentAiCache({
        taskType: 'hook-battle',
        normalizedInput: {
          creatorKey: activeCreator.cacheKeyPart,
          profileId: toolkitBrainCtx?.profileId || 'default',
          viralPatternMode: toolkitBrainCtx?.dna.viralPatternMode || 'respect_and_debate',
          uiLanguage: toolkitUiLang,
          outputLanguage: toolkitBrainCtx?.dna.contentOutputLanguage || 'English',
          topic: topic.slice(0, 400),
          winnersSummary,
        },
        promptVersion: 'v3-brain',
        voiceDnaVersion,
        ttlMs: 24 * 60 * 60 * 1000,
        forceRefresh,
        execute: async () => {
          const parsed = await generateStructuredJson({
            prompt,
            task: 'hook-battle',
            ecoMode: Boolean(ecoMode),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                hooks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      archetypeId: { type: Type.STRING },
                      archetypeLabel: { type: Type.STRING },
                      spokenHook: { type: Type.STRING },
                      onScreenText: { type: Type.STRING },
                      visualFirst3Seconds: { type: Type.STRING },
                    },
                    required: [
                      'id',
                      'archetypeId',
                      'archetypeLabel',
                      'spokenHook',
                      'onScreenText',
                      'visualFirst3Seconds',
                    ],
                  },
                },
              },
              required: ['hooks'],
            },
          });
          return { data: parsed, modelUsed: TIER_2_CREATIVE_MODEL };
        },
      });

      if (cachedHooks.cached) {
        recordAiRouterCacheHit({
          byokApiKey: getActiveAiRouterContext().byokApiKey,
          task: 'hook-battle',
          modelUsed: cachedHooks.modelUsed,
        });
      }

      const policyHookBattle = applyToolkitPolicy(
        cachedHooks.data as Record<string, unknown>
      );
      return res.json({
        ...policyHookBattle,
        cached: cachedHooks.cached,
        aiCalls: cachedHooks.cached ? 0 : 1,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 2c. Story Studio Single-Frame Regeneration (preserves surrounding frames + sticker choreography)
  app.post('/api/ai/ig-stories/regenerate-frame', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const existingFrames = Array.isArray(body.existingFrames) ? body.existingFrames : [];
      const rawIndex = Number(body.frameIndex);
      if (
        !Number.isInteger(rawIndex) ||
        rawIndex < 0 ||
        rawIndex >= existingFrames.length ||
        existingFrames.length === 0
      ) {
        return res.status(400).json({ error: 'Valid frameIndex and existingFrames array are required.' });
      }
      const frameIndex = rawIndex;
      const sequenceConfigRaw =
        body.sequenceConfig && typeof body.sequenceConfig === 'object'
          ? (body.sequenceConfig as Record<string, unknown>)
          : {};
      const storyConfig = resolveStoryStudioConfig({
        ...sequenceConfigRaw,
        frameCount: existingFrames.length === 3 || existingFrames.length === 5 || existingFrames.length === 7
          ? existingFrames.length
          : sequenceConfigRaw.frameCount,
      });

      const frameInstruction =
        typeof body.frameInstruction === 'string'
          ? body.frameInstruction.trim().slice(0, 300)
          : '';
      const topicInput = String(
        sequenceConfigRaw.topic || sequenceConfigRaw.sourceTopic || body.topic || ''
      ).trim().slice(0, 300);
      const creatorDnaCtx =
        body.creatorDnaContext && typeof body.creatorDnaContext === 'object'
          ? (body.creatorDnaContext as Record<string, unknown>)
          : null;
      const styleDNA =
        body.styleDNA && typeof body.styleDNA === 'object'
          ? (body.styleDNA as Record<string, unknown>)
          : null;
      const ecoMode = Boolean(body.ecoMode);

      const { userId, profileId } = resolveBrainRequestIdentity(req);
      const combinedTopicHint = [storyConfig.pillarNiche, topicInput, frameInstruction]
        .filter(Boolean)
        .join(' — ')
        .slice(0, 320);
      const storyBrainContext = await buildBrainContext({
        userId,
        profileId,
        taskType: 'ig_stories',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(creatorDnaCtx || {}),
          ...(typeof creatorDnaCtx?.toneOfVoice === 'string' && creatorDnaCtx.toneOfVoice.trim()
            ? {}
            : typeof styleDNA?.voiceTone === 'string' && styleDNA.voiceTone.trim()
              ? { toneOfVoice: styleDNA.voiceTone.trim() }
              : {}),
        }),
        topicHint: combinedTopicHint || undefined,
        goalHint: storyConfig.goal,
      });
      const storyBrainPromptBlock = compileBrainPromptBlock(storyBrainContext);
      const storyFilterRules = buildStoryStudioFilterRulesPrompt(
        storyConfig,
        storyBrainContext.dna.wpm
      );

      const summarizeFrame = (f: unknown, idx: number): string => {
        if (!f || typeof f !== 'object') return '(none)';
        const rec = f as Record<string, unknown>;
        const role = String(rec.role || rec.frameRole || rec.frameType || `Frame ${idx + 1}`);
        const vType = String(rec.visualType || 'mixed');
        const visual = String(rec.visualDirection || rec.visualCue || rec.visualOrClip || '').slice(0, 180);
        const text = String(rec.onScreenText || rec.onScreenOrSpoken || '').slice(0, 180);
        const spoken = String(rec.spokenScript || '').slice(0, 180);
        const stickerObj =
          rec.stickerSpec && typeof rec.stickerSpec === 'object'
            ? (rec.stickerSpec as Record<string, unknown>)
            : null;
        const stickerStr = stickerObj
          ? `${String(stickerObj.type || '')}: ${String(stickerObj.promptText || '')}`
          : String(rec.interactiveSticker || rec.optionalSticker || 'none');
        return `Frame ${idx + 1} (${role} · ${vType}) | Visual: ${visual} | On-Screen: ${text}${spoken ? ` | Spoken: ${spoken}` : ''} | Sticker: ${stickerStr}`;
      };

      const prevFrameSummary =
        frameIndex > 0 ? summarizeFrame(existingFrames[frameIndex - 1], frameIndex - 1) : '(none — this is Frame 1 / Hook)';
      const currentFrameSummary = summarizeFrame(existingFrames[frameIndex], frameIndex);
      const nextFrameSummary =
        frameIndex < existingFrames.length - 1
          ? summarizeFrame(existingFrames[frameIndex + 1], frameIndex + 1)
          : '(none — this is the final Payoff / CTA frame)';

      const stickersOnOtherFrames: string[] = [];
      existingFrames.forEach((f, idx) => {
        if (idx === frameIndex || !f || typeof f !== 'object') return;
        const rec = f as Record<string, unknown>;
        if (rec.stickerSpec && typeof rec.stickerSpec === 'object') {
          const st = rec.stickerSpec as Record<string, unknown>;
          if (st.type) {
            stickersOnOtherFrames.push(
              `Frame ${idx + 1}: ${String(st.type)} ("${String(st.promptText || '').slice(0, 80)}")`
            );
          }
        } else if (typeof rec.interactiveSticker === 'string' && rec.interactiveSticker.trim()) {
          stickersOnOtherFrames.push(`Frame ${idx + 1}: ${rec.interactiveSticker.trim().slice(0, 80)}`);
        }
      });

      const regenUiLang = getRequestUiLanguage(req);
      const regenLangDirective = buildAiLanguageDirective({
        uiLanguage: regenUiLang,
        contentLanguage: storyBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const activeVoiceDna = getRequestVoiceDna();
      const creator = getActiveCreatorLabel();
      const regenPrompt = `${storyBrainPromptBlock}
${regenLangDirective}

You are an Instagram Story Studio director for ${creator.summary}.
Regenerate ONLY Frame ${frameIndex + 1} of ${existingFrames.length} while keeping tight narrative continuity with the surrounding frames.

SEQUENCE TOPIC: ${topicInput || '(derived from surrounding frames)'}
${storyFilterRules}
${buildInstagramStorySequenceRules(activeVoiceDna)}

SURROUNDING CONTINUITY:
- PREVIOUS FRAME: ${prevFrameSummary}
- CURRENT FRAME BEING REPLACED: ${currentFrameSummary}
- NEXT FRAME: ${nextFrameSummary}
- STICKERS ALREADY USED ON OTHER FRAMES (${stickersOnOtherFrames.length} total): ${
        stickersOnOtherFrames.length > 0 ? stickersOnOtherFrames.join('; ') : 'None yet'
      }
${frameInstruction ? `\nCREATOR TWEAK INSTRUCTION FOR THIS FRAME (HIGHEST PRIORITY): "${frameInstruction}"\n` : '\nGive a fresh, sharper alternative for this single frame without breaking continuity.\n'}
STICKER CONTINUITY RULE: Keep total stickers across the whole sequence restrained (1–3 max). Do NOT duplicate a sticker type/prompt already used on another frame unless the creator explicitly asked for one. Allowed stickerSpec.type values ONLY: ${NATIVE_IG_STICKERS.join(', ')}.
PLAIN TEXT REQUIREMENT: Return clean plain text in EVERY field—NEVER use Markdown syntax (#, ###, **, *, backticks).
Return JSON with \`frame\` containing: frameNumber (${frameIndex + 1}), role, visualType ("talking_head" | "broll_text" | "static_photo"), visualDirection, spokenScript (only if visualType === "talking_head", else ""), onScreenText, stickerSpec (null OR { type, promptText, options (2-4 for poll/quiz), placementNote }), retentionNote, estimatedSeconds (5..15).`;

      const parsedRegen = await generateStructuredJson({
        prompt: regenPrompt,
        task: 'ideas',
        ecoMode,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            frame: {
              type: Type.OBJECT,
              properties: {
                frameNumber: { type: Type.INTEGER },
                role: { type: Type.STRING },
                visualType: { type: Type.STRING },
                visualDirection: { type: Type.STRING },
                spokenScript: { type: Type.STRING, nullable: true },
                onScreenText: { type: Type.STRING },
                stickerSpec: {
                  type: Type.OBJECT,
                  nullable: true,
                  properties: {
                    type: { type: Type.STRING },
                    promptText: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    placementNote: { type: Type.STRING },
                  },
                  required: ['type', 'promptText', 'placementNote'],
                },
                retentionNote: { type: Type.STRING },
                estimatedSeconds: { type: Type.INTEGER },
              },
              required: [
                'frameNumber',
                'role',
                'visualType',
                'visualDirection',
                'onScreenText',
                'retentionNote',
                'estimatedSeconds',
              ],
            },
          },
          required: ['frame'],
        },
      });

      const policyFrame = applyBrainPolicyToJson(parsedRegen, storyBrainContext, {
        skipKeys: [
          'frameNumber',
          'frameType',
          'role',
          'visualType',
          'stickerType',
          'type',
          'estimatedSeconds',
        ],
        stripMarkdownHeadings: true,
      });

      // Allow explicit single-frame visualType override when user asked in frameInstruction (e.g., "make it B-roll instead of talking head")
      const effectiveConfig = { ...storyConfig };
      if (/\bb-?roll\b/i.test(frameInstruction)) {
        effectiveConfig.visualMix = 'broll_text';
      } else if (/\bstatic\s*photo|still\s*photo\b/i.test(frameInstruction)) {
        effectiveConfig.visualMix = 'static_photo';
      } else if (/\btalking\s*head\b/i.test(frameInstruction) && storyConfig.visualMix !== 'static_photo') {
        effectiveConfig.visualMix = 'talking_head';
      }

      const rawFrameObj = (policyFrame.data as { frame?: unknown })?.frame ?? policyFrame.data;
      const currentRec =
        existingFrames[frameIndex] && typeof existingFrames[frameIndex] === 'object'
          ? (existingFrames[frameIndex] as Record<string, unknown>)
          : {};
      const fallbackRole =
        typeof currentRec.role === 'string'
          ? currentRec.role
          : typeof currentRec.frameRole === 'string'
            ? currentRec.frameRole
            : undefined;

      const validatedFrame: UpgradedStoryFrame = normalizeAndValidateSingleFrame(
        rawFrameObj,
        frameIndex,
        effectiveConfig,
        fallbackRole
      );

      return res.json({ frame: validatedFrame });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  const SCRIPT_BLUEPRINT_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      dayNumber: { type: Type.INTEGER },
      seriesTotal: { type: Type.INTEGER },
      title: { type: Type.STRING },
      subtitle: { type: Type.STRING },
      category: { type: Type.STRING },
      targetLength: {
        type: Type.STRING,
        description: 'Target runtime label matching the requested duration, e.g. "~50 seconds".',
      },
      targetDurationSeconds: {
        type: Type.INTEGER,
        description: 'Numeric target duration in seconds matching the selected pitch.',
      },
      goal: { type: Type.STRING },
      productionFormat: { type: Type.STRING },
      audioDirection: { type: Type.STRING },
      studioSetup: {
        type: Type.OBJECT,
        description: 'Concrete solo-shootable framing, lighting, and B-roll setup.',
        properties: {
          framingAndLighting: { type: Type.STRING },
          bRollNeeded: { type: Type.STRING },
        },
        required: ['framingAndLighting', 'bRollNeeded'],
      },
      timeline: {
        type: Type.ARRAY,
        description:
          '5 to 7 sequential production beats whose durations sum to the target runtime. Beat 1 Visual Hook must be 3-5s (~8-12 spoken words).',
        items: {
          type: Type.OBJECT,
          properties: {
            timeSegment: { type: Type.STRING },
            section: { type: Type.STRING },
            visualCue: { type: Type.STRING },
            onScreenText: { type: Type.STRING },
            spokenScript: { type: Type.STRING },
            cameraAndFraming: { type: Type.STRING },
            actionAndLighting: { type: Type.STRING },
            audioOrCutCue: { type: Type.STRING },
            voiceover: { type: Type.STRING },
            notesOrDeliverable: { type: Type.STRING },
          },
          required: ['timeSegment', 'section', 'visualCue', 'onScreenText', 'spokenScript'],
        },
      },
      textHooks: {
        type: Type.ARRAY,
        description:
          'Exactly 6 distinct On-Screen Text Hook Alternatives for the first 0-5s covering controversial, simple, curious, negative, positive, and story.',
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            style: {
              type: Type.STRING,
              enum: ['controversial', 'simple', 'curious', 'negative', 'positive', 'story'],
            },
            label: { type: Type.STRING },
            text: { type: Type.STRING },
          },
          required: ['id', 'style', 'label', 'text'],
        },
      },
      caption: {
        type: Type.STRING,
        description:
          'Complete paste-ready Instagram Reels caption (>= 250 characters): hook line + bulleted takeaways + CTA + 4-6 relevant hashtags.',
      },
    },
    required: [
      'dayNumber',
      'seriesTotal',
      'title',
      'subtitle',
      'category',
      'targetLength',
      'goal',
      'studioSetup',
      'timeline',
      'textHooks',
      'caption',
    ],
  };

  // 3. Generate a full shoot-ready Production Blueprint script scaled to targetDurationSeconds
  app.post('/api/scripts/generate', async (req, res) => {
    try {
      const {
        topic,
        subtitle,
        contrarianAngle,
        visualHookConcept,
        secretSauceTwist,
        whyOriginal,
        nextDayBridge,
        pitchTargetLength,
        personalNotes,
        category,
        dayNumber,
        seriesTotal,
        seriesModeEnabled,
        targetDurationSeconds,
        styleDNA,
        referenceSummary,
        performanceContext,
        ecoMode,
        speakingPaceWpm,
        contentOutputLanguage,
        tabooWords,
        gearSummary,
        editingSoftware,
        defaultCta,
      } = req.body ?? {};

      if (!topic || typeof topic !== 'string' || !topic.trim()) {
        return res.status(400).json({ error: 'A video topic or pitch is required to generate a script.' });
      }

      const useSeriesMode = seriesModeEnabled === true;
      const targetSec = resolvePitchTargetDurationSeconds({
        pitchTargetLength,
        selectedDurationSeconds:
          typeof targetDurationSeconds === 'number'
            ? targetDurationSeconds
            : Number(targetDurationSeconds) || null,
        styleTargetSeconds:
          typeof styleDNA?.targetDurationSeconds === 'number'
            ? styleDNA.targetDurationSeconds
            : null,
        fallbackSeconds: 50,
      });
      const explicitWpm =
        typeof speakingPaceWpm === 'number' && Number.isFinite(speakingPaceWpm) && speakingPaceWpm >= 100 && speakingPaceWpm <= 220
          ? Math.round(speakingPaceWpm)
          : null;
      const scriptGenIdentity = resolveBrainRequestIdentity(req);
      const scriptGenTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const scriptGenBrainCtx = await buildBrainContext({
        userId: scriptGenIdentity.userId,
        profileId: scriptGenIdentity.profileId,
        taskType: 'script_studio',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(typeof gearSummary === 'string' && gearSummary.trim() ? { gearFormat: gearSummary.trim() } : {}),
          ...(typeof editingSoftware === 'string' && editingSoftware.trim() ? { nle: editingSoftware.trim() } : {}),
          ...(explicitWpm ? { wpm: explicitWpm } : {}),
        }),
        formatHint: typeof styleDNA?.name === 'string' ? styleDNA.name : undefined,
        goalHint: topic.trim().slice(0, 120),
        ...(scriptGenTaxonomy ? { taxonomySelection: scriptGenTaxonomy } : {}),
      });
      const scriptGenBrainBlock = compileBrainPromptBlock(scriptGenBrainCtx);
      const voiceDnaWpm = explicitWpm ?? scriptGenBrainCtx.dna.wpm ?? getEffectiveVoiceDnaWpm();
      const [targetWordsMin, targetWordsMax] = getWordBudgetForSeconds(targetSec, voiceDnaWpm);
      const dayNum = Number(dayNumber) || 1;
      const totalDays = Number(seriesTotal) || 30;
      const scaledBeats = buildScaledBeatTimings(targetSec);
      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `CREATOR PERFORMANCE MEMORY & AI-LEARNED RULES (apply these hook/pacing/proof learnings strictly INSIDE the multi-beat structure below — do NOT collapse or truncate the blueprint):\n${compactPromptWhitespace(performanceContext).slice(0, 1150)}\n`
          : '';

      const beatGuide = scaledBeats
        .map((b) => `- ${b.timeSegment} | ${b.section}: ${b.purpose}`)
        .join('\n');

      const seriesPromptBlock = useSeriesMode
        ? `- Series Mode: ON (Day ${dayNum} of ${totalDays}). Include "Day ${dayNum} of ${totalDays}" naturally in Beat 1 and tease Day ${dayNum + 1} in the CTA and caption.`
        : `- Series Mode: OFF (Standalone Video). CRITICAL: DO NOT write "Day ${dayNum} of ${totalDays}", "Day X/30", or "Tomorrow (Day X)" anywhere in the spoken script, on-screen text, title, or caption! Write a pure standalone hook and a strong standalone save/follow CTA instead.`;

      const captionOpenerRule = useSeriesMode
        ? `- Start with a punchy 1-line opener + emoji (e.g. "Day ${dayNum}/${totalDays} · ...") followed by a blank line.`
        : `- Start with a punchy 1-line standalone hook opener + emoji (NO "Day X/Y" label) followed by a blank line.`;

      const captionCloserRule = useSeriesMode
        ? `- End with a short save/comment CTA + Day ${dayNum + 1} teaser + 4–6 clean relevant hashtags on the bottom line.`
        : `- End with a short save/comment/follow CTA (NO "Tomorrow Day X" teaser) + 4–6 clean relevant hashtags on the bottom line.`;

      const combinedUserBrief = [
        topic,
        subtitle,
        contrarianAngle,
        visualHookConcept,
        secretSauceTwist,
        whyOriginal,
        nextDayBridge,
        personalNotes,
      ]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join('\n');

      const activeCreator = getActiveCreatorLabel();
      const scriptReqUiLang = getRequestUiLanguage(req);
      const scriptLangDirective = buildAiLanguageDirective({
        uiLanguage: scriptReqUiLang,
        contentLanguage:
          typeof contentOutputLanguage === 'string' && contentOutputLanguage.trim()
            ? contentOutputLanguage.trim()
            : scriptGenBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const ctaDirectiveLine =
        typeof defaultCta === 'string' && defaultCta.trim()
          ? `\n- Preferred Closing CTA: "${defaultCta.trim().slice(0, 180)}"`
          : '';

      const prompt = `You are an elite short-form video scriptwriter writing a complete 5–7 beat (target: 6 beats) Instagram Reel Production Blueprint for ${activeCreator.summary}.
${scriptLangDirective}

${scriptGenBrainBlock}

STYLE DNA TO MATCH FAITHFULLY (${styleDNA?.name || `${activeCreator.niche} Blueprint`}):
- Voice & Tone: ${styleDNA?.voiceTone || scriptGenBrainCtx.dna.toneOfVoice || 'Direct, contrarian, practical, zero-fluff creator authority'}
- Hook Pattern: ${styleDNA?.hookPattern ? `${styleDNA.hookPattern}${useSeriesMode ? '' : ' (standalone — no Day X of Y numbering)'}` : useSeriesMode ? 'Pain-point conditional + unexpected root cause + Day X of 30' : 'Pain-point conditional + unexpected root cause (standalone — no Day X of Y numbering)'}
- Visual Signature: ${styleDNA?.visualSignature || scriptGenBrainCtx.dna.visualVibe || 'Clear talking-head anchor + high-contrast visual hook + niche-native proof overlays'}
- Default Framing: ${styleDNA?.defaultFraming || 'Clean chest-up framing paired with clear niche-native visuals, diagrams, or demonstrations.'}
- Cut Rhythm & Pacing Formula: ${styleDNA?.pacingFormula || `Tight ~${targetSec}s cadence with visual pattern interrupts every 4–7s.`}
- Caption Style: ${styleDNA?.captionFormula || 'Punchy opener + concise breakdown + clean CTA.'}${Array.isArray(styleDNA?.signaturePhrases) && styleDNA.signaturePhrases.length > 0 ? `\n- Signature Spoken Anchors: ${styleDNA.signaturePhrases.slice(0, 4).join(' | ')}` : ''}
- Target Spoken Pacing: ~${targetSec} seconds at ${voiceDnaWpm ? `the creator's measured pace (~${voiceDnaWpm} WPM / ${(voiceDnaWpm / 60).toFixed(2)} words/sec)` : 'realistic ~150 WPM spoken delivery (~2.5 words/sec; hard maximum 180 WPM / 3.0 words/sec)'}, targeting ${targetWordsMin}–${targetWordsMax} total spoken words across ALL beats combined!
- Beat 1 (Visual Hook) Pacing Lock: STRICTLY 3–5 seconds (~8–12 spoken words max) so the opening hook hits immediately and NEVER drags!
${seriesPromptBlock}${ctaDirectiveLine}

SEQUENTIAL 6-BEAT TIMELINE STRUCTURE (SCALED TO ${targetSec} SECONDS):
${beatGuide}

${referenceSummary ? `STYLE EXEMPLARS FROM USER'S VAULT:\n${referenceSummary}\n` : ''}${perfBlock}

SELECTED PITCH BRIEF — MAP EVERY SINGLE SECTION INTO THE 5–7 SEQUENTIAL BEATS:
- Target Length: ~${targetSec} seconds (set targetDurationSeconds=${targetSec} and targetLength="~${targetSec} seconds")
- Title: ${topic.trim()}
- Subtitle: ${subtitle || '(create a punchy 3–6 word parenthetical subtitle)'}
- Category: ${category || 'Custom Production'}
- Opening Hook Angle (MUST drive Beat 1 Opening Hook + Beat 2 Retention Bridge): ${contrarianAngle || 'Derive a sharp, natural opening angle matching the creator’s Tone of Voice'}
- Visual Proof Concept (MUST drive Beat 1 Opening Hook + visual proof cues): ${visualHookConcept || 'Design a clear Before/After or real-world visual proof shot suited to the creator’s setup'}
- Why It's Original to You (MUST anchor Step 1 & Step 2 creator proof beats): ${whyOriginal || 'Ground the teaching beats in the creator’s personal workflow and specific proof'}
- Core Insight / Twist (MUST anchor Step 3 high-leverage payoff beat): ${secretSauceTwist || 'Include a specific high-leverage Step 3 takeaway or insight'}
- Next-Episode Bridge (MUST drive the final Closing CTA / Bridge beat): ${nextDayBridge || (useSeriesMode ? `Tease Day ${dayNum + 1} naturally` : 'End with a clear save/follow CTA tied to the transformation')}
- Creator's Personal Notes & Interview Answers: ${personalNotes || 'None provided'}

${buildFactualPreservationPromptRules(combinedUserBrief)}

STRICT COMPLETENESS & OUTPUT REQUIREMENTS (NON-NEGOTIABLE):
1. timeline MUST contain 5 to 7 sequential beats (prefer 6 beats matching the structure above; NEVER output 1–3 beats!) whose durations sum to ~${targetSec} seconds. Map EVERY section of the selected pitch above (Opening Hook Angle, Visual Proof Concept, Why It's Original to You, Core Insight / Twist, and Next-Episode Bridge) into dedicated sequential beats.
2. Beat 1 (Opening Hook) MUST be strictly 3–5 seconds (~8–12 spoken words) so it hits fast and never drags. Total spoken words across ALL beats combined MUST land cleanly inside ${targetWordsMin}–${targetWordsMax} words (~2.5 words/sec; e.g. ~115–135 words for a ~50s Reel). NO stage directions inside spokenScript, NO quotation marks wrapping spokenScript.
3. targetLength MUST be "~${targetSec} seconds" and targetDurationSeconds MUST be ${targetSec}. Set dayNumber=${dayNum} and seriesTotal=${totalDays}.
4. On-Screen Text MUST be crisp ALL-CAPS 2–6 words matching the topic (short, scannable, mobile-readable).
5. Visual Cue / B-Roll MUST be immediately shootable with the creator's real saved gear/setup (no invented cinema rigs or lenses unless the creator actually owns them).
6. textHooks MUST contain ALL 6 distinct opening on-screen text hook alternatives (for the first 0–5 seconds of the video):
   - style "controversial" (label "Controversial")
   - style "simple" (label "Simple")
   - style "curious" (label "Curious")
   - style "negative" (label "Negative")
   - style "positive" (label "Positive")
   - style "story" (label "Story / Real")
   Keep every text hook ultra-punchy (2–8 words max, immediately readable on a vertical phone screen).
7. caption MUST be a complete, paste-ready Instagram Reels caption of AT LEAST ${RECOMMENDED_SCRIPT_CAPTION_MIN_CHARS} characters, organized vertically top-to-bottom:
   ${captionOpenerRule}
   - Add a 1-line downward lead-in with 👇 (e.g. "Here's the exact breakdown 👇") followed by a blank line.
   - List 3–5 concise vertical takeaway bullets top-to-bottom, each on its own line starting with a topic-appropriate emoji (e.g. "💡 ...", "✅ ...", "⚡ ...", "🎯 ..." — NEVER use film-clapper 🎬/🎥 emojis unless the creator's niche is filmmaking).
   - Leave a blank line, then add a punchy 📌/💬 save-or-comment CTA, then a blank line and 4–6 clean relevant hashtags on the bottom line.
   ${captionCloserRule}`;

      const runFullScriptAttempt = async (attemptPrompt: string, maxTokens: number) => {
        const routed = await executeRoutedGenerateContent({
          task: 'script-generate',
          params: {
            contents: compactPromptWhitespace(attemptPrompt),
            config: {
              responseMimeType: 'application/json',
              responseSchema: SCRIPT_BLUEPRINT_RESPONSE_SCHEMA,
              maxOutputTokens: Math.max(MIN_FULL_SCRIPT_OUTPUT_TOKENS, maxTokens),
            },
          },
        });

        const rawResponse = routed.response as {
          text?: string | (() => string);
          candidates?: Array<{
            finishReason?: string;
            finish_reason?: string;
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const rawText =
          typeof rawResponse?.text === 'string'
            ? rawResponse.text
            : typeof rawResponse?.text === 'function'
              ? String(rawResponse.text() || '')
              : rawResponse?.candidates?.[0]?.content?.parts
                  ?.map((p) => (typeof p?.text === 'string' ? p.text : ''))
                  .join('') || '';
        const finishReason = String(
          rawResponse?.candidates?.[0]?.finishReason ??
            rawResponse?.candidates?.[0]?.finish_reason ??
            ''
        ).toUpperCase();

        const validation = parseAndValidateGeneratedScriptText<Record<string, unknown>>(rawText, {
          targetDurationSeconds: targetSec,
          finishReason,
        });

        return {
          validation,
          finishReason,
          modelUsed: routed.modelUsed,
        };
      };

      // Attempt 1 with >= 8192 maxOutputTokens
      let attemptResult = await runFullScriptAttempt(prompt, ecoMode ? 8192 : 8192);

      // Strict completeness gate + 1 automatic clean retry on MAX_TOKENS, invalid JSON, or incomplete beats/hooks/caption
      if (!attemptResult.validation.ok) {
        const firstFailure = attemptResult.validation;
        console.warn(
          `[scripts/generate] Attempt 1 failed completeness gate (${firstFailure.code}, finishReason=${attemptResult.finishReason || 'none'}): ${firstFailure.reasons.join(' | ')} — running 1 strict retry.`
        );
        const retryPrompt = buildStrictScriptRetryPrompt(prompt, firstFailure, targetSec);
        attemptResult = await runFullScriptAttempt(retryPrompt, 10240);
      }

      if (!attemptResult.validation.ok) {
        const finalFailure = attemptResult.validation;
        console.error(
          `[scripts/generate] Retry failed completeness gate (${finalFailure.code}, finishReason=${attemptResult.finishReason || 'none'}): ${finalFailure.reasons.join(' | ')}`
        );
        return res.status(502).json({
          error: finalFailure.summary,
          code: finalFailure.code,
          failureReason: finalFailure.reasons.join(' '),
          retryable: true,
        });
      }

      const validatedData = { ...attemptResult.validation.data };
      if (!Array.isArray(validatedData.timeline) && Array.isArray(validatedData.beats)) {
        validatedData.timeline = validatedData.beats;
      }
      const rawHooksSource = Array.isArray(validatedData.textHooks)
        ? validatedData.textHooks
        : Array.isArray(validatedData.hooks)
          ? validatedData.hooks
          : [];
      validatedData.textHooks = normalizeSixTextHooks(rawHooksSource);

      const factChecked = enforceBriefFactsAndAntiFabrication(validatedData, combinedUserBrief);
      if (Array.isArray(factChecked.timeline)) {
        const calibrated = calibrateScriptTimelineTimestamps(factChecked.timeline, voiceDnaWpm);
        factChecked.timeline = calibrated.timeline;
      }
      // Always preserve the selected pitch's target duration (never overwrite to 15s)
      factChecked.targetDurationSeconds = targetSec;
      factChecked.targetLength = `~${targetSec} seconds`;
      factChecked.dayNumber = Number(factChecked.dayNumber) || dayNum;
      factChecked.seriesTotal = Number(factChecked.seriesTotal) || totalDays;

      const policyFactChecked = applyBrainPolicyToJson(factChecked, scriptGenBrainCtx, {
        skipKeys: [
          'id',
          'timeSegment',
          'style',
          'label',
          'productionFormat',
          'targetDurationSeconds',
          'dayNumber',
          'seriesTotal',
        ],
        stripMarkdownHeadings: true,
      }).data;

      return res.json(trackRoutedModelUsed(policyFactChecked, attemptResult.modelUsed));
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ error: message, code, retryable: true });
    }
  });

  // 3-brief-a. Generate DNA-aware Interactive Creative Brief questions (+ optional referenceBlueprint)
  app.post('/api/scripts/brief-questions', async (req: AuthRequest, res) => {
    try {
      const verifiedUserId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};

      const profileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      if (!profileId) {
        return res.status(400).json({ ok: false, error: 'profileId is required.' });
      }

      const rawMode = typeof body.mode === 'string' ? body.mode.trim() : '';
      if (rawMode !== 'adapt_reference' && rawMode !== 'from_scratch') {
        return res.status(400).json({
          ok: false,
          error: 'mode must be "adapt_reference" or "from_scratch".',
        });
      }

      const referenceReel =
        body.referenceReel &&
        typeof body.referenceReel === 'object' &&
        !Array.isArray(body.referenceReel)
          ? (body.referenceReel as BriefReferenceReelInput)
          : null;
      const initialIdea =
        typeof body.initialIdea === 'string' ? body.initialIdea.trim().slice(0, 400) : undefined;
      const avoidRecentAngles = Array.isArray(body.avoidRecentAngles)
        ? body.avoidRecentAngles
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 140))
            .slice(0, 40)
        : undefined;
      const existingBlueprint =
        body.existingBlueprint &&
        typeof body.existingBlueprint === 'object' &&
        !Array.isArray(body.existingBlueprint)
          ? (body.existingBlueprint as BriefReferenceBlueprint)
          : null;
      const structureContract =
        body.structureContract &&
        typeof body.structureContract === 'object' &&
        !Array.isArray(body.structureContract)
          ? (body.structureContract as StructureContract)
          : null;
      const refreshSparksOnly = body.refreshSparksOnly === true;
      const brainIdentity = resolveBrainRequestIdentity(req);
      const resolvedProfileId =
        profileId && profileId !== 'default'
          ? profileId
          : brainIdentity.profileId || profileId;
      const creatorDna = buildBrainDnaInputFromRequest(req);

      const result = await generateBriefQuestions({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        mode: rawMode as ScriptBriefMode,
        referenceReel,
        initialIdea,
        avoidRecentAngles,
        existingBlueprint,
        structureContract,
        refreshSparksOnly,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });

      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-brief-sparks. Fast, idea-locked Tab 2 sparks (Opening Hooks + Active Story Angle suggestions)
  // Strictly routed on Vertex AI gemini-3.8-flash (low thinking) with 12s timeout & deterministic fallback.
  app.post('/api/scripts/brief-sparks', async (req: AuthRequest, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};

      const idea = typeof body.idea === 'string' ? body.idea.trim().slice(0, 320) : '';
      if (!idea) {
        return res.status(400).json({
          ok: false,
          error: 'idea is required to generate idea-locked Tab 2 sparks.',
        });
      }

      const brainIdentity = resolveBrainRequestIdentity(req);
      const bodyProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const resolvedProfileId =
        bodyProfileId && bodyProfileId !== 'default'
          ? bodyProfileId
          : brainIdentity.profileId || bodyProfileId || 'default';
      const verifiedUserId =
        String(
          req.verifiedActor?.uid ||
            req.verifiedActor?.id ||
            req.user?.uid ||
            brainIdentity.userId ||
            'local-user'
        ).trim() || 'local-user';

      const targetLength = normalizeBriefDurationSec(body.targetLength) ?? 35;
      const deliveryFormat =
        typeof body.deliveryFormat === 'string'
          ? body.deliveryFormat.trim().slice(0, 120)
          : undefined;
      const videoGoal =
        typeof body.videoGoal === 'string' ? body.videoGoal.trim().slice(0, 120) : undefined;
      const angleKey: StoryAngleKey = normalizeStoryAngleKey(body.angleKey) || 'visual_proof';
      const excludeSuggestions = Array.isArray(body.excludeSuggestions)
        ? body.excludeSuggestions
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 180))
            .slice(0, 24)
        : undefined;
      const creatorDna = buildBrainDnaInputFromRequest(req);

      const result = await generateIdeaLockedBriefSparks({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        idea,
        targetLength,
        deliveryFormat,
        videoGoal,
        angleKey,
        excludeSuggestions,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });

      console.info(
        `[scripts/brief-sparks] latencyMs=${result.latencyMs ?? 0} angleKey=${result.angleKey} usedFallback=${Boolean(result.usedFallback)} hooks=${result.hooks.length} angles=${result.angleSuggestions.length}`
      );

      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-brief-copilot. Zero-credit interactive "Ask AI" Brief Co-Pilot (gemini-3.1-flash-lite)
  app.post('/api/scripts/brief-copilot', requireVerifiedUserOrGuest, (req: AuthRequest, res) => {
    if (!enforceExpressAiRateLimit(req, res, 'brief_copilot')) return;
    void handleBriefCopilotRequest(req, res);
  });

  // 3-preflight-audit. Zero-credit blind third-person 7-axis Pre-Flight Rubric & Hard Veto Audit
  app.post('/api/scripts/preflight-audit', requireVerifiedUserOrGuest, (req: AuthRequest, res) => {
    if (!enforceExpressAiRateLimit(req, res, 'preflight_audit')) return;
    void handlePreFlightAuditRequest(req, res);
  });

  // 3-brief-hook-rank. Real-time context-aware Hook Bank ranking for Q4 ("Opening Hook Angle")
  app.post('/api/scripts/rank-hook-bank', async (req: AuthRequest, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};

      const rawHooks = Array.isArray(body.hooks)
        ? (body.hooks as CompactHookBankCandidate[])
        : [];
      if (rawHooks.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'hooks array is required to rank Hook Bank matches.',
        });
      }

      const brainIdentity = resolveBrainRequestIdentity(req);
      const bodyProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const resolvedProfileId =
        bodyProfileId && bodyProfileId !== 'default'
          ? bodyProfileId
          : brainIdentity.profileId || bodyProfileId || 'default';
      const verifiedUserId =
        String(
          req.verifiedActor?.uid ||
            req.verifiedActor?.id ||
            req.user?.uid ||
            brainIdentity.userId ||
            'local-user'
        ).trim() || 'local-user';

      const creatorDna = buildBrainDnaInputFromRequest(req);
      const rawMode = typeof body.mode === 'string' ? body.mode.trim() : '';
      const mode: ScriptBriefMode | undefined =
        rawMode === 'adapt_reference' || rawMode === 'from_scratch' ? rawMode : undefined;

      const referenceSummary =
        body.referenceSummary &&
        typeof body.referenceSummary === 'object' &&
        !Array.isArray(body.referenceSummary)
          ? (body.referenceSummary as HookBankReferenceSummary)
          : null;

      const result = await rankHookBankForBrief({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        mode,
        subject: typeof body.subject === 'string' ? body.subject : undefined,
        videoGoal: typeof body.videoGoal === 'string' ? body.videoGoal : undefined,
        personalProof: typeof body.personalProof === 'string' ? body.personalProof : undefined,
        currentHookDraft:
          typeof body.currentHookDraft === 'string' ? body.currentHookDraft : undefined,
        shootStyle: typeof body.shootStyle === 'string' ? body.shootStyle : undefined,
        referenceSummary,
        creatorDna,
        hooks: rawHooks,
        maxResults: typeof body.maxResults === 'number' ? body.maxResults : undefined,
        uiLanguage: getRequestUiLanguage(req),
      });

      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-brief-concepts. Generate 3 distinct script ideas/concepts from Full Brief before writing full script
  app.post('/api/scripts/generate-concepts-from-brief', async (req: AuthRequest, res) => {
    req.setTimeout(90_000);
    res.setTimeout(90_000);
    try {
      const verifiedUserId = String(
        req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
      ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Unauthorized: Sign in required.' });
      }

      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};

      const profileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      if (!profileId) {
        return res.status(400).json({ ok: false, error: 'profileId is required.' });
      }

      const rawMode = typeof body.mode === 'string' ? body.mode.trim() : '';
      if (rawMode !== 'adapt_reference' && rawMode !== 'from_scratch') {
        return res.status(400).json({
          ok: false,
          error: 'mode must be "adapt_reference" or "from_scratch".',
        });
      }

      const answers =
        body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers)
          ? (body.answers as Record<string, string | string[]>)
          : null;
      const rawSubject = answers?.subject;
      const subjectStr = Array.isArray(rawSubject)
        ? rawSubject.map((s) => String(s || '').trim()).filter(Boolean).join(', ')
        : typeof rawSubject === 'string'
          ? rawSubject.trim()
          : '';
      if (!answers || !subjectStr) {
        return res.status(400).json({
          ok: false,
          error: 'answers.subject is required to generate script ideas.',
        });
      }

      const targetDurationSec = normalizeBriefDurationSec(body.targetDurationSec) ?? 35;
      const referenceReel =
        body.referenceReel &&
        typeof body.referenceReel === 'object' &&
        !Array.isArray(body.referenceReel)
          ? (body.referenceReel as BriefReferenceReelInput)
          : null;
      const referenceBlueprint =
        body.referenceBlueprint &&
        typeof body.referenceBlueprint === 'object' &&
        !Array.isArray(body.referenceBlueprint)
          ? (body.referenceBlueprint as BriefReferenceBlueprint)
          : null;
      const shootStyle =
        typeof body.shootStyle === 'string' ? body.shootStyle.trim().slice(0, 120) : undefined;
      const extraDirection =
        typeof body.extraDirection === 'string'
          ? body.extraDirection.trim().slice(0, 600)
          : undefined;
      const rawHookMode = typeof body.hookSelectionMode === 'string' ? body.hookSelectionMode.trim() : '';
      const hookSelectionMode: HookSelectionMode | undefined =
        rawHookMode === 'hook_bank' ||
        rawHookMode === 'custom' ||
        rawHookMode === 'reference_default'
          ? rawHookMode
          : undefined;
      const selectedHookBankItem =
        body.selectedHookBankItem &&
        typeof body.selectedHookBankItem === 'object' &&
        !Array.isArray(body.selectedHookBankItem) &&
        typeof (body.selectedHookBankItem as Record<string, unknown>).text === 'string'
          ? (body.selectedHookBankItem as SelectedHookBankItem)
          : null;
      const rawAdditionalQuestions = Array.isArray(body.additionalQuestions)
        ? (body.additionalQuestions.slice(0, 3) as BriefDynamicQuestion[])
        : Array.isArray(body.dynamicQuestions)
          ? (body.dynamicQuestions.slice(0, 3) as BriefDynamicQuestion[])
          : undefined;
      const dynamicAnswers: Record<string, string> | undefined =
        body.dynamicAnswers &&
        typeof body.dynamicAnswers === 'object' &&
        !Array.isArray(body.dynamicAnswers)
          ? Object.fromEntries(
              Object.entries(body.dynamicAnswers as Record<string, unknown>)
                .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
                .map(([k, v]) => [k.trim().slice(0, 80), String(v).trim().slice(0, 800)])
            )
          : undefined;

      const storyAngleKey = normalizeStoryAngleKey(body.storyAngleKey);
      const storyAngleLabel =
        typeof body.storyAngleLabel === 'string'
          ? body.storyAngleLabel.trim().slice(0, 120)
          : undefined;
      const storyAngleAnswer =
        typeof body.storyAngleAnswer === 'string'
          ? body.storyAngleAnswer.trim().slice(0, 800)
          : undefined;
      const endingStyle = normalizeEndingStyleKey(body.endingStyle);
      const deliveryTone = normalizeDeliveryToneKey(body.deliveryTone);
      const footageReality = normalizeFootageRealityKey(body.footageReality);
      const difficultyLevel = normalizeDifficultyLevelKey(body.difficultyLevel);
      const mustIncludeLine =
        typeof body.mustIncludeLine === 'string'
          ? body.mustIncludeLine.trim().slice(0, 320)
          : undefined;
      const blueprintId =
        typeof body.blueprintId === 'string' && body.blueprintId.trim()
          ? body.blueprintId.trim().slice(0, 120)
          : undefined;
      const blueprintStructure =
        body.blueprintStructure &&
        typeof body.blueprintStructure === 'object' &&
        !Array.isArray(body.blueprintStructure)
          ? (body.blueprintStructure as BlueprintPromptStructure)
          : null;
      const structureContract =
        body.structureContract &&
        typeof body.structureContract === 'object' &&
        !Array.isArray(body.structureContract)
          ? (body.structureContract as StructureContract)
          : null;
      const avoidConceptTitles = Array.isArray(body.avoidConceptTitles)
        ? body.avoidConceptTitles
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 12)
        : undefined;

      const brainIdentity = resolveBrainRequestIdentity(req);
      const resolvedProfileId =
        profileId && profileId !== 'default'
          ? profileId
          : brainIdentity.profileId || profileId;
      const creatorDna = buildBrainDnaInputFromRequest(req);

      const outcome = await generateScriptConceptsFromBrief({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        mode: rawMode as ScriptBriefMode,
        referenceReel,
        referenceBlueprint,
        blueprintId,
        blueprintStructure,
        structureContract,
        answers,
        hookSelectionMode,
        selectedHookBankItem,
        additionalQuestions: rawAdditionalQuestions,
        dynamicQuestions: rawAdditionalQuestions,
        dynamicAnswers,
        targetDurationSec,
        shootStyle,
        extraDirection,
        storyAngleKey,
        storyAngleLabel,
        storyAngleAnswer,
        endingStyle,
        deliveryTone,
        footageReality,
        difficultyLevel,
        mustIncludeLine,
        avoidConceptTitles,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });

      return res.json({
        ok: true,
        concepts: outcome.concepts,
      });
    } catch (err) {
      const errWithMeta = err as Error & {
        statusCode?: number;
        violations?: string[];
        code?: string;
        abortSource?: string;
        __abortSource?: string;
      };
      const rawErrText = String(errWithMeta?.message || err || '');
      const isTimeoutOrAbort =
        errWithMeta?.statusCode === 504 ||
        errWithMeta?.code === 'SERVER_VERTEX_TIMEOUT' ||
        errWithMeta?.code === 'VERTEX_TIMEOUT' ||
        errWithMeta?.abortSource === 'server-vertex-timeout' ||
        errWithMeta?.__abortSource === 'server-vertex-timeout' ||
        errWithMeta?.name === 'AbortError' ||
        /this operation was aborted|timed out|deadline_exceeded|longer than expected/i.test(rawErrText);
      if (isTimeoutOrAbort) {
        return res.status(504).json({
          ok: false,
          error:
            'Generating script ideas took longer than expected. Please click Generate Script Ideas to try again.',
          code: 'SERVER_VERTEX_TIMEOUT',
          abortSource: 'server-vertex-timeout',
          retryable: true,
        });
      }
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-brief-b. Generate validated DNA-adapted script from Interactive Creative Brief or Express Adapt
  app.post(
    '/api/scripts/generate-from-brief',
    createGenerateFromBriefRouteHandler({
      resolveBrainRequestIdentity,
      buildBrainDnaInputFromRequest,
      formatErrorMessage,
    })
  );

  // 3-brief-compile-structure. Compile Proven Blueprint, Vault Reel, or Custom Reference into StructureContract
  app.post('/api/scripts/compile-structure', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const brainIdentity = resolveBrainRequestIdentity(req);
      const bodyProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const resolvedProfileId =
        bodyProfileId && bodyProfileId !== 'default'
          ? bodyProfileId
          : brainIdentity.profileId || bodyProfileId || 'default';
      const verifiedUserId =
        String(
          req.verifiedActor?.uid ||
            req.verifiedActor?.id ||
            req.user?.uid ||
            brainIdentity.userId ||
            ''
        ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Verified user or guest session required.' });
      }

      const rawSourceType = typeof body.sourceType === 'string' ? body.sourceType.trim() : '';
      if (
        rawSourceType !== 'blueprint' &&
        rawSourceType !== 'vault_reel' &&
        rawSourceType !== 'custom_reference'
      ) {
        return res.status(400).json({
          ok: false,
          error: 'sourceType must be "blueprint", "vault_reel", or "custom_reference".',
        });
      }

      const creatorDna = buildBrainDnaInputFromRequest(req);
      const result = await compileStructureContract({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        sourceType: rawSourceType as StructureContractSourceType,
        blueprintId: typeof body.blueprintId === 'string' ? body.blueprintId.trim() : undefined,
        referenceReel:
          body.referenceReel && typeof body.referenceReel === 'object' && !Array.isArray(body.referenceReel)
            ? (body.referenceReel as BriefReferenceReelInput)
            : null,
        referenceBlueprint:
          body.referenceBlueprint &&
          typeof body.referenceBlueprint === 'object' &&
          !Array.isArray(body.referenceBlueprint)
            ? (body.referenceBlueprint as BriefReferenceBlueprint)
            : null,
        customStructureText:
          typeof body.customStructureText === 'string' ? body.customStructureText : undefined,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });

      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-brief-slot-suggestions. Generate structure-locked Tab 2 creator slot suggestions
  app.post('/api/scripts/slot-suggestions', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const brainIdentity = resolveBrainRequestIdentity(req);
      const bodyProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const resolvedProfileId =
        bodyProfileId && bodyProfileId !== 'default'
          ? bodyProfileId
          : brainIdentity.profileId || bodyProfileId || 'default';
      const verifiedUserId =
        String(
          req.verifiedActor?.uid ||
            req.verifiedActor?.id ||
            req.user?.uid ||
            brainIdentity.userId ||
            ''
        ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Verified user or guest session required.' });
      }

      const idea = typeof body.idea === 'string' ? body.idea.trim().slice(0, 320) : '';
      if (!idea) {
        return res.status(400).json({ ok: false, error: 'idea is required.' });
      }
      const structureContract =
        body.structureContract &&
        typeof body.structureContract === 'object' &&
        !Array.isArray(body.structureContract)
          ? (body.structureContract as StructureContract)
          : null;
      if (!structureContract) {
        return res.status(400).json({ ok: false, error: 'structureContract is required.' });
      }

      const creatorDna = buildBrainDnaInputFromRequest(req);
      const result = await generateDynamicSlotSuggestions({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        idea,
        structureContract,
        targetLength: normalizeBriefDurationSec(body.targetLength) ?? 35,
        deliveryFormat:
          typeof body.deliveryFormat === 'string' ? body.deliveryFormat.trim().slice(0, 120) : undefined,
        videoGoal:
          typeof body.videoGoal === 'string' ? body.videoGoal.trim().slice(0, 120) : undefined,
        excludeBySlot:
          body.excludeBySlot && typeof body.excludeBySlot === 'object' && !Array.isArray(body.excludeBySlot)
            ? (body.excludeBySlot as Record<string, string[]>)
            : undefined,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });

      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-blueprint-preview. Creator DNA translation preview for Proven Viral Blueprints Gallery
  app.post('/api/scripts/blueprint-dna-preview', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const brainIdentity = resolveBrainRequestIdentity(req);
      const bodyProfileId =
        typeof body.profileId === 'string' ? body.profileId.trim().slice(0, 120) : '';
      const resolvedProfileId =
        bodyProfileId && bodyProfileId !== 'default'
          ? bodyProfileId
          : brainIdentity.profileId || bodyProfileId || 'default';
      const verifiedUserId =
        String(
          req.verifiedActor?.uid ||
            req.verifiedActor?.id ||
            req.user?.uid ||
            brainIdentity.userId ||
            ''
        ).trim();
      if (!verifiedUserId) {
        return res.status(401).json({ ok: false, error: 'Verified user or guest session required.' });
      }

      const blueprintId = typeof body.blueprintId === 'string' ? body.blueprintId.trim().slice(0, 120) : '';
      if (!blueprintId) {
        return res.status(400).json({ ok: false, error: 'blueprintId is required.' });
      }

      const creatorDna = buildBrainDnaInputFromRequest(req);
      const result = await previewBlueprintInCreatorDna({
        userId: verifiedUserId,
        profileId: resolvedProfileId,
        blueprintId,
        creatorDna,
        uiLanguage: getRequestUiLanguage(req),
      });
      return res.json(result);
    } catch (err) {
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, retryable: true });
    }
  });

  // 3-rough-cut-analyze. Align 16kHz/12kHz mono extracted audio to Script Studio beats via Vertex AI
  app.post('/api/scripts/rough-cut-analyze', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const { userId } = resolveBrainRequestIdentity(req);
      if (!userId) {
        return res.status(401).json({ ok: false, error: 'Verified user or guest session required.' });
      }
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const result = await analyzeRoughCutAudio({
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : '',
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : 'audio/wav',
        durationSec: Number(body.durationSec) || 30,
        scriptTitle: typeof body.scriptTitle === 'string' ? body.scriptTitle : 'Untitled Script',
        beats: Array.isArray(body.beats) ? body.beats : [],
        existingSilences: Array.isArray(body.existingSilences) ? body.existingSilences : [],
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof body.contentOutputLanguage === 'string' && body.contentOutputLanguage.trim()
            ? body.contentOutputLanguage.trim()
            : undefined,
      });
      return res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.startsWith('INVALID_AUDIO_PAYLOAD:')) {
        return res.status(400).json({ ok: false, error: msg, fallbackToLocalSilence: true });
      }
      if (msg.startsWith('PAYLOAD_TOO_LARGE:')) {
        return res.status(413).json({ ok: false, error: msg, fallbackToLocalSilence: true });
      }
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, fallbackToLocalSilence: true });
    }
  });

  // 3-rough-cut-assemble. Multi-clip beat assembly & B-roll cutaway placement via Vertex AI
  app.post('/api/scripts/rough-cut-assemble', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const { userId } = resolveBrainRequestIdentity(req);
      if (!userId) {
        return res.status(401).json({ ok: false, error: 'Verified user or guest session required.' });
      }
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const result = await assembleRoughCutClips({
        scriptTitle: typeof body.scriptTitle === 'string' ? body.scriptTitle : 'Untitled Script',
        beats: Array.isArray(body.beats) ? body.beats : [],
        clips: Array.isArray(body.clips) ? body.clips : [],
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof body.contentOutputLanguage === 'string' && body.contentOutputLanguage.trim()
            ? body.contentOutputLanguage.trim()
            : undefined,
      });
      return res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.startsWith('INVALID_CLIPS_PAYLOAD:')) {
        return res.status(400).json({ ok: false, error: msg, fallbackToLocal: true });
      }
      if (msg.startsWith('PAYLOAD_TOO_LARGE:')) {
        return res.status(413).json({ ok: false, error: msg, fallbackToLocal: true });
      }
      const { status, message, code } = formatErrorMessage(err);
      return res.status(status).json({ ok: false, error: message, code, fallbackToLocal: true });
    }
  });

  // 3-chat. Intelligently analyze a chat message / Ready Post draft + recent conversation context
  // and structure it into a clean, shoot-ready Script Studio blueprint (zero markdown mess or placeholders)
  app.post('/api/scripts/from-chat', async (req, res) => {
    try {
      const {
        sourceText,
        conversationContext,
        titleHint,
        brandName,
        dayNumber,
        seriesTotal,
        seriesModeEnabled,
        styleDNA,
        productionFormat,
        cameraGear,
        ecoMode,
      } = req.body ?? {};

      if (!sourceText || typeof sourceText !== 'string' || !sourceText.trim()) {
        return res.status(400).json({ error: 'Chat message content is required to build a script.' });
      }

      const trimmedSource = sourceText.trim().slice(0, 8000);
      const trimmedContext =
        typeof conversationContext === 'string' && conversationContext.trim()
          ? conversationContext.trim().slice(0, 4800)
          : '';
      const manualOverride =
        typeof productionFormat === 'string' &&
        ALL_PRODUCTION_FORMATS.includes(productionFormat as ProductionFormat)
          ? (productionFormat as ProductionFormat)
          : undefined;
      const effectiveFormat = detectProductionFormat({
        manualOverride: manualOverride || 'auto',
        userPrompt: titleHint || '',
        assistantDraft: trimmedSource,
        connectedContext: trimmedContext,
      });
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const useSeriesMode = seriesModeEnabled === true;
      const dayNum = Math.max(1, Math.min(365, Number(dayNumber) || 1));
      const totalDays = Math.max(1, Math.min(365, Number(seriesTotal) || 30));
      const activeCreator = getActiveCreatorLabel();
      const brandLabel = typeof brandName === 'string' && brandName.trim() ? brandName.trim() : activeCreator.niche;
      const fromChatIdentity = resolveBrainRequestIdentity(req);
      const fromChatTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const fromChatBrainCtx = await buildBrainContext({
        userId: fromChatIdentity.userId,
        profileId: fromChatIdentity.profileId,
        taskType: 'script_studio',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(cleanGear ? { gearFormat: cleanGear } : {}),
        }),
        formatHint: effectiveFormat,
        goalHint: (typeof titleHint === 'string' && titleHint.trim() ? titleHint.trim() : trimmedSource).slice(0, 120),
        ...(fromChatTaxonomy ? { taxonomySelection: fromChatTaxonomy } : {}),
      });
      const fromChatBrainBlock = compileBrainPromptBlock(fromChatBrainCtx);

      const combinedBrief = [titleHint, trimmedSource, trimmedContext]
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .join('\n');

      const formatPromptDirective =
        effectiveFormat === 'cinematic_visual'
          ? `DETECTED FORMAT: "cinematic_visual" (VISUAL-ONLY SHOT LIST — NO DIALOGUE / NO SPOKEN LINES).
   - Set productionFormat = "cinematic_visual".
   - Populate cameraAndFraming, actionAndLighting, audioOrCutCue, and visualCue for EVERY beat!
   - CRITICAL: Keep spokenScript = "" (empty string) and onScreenText = "" unless the draft explicitly specifies an on-screen title.`
          : effectiveFormat === 'voiceover_broll'
            ? `DETECTED FORMAT: "voiceover_broll" (OFF-CAMERA VOICEOVER + B-ROLL).
   - Set productionFormat = "voiceover_broll".
   - Populate visualCue, voiceover (exact off-camera narration line), spokenScript (mirror voiceover), and audioOrCutCue (music/SFX cue).`
            : effectiveFormat === 'text_over_broll'
              ? `DETECTED FORMAT: "text_over_broll" (TEXT OVER B-ROLL).
   - Set productionFormat = "text_over_broll".
   - Populate visualCue, bold punchy onScreenText, and audioOrCutCue; keep spokenScript = "" unless specified.`
              : effectiveFormat === 'custom_plan'
                ? `DETECTED FORMAT: "custom_plan" (CREATIVE PLAN / CAROUSEL / MULTI-POST).
   - Set productionFormat = "custom_plan".
   - Populate visualCue (focus & execution), notesOrDeliverable (assets, CTA, deliverables), and spokenScript if any dialogue exists.`
                : `DETECTED FORMAT: "talking_head" (SPOKEN SCRIPT).
   - Set productionFormat = "talking_head".
   - Populate visualCue, ALL-CAPS onScreenText, and speakable spokenScript.`;

      const effectiveFromChatGear = cleanGear || fromChatBrainCtx.dna.gearFormat;
      const gearConstraint = effectiveFromChatGear
        ? `CAMERA GEAR CONSTRAINT (STRICT): ONLY reference the creator's saved Camera Gear: "${effectiveFromChatGear}". NEVER invent unowned cameras (such as Sony A7 IV, Canon R5, RED, or FX3) unless explicitly written in the source draft.`
        : 'CAMERA GEAR CONSTRAINT: Keep camera framing & lighting practical and solo-shootable without inventing specific unowned camera models.';

      const fromChatLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage: fromChatBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `You are YouTuMax's Senior Script Producer. A creator just sent content from chat and wants you to INTELLIGENTLY ANALYZE what was written and convert it into a clean, shoot-ready Production Studio Blueprint for ${activeCreator.summary}.
${fromChatLangDirective}

${fromChatBrainBlock}

${formatPromptDirective}
${gearConstraint}

STEP 1 — ANALYZE THE SOURCE BEFORE WRITING:
Decide which case applies to SOURCE CONTENT:
- CASE A (Already a written shot list, script, beat breakdown, or Ready Post draft):
  Faithfully extract, clean, and structure the creator's ACTUAL deliverable into Production Studio's beat timeline.
  * Preserve all scenes/shots/beats, exact framing, lighting, audio cues, spoken lines, and explicit ending choices.
  * Extract framing, lighting, lens, FPS, and B-roll specs into studioSetup.framingAndLighting and studioSetup.bRollNeeded.
- CASE B (Brainstorm, hook list, audit, strategy advice, or rough concept):
  Turn the core concept/takeaways into a complete 5–8 beat production timeline matching DETECTED FORMAT (${effectiveFormat}).

STRICT CLEANUP & QUALITY RULES (CRITICAL):
1. ZERO CHAT META-TEXT: NEVER copy assistant chatter or UI confirmations ("Ready Post Created & Wired!", "I spawned a Ready Post card", "What You Can Do Next", "Here is your script", "Let me know if you want changes").
2. ZERO RAW MARKDOWN: NEVER include "**", "###", backticks, or ">" inside title, subtitle, spokenScript, onScreenText, visualCue, or studioSetup.
3. ZERO PLACEHOLDERS: NEVER output bracketed stubs like "[Expand Step 1 beat]" or "[Insert line here]".
4. CLEAN FIELDS:
   - title: Crisp, specific 4–10 word video title derived from the actual topic (NEVER "Ready Post" or "Shoot & Pacing Specs").
   - timeSegment: Realistic sequential timestamps starting at 0:00.
   - textHooks: Provide EXACTLY 6 crisp opening on-screen text hook variants (controversial, simple, curious, negative, positive, story).
   - caption: Clean, paste-ready vertical Instagram caption aligned with the deliverable's real takeaways.
5. ${useSeriesMode ? `Series Mode is ON (Day ${dayNum}/${totalDays}).` : `Series Mode is OFF (Standalone Video — DO NOT invent "Day ${dayNum}/${totalDays}" labels unless explicitly written in the source).`}
6. Set dayNumber=${dayNum}, seriesTotal=${totalDays}, category="${brandLabel}".

${styleDNA ? `CREATOR STYLE DNA:\n- Voice: ${styleDNA.voiceTone || 'Direct, practical, zero-fluff'}\n- Visuals: ${styleDNA.visualSignature || 'Clean framing + clear proof visuals'}\n` : ''}
${buildFactualPreservationPromptRules(combinedBrief)}

TITLE HINT (optional, improve if generic): ${typeof titleHint === 'string' && titleHint.trim() ? titleHint.trim() : '(derive from content)'}

SOURCE CONTENT TO ANALYZE & CONVERT:
"""
${trimmedSource}
"""
${trimmedContext ? `\nRECENT CONVERSATION CONTEXT (honors any latest tweaks, runtime targets, or constraints):\n"""\n${trimmedContext}\n"""` : ''}`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'script-from-chat',
        ecoMode: Boolean(ecoMode),
        responseSchema: SCRIPT_BLUEPRINT_RESPONSE_SCHEMA,
      });

      const factChecked = enforceBriefFactsAndAntiFabrication(parsed, combinedBrief);
      factChecked.productionFormat = effectiveFormat;

      if (Array.isArray(factChecked.timeline)) {
        const stripMd = (s: unknown) =>
          typeof s === 'string'
            ? s
                .replace(/\*\*([^*]+)\*\*/g, '$1')
                .replace(/^#{1,6}\s+/gm, '')
                .replace(/^>\s*/gm, '')
                .replace(/`([^`]+)`/g, '$1')
                .trim()
            : '';
        const cleanedTimeline = factChecked.timeline
          .map((beat: Record<string, unknown>, idx: number) => ({
            id: typeof beat.id === 'string' && beat.id.trim() ? beat.id : `beat-ai-${Date.now()}-${idx + 1}`,
            timeSegment: typeof beat.timeSegment === 'string' && beat.timeSegment.trim() ? beat.timeSegment : `0:0${idx * 5}`,
            section: stripMd(beat.section) || (effectiveFormat === 'cinematic_visual' ? `Shot ${idx + 1}` : `Beat ${idx + 1}`),
            visualCue: stripMd(beat.visualCue) || stripMd(beat.cameraAndFraming) || 'Clean camera framing matching the shot.',
            onScreenText:
              effectiveFormat === 'cinematic_visual' && !stripMd(beat.onScreenText)
                ? ''
                : stripMd(beat.onScreenText).toUpperCase().slice(0, 56),
            spokenScript:
              effectiveFormat === 'cinematic_visual'
                ? ''
                : stripMd(beat.spokenScript || beat.voiceover),
            ...(stripMd(beat.cameraAndFraming) ? { cameraAndFraming: stripMd(beat.cameraAndFraming) } : {}),
            ...(stripMd(beat.actionAndLighting) ? { actionAndLighting: stripMd(beat.actionAndLighting) } : {}),
            ...(stripMd(beat.audioOrCutCue) ? { audioOrCutCue: stripMd(beat.audioOrCutCue) } : {}),
            ...(stripMd(beat.voiceover) ? { voiceover: stripMd(beat.voiceover) } : {}),
            ...(stripMd(beat.notesOrDeliverable) ? { notesOrDeliverable: stripMd(beat.notesOrDeliverable) } : {}),
          }))
          .filter((beat: { spokenScript: string; visualCue: string; cameraAndFraming?: string; actionAndLighting?: string; onScreenText: string; notesOrDeliverable?: string }) =>
            effectiveFormat === 'talking_head'
              ? beat.spokenScript.length > 0
              : Boolean(
                  beat.spokenScript.length > 0 ||
                    beat.visualCue.length > 0 ||
                    (beat.cameraAndFraming || '').length > 0 ||
                    (beat.actionAndLighting || '').length > 0 ||
                    beat.onScreenText.length > 0 ||
                    (beat.notesOrDeliverable || '').length > 0
                )
          );

        if (effectiveFormat === 'talking_head' || effectiveFormat === 'voiceover_broll') {
          const voiceDnaWpm = fromChatBrainCtx.dna.wpm || getEffectiveVoiceDnaWpm();
          const calibrated = calibrateScriptTimelineTimestamps(cleanedTimeline, voiceDnaWpm);
          factChecked.timeline = calibrated.timeline;
          factChecked.targetLength = calibrated.targetLength;
        } else {
          factChecked.timeline = cleanedTimeline;
        }
      }

      if (typeof factChecked.title === 'string') {
        factChecked.title = factChecked.title.replace(/\*\*/g, '').replace(/^#+\s*/, '').trim();
      }
      if (typeof factChecked.subtitle === 'string') {
        factChecked.subtitle = factChecked.subtitle.replace(/\*\*/g, '').trim();
      }

      const policyFromChat = applyBrainPolicyToJson(factChecked, fromChatBrainCtx, {
        skipKeys: [
          'id',
          'timeSegment',
          'style',
          'label',
          'productionFormat',
          'targetDurationSeconds',
          'dayNumber',
          'seriesTotal',
        ],
        stripMarkdownHeadings: true,
      }).data;

      return res.json(policyFromChat);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 3a. Redo / Revise an existing script with custom idea, angle, or target length adjustments
  app.post('/api/scripts/revise', async (req, res) => {
    try {
      const {
        existingScript,
        adjustmentInstructions,
        targetDurationSeconds,
        seriesModeEnabled,
        styleDNA,
        performanceContext,
        cameraGear,
        ecoMode,
      } = req.body ?? {};

      if (!existingScript || typeof existingScript !== 'object') {
        return res.status(400).json({ error: 'An existing script is required to redo or adjust.' });
      }

      const existingFormat: ProductionFormat = ALL_PRODUCTION_FORMATS.includes(
        existingScript.productionFormat as ProductionFormat
      )
        ? (existingScript.productionFormat as ProductionFormat)
        : 'talking_head';
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const useSeriesMode = seriesModeEnabled === true;
      const targetSec = Math.max(
        15,
        Math.min(300, Number(targetDurationSeconds) || styleDNA?.targetDurationSeconds || 40)
      );
      const userChanges =
        typeof adjustmentInstructions === 'string' && adjustmentInstructions.trim()
          ? adjustmentInstructions.trim().slice(0, 1200)
          : `Re-pace and sharpen this script cleanly for ~${targetSec} seconds while strengthening the hook and visual proof.`;
      const reviseIdentity = resolveBrainRequestIdentity(req);
      const reviseTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const reviseBrainCtx = await buildBrainContext({
        userId: reviseIdentity.userId,
        profileId: reviseIdentity.profileId,
        taskType: 'script_studio',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(cleanGear ? { gearFormat: cleanGear } : {}),
        }),
        formatHint: existingFormat,
        goalHint: String(existingScript.title || userChanges).slice(0, 120),
        ...(reviseTaxonomy ? { taxonomySelection: reviseTaxonomy } : {}),
      });
      const reviseBrainBlock = compileBrainPromptBlock(reviseBrainCtx);
      const voiceDnaWpm = reviseBrainCtx.dna.wpm || getEffectiveVoiceDnaWpm();
      const [targetWordsMin, targetWordsMax] = getWordBudgetForSeconds(targetSec, voiceDnaWpm);
      const dayNum = Math.max(1, Math.min(365, Number(existingScript.dayNumber) || 1));
      const totalDays = Math.max(1, Math.min(365, Number(existingScript.seriesTotal) || 30));
      const scaledBeats = buildScaledBeatTimings(targetSec);

      const beatGuide = scaledBeats
        .map((b) => `- ${b.timeSegment} | ${b.section}: ${b.purpose}`)
        .join('\n');

      const existingBeatsText = Array.isArray(existingScript.timeline)
        ? existingScript.timeline
            .map(
              (b: Record<string, unknown>, idx: number) =>
                `Beat ${idx + 1} (${String(b.timeSegment || '')} | ${String(b.section || '')}): ${[
                  b.cameraAndFraming ? `Camera="${b.cameraAndFraming}"` : '',
                  b.actionAndLighting ? `ActionLighting="${b.actionAndLighting}"` : '',
                  b.audioOrCutCue ? `AudioCue="${b.audioOrCutCue}"` : '',
                  b.voiceover ? `VO="${b.voiceover}"` : '',
                  b.onScreenText ? `Text="${b.onScreenText}"` : '',
                  b.spokenScript ? `Spoken="${b.spokenScript}"` : '',
                  b.visualCue ? `Visual="${b.visualCue}"` : '',
                ]
                  .filter(Boolean)
                  .join(' | ')}`
            )
            .join('\n')
        : '';

      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `CREATOR PERFORMANCE MEMORY & AI-LEARNED RULES (apply strictly inside the timeline format):\n${compactPromptWhitespace(performanceContext).slice(0, 1150)}\n`
          : '';

      const seriesRule = useSeriesMode
        ? `Series Mode is ON (Day ${dayNum} of ${totalDays}): keep natural "Day ${dayNum} of ${totalDays}" continuity and a Day ${dayNum + 1} teaser.`
        : `Series Mode is OFF (Standalone Video): REMOVE any "Day X of Y", "Day X/30", or "Tomorrow (Day X)" phrasing from the title, spoken script, on-screen text, and caption! Make it a crisp standalone video.`;

      const combinedReviseBrief = [
        userChanges,
        String(existingScript.title || ''),
        String(existingScript.goal || ''),
        String(existingScript.studioSetup?.framingAndLighting || ''),
        String(existingScript.studioSetup?.bRollNeeded || ''),
        existingBeatsText,
      ].join('\n');

      const formatRule =
        existingFormat === 'cinematic_visual'
          ? `PRESERVE PRODUCTION FORMAT "cinematic_visual": Keep spokenScript = "" across every shot. Upgrade cameraAndFraming, actionAndLighting, audioOrCutCue, and visualCue cleanly.`
          : existingFormat === 'voiceover_broll'
            ? `PRESERVE PRODUCTION FORMAT "voiceover_broll": Populate visualCue, voiceover, spokenScript, and audioOrCutCue.`
            : existingFormat === 'text_over_broll'
              ? `PRESERVE PRODUCTION FORMAT "text_over_broll": Populate visualCue, bold onScreenText, and audioOrCutCue; keep spokenScript empty unless requested.`
              : `PRODUCTION FORMAT: "${existingFormat}".`;

      const activeCreator = getActiveCreatorLabel();
      const reviseLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage: reviseBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `You are revising and redoing an existing short-form production blueprint for ${activeCreator.summary} based on the creator's exact adjustment requests.
${reviseLangDirective}

${reviseBrainBlock}

${formatRule}

CREATOR'S REQUESTED ADJUSTMENTS (PRIORITY #1 — APPLY EVERY CHANGE):
"${userChanges}"

NEW TARGET RUNTIME & PACING:
- Target Duration: ~${targetSec} seconds${existingFormat === 'talking_head' || existingFormat === 'voiceover_broll' ? ` (~${targetWordsMin}–${targetWordsMax} spoken words at ${voiceDnaWpm || 145} WPM)` : ''}
- ${seriesRule}

STYLE DNA:
- Voice & Tone: ${styleDNA?.voiceTone || reviseBrainCtx.dna.toneOfVoice || 'Direct, contrarian, practical, zero-fluff creator authority'}
- Visual Signature: ${styleDNA?.visualSignature || reviseBrainCtx.dna.visualVibe || 'Clear framing + high-contrast visual hook + niche-native proof visuals'}
${perfBlock}
EXISTING BLUEPRINT TO REDO:
- Title: ${String(existingScript.title || '').slice(0, 180)}
- Subtitle: ${String(existingScript.subtitle || '').slice(0, 200)}
- Category: ${String(existingScript.category || 'Custom Production').slice(0, 80)}
- Goal: ${String(existingScript.goal || '').slice(0, 400)}
- Framing & Lighting: ${String(existingScript.studioSetup?.framingAndLighting || '').slice(0, 400)}
- B-Roll Needed: ${String(existingScript.studioSetup?.bRollNeeded || '').slice(0, 500)}
${existingBeatsText}

NEW TIMELINE STRUCTURE (SCALED TO ${targetSec} SECONDS):
${beatGuide}

${buildFactualPreservationPromptRules(combinedReviseBrief)}

STRICT OUTPUT REQUIREMENTS:
1. Apply ALL of the creator's requested adjustments while strictly honoring ${existingFormat}.
2. Set productionFormat = "${existingFormat}", targetLength = "~${targetSec} seconds", dayNumber=${dayNum}, seriesTotal=${totalDays}.
3. Include 6 fresh punchy alternative opening textHooks (controversial, simple, curious, negative, positive, story).
4. Rewrite the caption cleanly respecting the series rule.`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'script-revise',
        ecoMode: Boolean(ecoMode),
        responseSchema: SCRIPT_BLUEPRINT_RESPONSE_SCHEMA,
      });

      const factChecked = enforceBriefFactsAndAntiFabrication(parsed, combinedReviseBrief);
      factChecked.productionFormat = existingFormat;
      if (Array.isArray(factChecked.timeline) && (existingFormat === 'talking_head' || existingFormat === 'voiceover_broll')) {
        const calibrated = calibrateScriptTimelineTimestamps(factChecked.timeline, voiceDnaWpm);
        factChecked.timeline = calibrated.timeline;
        factChecked.targetLength = calibrated.targetLength;
      }
      const policyRevised = applyBrainPolicyToJson(factChecked, reviseBrainCtx, {
        skipKeys: [
          'id',
          'timeSegment',
          'style',
          'label',
          'productionFormat',
          'targetDurationSeconds',
          'dayNumber',
          'seriesTotal',
        ],
        stripMarkdownHeadings: true,
      }).data;
      return res.json(policyRevised);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 3b. Generate 6 styled alternative on-screen text hooks (0-5s) for any active script
  app.post('/api/scripts/text-hooks', async (req, res) => {
    try {
      const { title, subtitle, goal, openingSpokenScript, currentHook, performanceContext, ecoMode } = req.body ?? {};
      if (!title || typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'A script title is required to generate text hooks.' });
      }
      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `\nREAL AUDIENCE PERFORMANCE MEMORY (apply proven hook formulas & AI-learned rules, avoid flop patterns):\n${compactPromptWhitespace(performanceContext).slice(0, 1150)}\n`
          : '';

      const hooksIdentity = resolveBrainRequestIdentity(req);
      const hooksTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const hooksBrainCtx = await buildBrainContext({
        userId: hooksIdentity.userId,
        profileId: hooksIdentity.profileId,
        taskType: 'script_studio',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: title.trim().slice(0, 120),
        ...(hooksTaxonomy ? { taxonomySelection: hooksTaxonomy } : {}),
      });
      const hooksBrainBlock = compileBrainPromptBlock(hooksBrainCtx);

      const activeCreator = getActiveCreatorLabel();
      const textHooksLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage: hooksBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `You are a viral short-form video hook specialist for ${activeCreator.summary}.
${textHooksLangDirective}

${hooksBrainBlock}

SCRIPT CONTEXT:
- Title: ${title.trim().slice(0, 180)}
- Subtitle: ${typeof subtitle === 'string' ? subtitle.slice(0, 180) : ''}
- Goal: ${typeof goal === 'string' ? goal.slice(0, 400) : ''}
- Opening Spoken Line (0-5s): ${typeof openingSpokenScript === 'string' ? openingSpokenScript.slice(0, 400) : ''}
- Current On-Screen Text: ${typeof currentHook === 'string' ? currentHook.slice(0, 120) : 'None'}
${perfBlock}

Generate EXACTLY 6 fresh, scroll-stopping on-screen text hooks to place over the first 0–5 seconds of this video so the creator can pick whichever vibe feels right:
1. style: "controversial", label: "Controversial" — bold, polarizing opinion (e.g. "Stop using gimbals.")
2. style: "simple", label: "Simple" — direct, minimal, zero-fluff statement
3. style: "curious", label: "Curious" — open loop that makes viewers wonder why/how
4. style: "negative", label: "Negative" — mistake/warning callout that triggers loss aversion
5. style: "positive", label: "Positive" — inspiring payoff, unlock, or transformation
6. style: "story", label: "Story / Real" — personal solo-creator experience or confession

RULES:
- Every text hook MUST be short (2–8 words max) so it pops instantly on a vertical phone screen.
- Do NOT wrap text in quotes. Make all 6 clearly distinct from one another and from the current hook.`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'ideas',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            textHooks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  style: { type: Type.STRING },
                  label: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ['id', 'style', 'label', 'text'],
              },
            },
          },
          required: ['textHooks'],
        },
      });
      const policyTextHooks = applyBrainPolicyToJson(parsed, hooksBrainCtx, {
        skipKeys: ['id', 'style', 'label'],
        stripMarkdownHeadings: true,
      }).data;
      return res.json(policyTextHooks);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4. Punch up / rewrite a single timeline beat in context (format-adaptive + cameraGear strict)
  app.post('/api/scripts/rewrite-beat', async (req, res) => {
    try {
      const { script, beatId, instruction, styleDNA, productionFormat, cameraGear, ecoMode } = req.body ?? {};
      if (!script || !beatId || !instruction?.trim()) {
        return res.status(400).json({ error: 'Script context, beat ID, and rewrite instruction are required.' });
      }

      const targetBeat = (script.timeline || []).find((b: { id: string }) => b.id === beatId);
      if (!targetBeat) {
        return res.status(404).json({ error: 'Timeline beat not found.' });
      }

      const effectiveFormat: ProductionFormat = ALL_PRODUCTION_FORMATS.includes(
        (productionFormat || script.productionFormat) as ProductionFormat
      )
        ? ((productionFormat || script.productionFormat) as ProductionFormat)
        : 'talking_head';
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const beatIdentity = resolveBrainRequestIdentity(req);
      const beatTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const beatBrainCtx = await buildBrainContext({
        userId: beatIdentity.userId,
        profileId: beatIdentity.profileId,
        taskType: 'script_studio',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(cleanGear ? { gearFormat: cleanGear } : {}),
        }),
        formatHint: effectiveFormat,
        goalHint: String(instruction).trim().slice(0, 120),
        ...(beatTaxonomy ? { taxonomySelection: beatTaxonomy } : {}),
      });
      const beatBrainBlock = compileBrainPromptBlock(beatBrainCtx);

      const beatLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage: beatBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `Rewrite ONLY the target beat of this short-form production blueprint (FORMAT: ${effectiveFormat}) while maintaining seamless flow with the rest of the timeline and matching the creator's craft (${styleDNA?.voiceTone || beatBrainCtx.dna.toneOfVoice || 'contrarian, direct, zero-fluff'}).
${beatLangDirective}

${beatBrainBlock}

FORMAT RULES FOR "${effectiveFormat}":
${
  effectiveFormat === 'cinematic_visual'
    ? '- VISUAL-ONLY SHOT LIST: Keep spokenScript = "" (empty string) and onScreenText = "" unless requested. Refine cameraAndFraming, actionAndLighting, audioOrCutCue, and visualCue.'
    : effectiveFormat === 'voiceover_broll'
      ? '- VOICEOVER + B-ROLL: Refine visualCue, voiceover (spokenScript), and audioOrCutCue.'
      : effectiveFormat === 'text_over_broll'
        ? '- TEXT OVER B-ROLL: Refine visualCue, punchy onScreenText, and audioOrCutCue; keep spokenScript = "".'
        : effectiveFormat === 'custom_plan'
          ? '- CUSTOM PLAN: Refine visualCue (focus & execution) and notesOrDeliverable.'
          : '- TALKING HEAD: Refine visualCue, crisp ALL-CAPS onScreenText (2-5 words), and spokenScript.'
}

EPISODE: Day ${script.dayNumber}: ${script.title} (${script.subtitle})
FULL TIMELINE CONTEXT:
${(script.timeline || [])
  .map(
    (b: Record<string, unknown>) =>
      `${b.id === beatId ? '>>> TARGET >>> ' : ''}[${String(b.timeSegment || '')}] ${String(b.section || '')}: ${String(b.spokenScript || b.voiceover || b.cameraAndFraming || b.visualCue || '')}`
  )
  .join('\n')}

CURRENT TARGET BEAT:
- Time Segment: ${targetBeat.timeSegment}
- Section: ${targetBeat.section}
- Visual Cue: ${targetBeat.visualCue || ''}
- Camera & Framing: ${targetBeat.cameraAndFraming || ''}
- Action & Lighting: ${targetBeat.actionAndLighting || ''}
- Audio / Cut Cue: ${targetBeat.audioOrCutCue || ''}
- On-Screen Text: ${targetBeat.onScreenText || ''}
- Spoken / VO: ${targetBeat.spokenScript || targetBeat.voiceover || ''}

CREATOR REWRITE INSTRUCTION:
"${instruction.trim()}"`;

      const beatArchetype = inferStructureArchetype({
        structureArchetype: typeof script.structureArchetype === 'string' ? script.structureArchetype : undefined,
        title: typeof script.title === 'string' ? script.title : undefined,
        category: typeof script.category === 'string' ? script.category : undefined,
        format: typeof script.productionFormat === 'string' ? script.productionFormat : undefined,
      });
      const beatPlaybookCtx = beatIdentity.userId
        ? await getScriptLearningContext({
            userId: beatIdentity.userId,
            profileId: beatIdentity.profileId,
            structureArchetype: beatArchetype,
            format: typeof script.productionFormat === 'string' ? script.productionFormat : 'talking_head',
            trackRetrieval: false,
          }).catch(() => null)
        : null;
      const promptWithPlaybook = beatPlaybookCtx?.promptBlock
        ? `${prompt}\n\n${beatPlaybookCtx.promptBlock}`
        : prompt;

      const parsed = await generateStructuredJson({
        prompt: promptWithPlaybook,
        task: 'rewrite-beat',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualCue: { type: Type.STRING },
            onScreenText: { type: Type.STRING },
            spokenScript: { type: Type.STRING },
            cameraAndFraming: { type: Type.STRING },
            actionAndLighting: { type: Type.STRING },
            audioOrCutCue: { type: Type.STRING },
            voiceover: { type: Type.STRING },
            notesOrDeliverable: { type: Type.STRING },
          },
          required: ['visualCue', 'onScreenText', 'spokenScript'],
        },
      });
      const policyBeat = applyBrainPolicyToJson(parsed, beatBrainCtx, {
        skipKeys: ['id', 'timeSegment'],
        stripMarkdownHeadings: true,
      }).data;
      return res.json(policyBeat);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4a. DaVinci Resolve · Gravity AI Cut & Punch-In Director (beat-by-beat framing, pacing & retake zones)
  app.post('/api/scripts/gravity-cut-notes', async (req, res) => {
    try {
      const { scriptTitle, pacingPreset, resolutionPreset, beats, ecoMode } = req.body ?? {};
      if (!Array.isArray(beats) || beats.length === 0) {
        return res.status(400).json({ error: 'At least one script beat is required to generate AI Cut Notes.' });
      }

      const validPacing =
        pacingPreset === 'fast_short_form' ||
        pacingPreset === 'warm_conversational' ||
        pacingPreset === 'relaxed_conversational'
          ? pacingPreset
          : 'fast_short_form';
      const validResolution =
        resolutionPreset === '1080p 9:16' ||
        resolutionPreset === '4K 9:16' ||
        resolutionPreset === '4K 16:9' ||
        resolutionPreset === '1080p 16:9'
          ? resolutionPreset
          : '1080p 9:16';

      const cleanTitle =
        typeof scriptTitle === 'string' && scriptTitle.trim()
          ? scriptTitle.trim().slice(0, 200)
          : 'Untitled Video';

      const sanitizedBeats = beats.slice(0, 30).map((b: Record<string, unknown>, idx: number) => {
        const spokenScript =
          typeof b?.spokenScript === 'string' ? b.spokenScript.trim().slice(0, 1500) : '';
        const rawRhythmPhrases = Array.isArray(b?.rhythmPhrases)
          ? b.rhythmPhrases
              .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
              .map((p) => p.trim().slice(0, 80))
              .slice(0, 6)
          : [];
        const punchInCandidates = detectShortRhythmPunchInCandidates(
          spokenScript,
          rawRhythmPhrases
        );
        return {
          beatNumber: idx + 1,
          section:
            typeof b?.section === 'string' && b.section.trim()
              ? b.section.trim().slice(0, 80)
              : `Beat ${idx + 1}`,
          timeSegment:
            typeof b?.timeSegment === 'string' ? b.timeSegment.trim().slice(0, 40) : '',
          targetSeconds:
            typeof b?.targetSeconds === 'number' && Number.isFinite(b.targetSeconds)
              ? Math.max(1, Math.min(180, Math.round(b.targetSeconds)))
              : 6,
          spokenScript,
          visualCue:
            typeof b?.visualCue === 'string' ? b.visualCue.trim().slice(0, 400) : '',
          rhythmPunchInCandidates: punchInCandidates,
        };
      });

      const pacingLabel = getGravityPacingLabel(validPacing);
      const beatContextLines = sanitizedBeats
        .map(
          (b) =>
            `[Beat ${b.beatNumber} · ${b.section} · Target ${b.targetSeconds}s${b.timeSegment ? ` (${b.timeSegment})` : ''}]\nSpoken: ${b.spokenScript || '(No spoken line — visual beat)'}${b.rhythmPunchInCandidates.length > 0 ? `\nPrime <=5-word Rhythm Beats (112%-118% punch-in candidates): ${b.rhythmPunchInCandidates.map((p) => `"${p}"`).join(' · ')}` : ''}${b.visualCue ? `\nVisual cue: ${b.visualCue}` : ''}`
        )
        .join('\n\n');

      const gravityLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
            ? req.body.contentOutputLanguage.trim()
            : undefined,
        scope: 'chat_and_coaching',
      });
      const prompt = `You are a senior YouTube and short-form talking-head video editor directing a DaVinci Resolve + Gravity A-roll assembly pass.
${gravityLangDirective}
Analyze the ordered script beats below and return a precise beat-by-beat Cut & Punch-In Plan.

VIDEO TITLE: "${cleanTitle}"
TARGET PACING: ${pacingLabel}
BASE RESOLUTION / FRAMING: ${validResolution}

STRICT EDITING RULES TO ENFORCE:
1. Scope boundary: Clean cuts, framing/zoom punch-ins (112%-118% subtle punch-ins on short rhythm beats and 112%-120% on key emphasis with downward Y-position eye-line correction), and dialogue pacing ONLY. No motion graphics, B-roll, music, or SFX.
2. Rhythm discipline: Alternate between 100% (base shot) and punched-in shots (112%-120%). Hold each framing state for 3 to 6 seconds unless rapid emphasis is essential. NEVER stack two different zoom levels back-to-back without returning to 100% first.
3. Short <=5-word rhythm micro-beats: Whenever a beat lists "Prime <=5-word Rhythm Beats (112%-118% punch-in candidates)" (injected by Add Rhythm & Liveness or natural short cadence pivots), treat them as prime candidates for subtle 112%-118% punch-ins (while still respecting alternating 100% -> punch-in -> 100% discipline so you never stack zooms back-to-back).
4. For EVERY beat in order (1 through ${sanitizedBeats.length}), specify:
   - framingPlan: exact starting scale (100% vs 112%-118%/120% punch-in), Y-position eye-line reminder, and hold rhythm for this beat.
   - punchInPhrases: exact verbatim short spoken phrases from that beat's script where the editor should punch in (prioritizing the prime <=5-word rhythm beats when that beat punches in; empty array [] if this beat holds 100% base shot). NEVER invent words not in the spoken script.
   - transitionAndPacingCue: exact cut tightness (e.g., 0.10s vs 0.20s dead air) and where to leave a slight human beat before a punchline, reveal, or CTA.
   - retakeWatchZone: likely stumble/retake or filler-word danger phrase in this beat so the editor keeps the cleanest final take.

ORDERED SCRIPT BEATS:
${beatContextLines}`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'rewrite-beat',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            rhythmOverview: { type: Type.STRING },
            beats: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  beatNumber: { type: Type.INTEGER },
                  beatTitle: { type: Type.STRING },
                  framingPlan: { type: Type.STRING },
                  punchInPhrases: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  transitionAndPacingCue: { type: Type.STRING },
                  retakeWatchZone: { type: Type.STRING },
                },
                required: [
                  'beatNumber',
                  'beatTitle',
                  'framingPlan',
                  'punchInPhrases',
                  'transitionAndPacingCue',
                  'retakeWatchZone',
                ],
              },
            },
          },
          required: ['rhythmOverview', 'beats'],
        },
      });

      const rawPlanBeats = Array.isArray(parsed.beats) ? parsed.beats : [];
      const normalizedBeats: GravityBeatCutPlanItem[] = sanitizedBeats.map((srcBeat, idx) => {
        const matched =
          (rawPlanBeats.find(
            (item: Record<string, unknown>) => Number(item?.beatNumber) === srcBeat.beatNumber
          ) as Record<string, unknown> | undefined) ||
          (rawPlanBeats[idx] as Record<string, unknown> | undefined) ||
          {};
        const phrases = Array.isArray(matched.punchInPhrases)
          ? matched.punchInPhrases
              .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
              .map((p) => p.trim().slice(0, 160))
              .slice(0, 4)
          : [];
        return {
          beatNumber: srcBeat.beatNumber,
          beatTitle:
            typeof matched.beatTitle === 'string' && matched.beatTitle.trim()
              ? matched.beatTitle.trim().slice(0, 100)
              : srcBeat.section,
          framingPlan:
            typeof matched.framingPlan === 'string' && matched.framingPlan.trim()
              ? matched.framingPlan.trim().slice(0, 400)
              : idx % 2 === 0
                ? 'Start at 100% base shot; punch in to 114% on key emphasis with downward Y-position eye-line adjustment.'
                : 'Return to 100% base framing and hold steady for 3–6 seconds.',
          punchInPhrases: phrases,
          transitionAndPacingCue:
            typeof matched.transitionAndPacingCue === 'string' &&
            matched.transitionAndPacingCue.trim()
              ? matched.transitionAndPacingCue.trim().slice(0, 400)
              : `Trim dead air tightly per ${pacingLabel} with 2–3 frame natural breath padding.`,
          retakeWatchZone:
            typeof matched.retakeWatchZone === 'string' && matched.retakeWatchZone.trim()
              ? matched.retakeWatchZone.trim().slice(0, 400)
              : 'Watch opening transition into this beat for false starts or fused filler words.',
        };
      });

      const rhythmOverview =
        typeof parsed.rhythmOverview === 'string' ? parsed.rhythmOverview.trim().slice(0, 600) : '';
      const markdown = formatGravityAiCutNotesMarkdown({
        rhythmOverview,
        beats: normalizedBeats,
      });

      return res.json({
        markdown,
        rhythmOverview,
        beats: normalizedBeats,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4b. Context-Aware "Add Rhythm & Liveness" Cadence Pass (Categorized Beat Library + Long -> Short <=5w cadence)
  app.post('/api/scripts/rhythm-liveness', async (req, res) => {
    try {
      const {
        title,
        targetDurationSeconds,
        productionFormat,
        beats,
        styleDNA,
        voiceDnaWpm,
        ecoMode,
      } = req.body ?? {};

      if (!Array.isArray(beats) || beats.length === 0) {
        return res
          .status(400)
          .json({ error: 'At least one script beat is required for Add Rhythm & Liveness.' });
      }

      const sanitizedBeats: RhythmBeatInput[] = beats.slice(0, 30).map((b: Record<string, unknown>, idx: number) => ({
        id:
          typeof b?.id === 'string' && b.id.trim()
            ? b.id.trim().slice(0, 120)
            : `beat-${idx + 1}`,
        timeSegment:
          typeof b?.timeSegment === 'string' ? b.timeSegment.trim().slice(0, 40) : '',
        section:
          typeof b?.section === 'string' && b.section.trim()
            ? b.section.trim().slice(0, 80)
            : `Beat ${idx + 1}`,
        spokenScript:
          typeof b?.spokenScript === 'string' ? b.spokenScript.trim().slice(0, 2000) : '',
        visualCue:
          typeof b?.visualCue === 'string' ? b.visualCue.trim().slice(0, 500) : '',
        onScreenText:
          typeof b?.onScreenText === 'string' ? b.onScreenText.trim().slice(0, 240) : '',
      }));

      const hasSpoken = sanitizedBeats.some((b) => b.spokenScript.length > 0);
      if (!hasSpoken) {
        return res
          .status(400)
          .json({ error: 'Add spoken script lines before running Add Rhythm & Liveness.' });
      }

      const rhythmLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
            ? req.body.contentOutputLanguage.trim()
            : undefined,
        scope: 'script_and_content',
      });
      const systemInstruction = `${buildRhythmPassSystemInstruction()}\n\n${rhythmLangDirective}`;
      const userPrompt = buildRhythmPassUserPrompt({
        title: typeof title === 'string' ? title.trim().slice(0, 200) : 'Untitled Script',
        targetDurationSeconds:
          typeof targetDurationSeconds === 'number' && Number.isFinite(targetDurationSeconds)
            ? targetDurationSeconds
            : undefined,
        productionFormat:
          typeof productionFormat === 'string' ? (productionFormat as any) : 'talking_head',
        beats: sanitizedBeats,
        styleDNA: styleDNA && typeof styleDNA === 'object' ? styleDNA : null,
        voiceDnaWpm:
          typeof voiceDnaWpm === 'number' && Number.isFinite(voiceDnaWpm)
            ? voiceDnaWpm
            : undefined,
      });

      const parsed = await generateStructuredJson({
        systemInstruction,
        prompt: userPrompt,
        task: 'rewrite-beat',
        ecoMode: Boolean(ecoMode),
        minOutputTokens: 4096,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            beats: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  beatId: { type: Type.STRING },
                  beatIndex: { type: Type.INTEGER },
                  spokenScript: { type: Type.STRING },
                  injectedPhrases: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        phrase: { type: Type.STRING },
                        category: { type: Type.STRING },
                        transitionType: { type: Type.STRING },
                      },
                      required: ['phrase', 'category'],
                    },
                  },
                },
                required: ['beatId', 'beatIndex', 'spokenScript', 'injectedPhrases'],
              },
            },
          },
          required: ['summary', 'beats'],
        },
      });

      const rawModelBeats = Array.isArray(parsed.beats)
        ? (parsed.beats as RhythmBeatModelOutput[])
        : [];
      const validated = sanitizeAndValidateRhythmPassResult({
        originalBeats: sanitizedBeats,
        modelBeats: rawModelBeats,
        summary: typeof parsed.summary === 'string' ? parsed.summary : undefined,
      });

      return res.json({
        ...validated,
        _structuredFallback: Boolean(parsed._structuredFallback),
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4b. AI Script Performance Analyzer — Dissect a winning or flopped script so AI learns what works while preserving the 6-beat structure
  app.post('/api/scripts/analyze-performance', async (req, res) => {
    try {
      const {
        title,
        scriptText,
        outcome,
        views,
        likes,
        saves,
        shares,
        followersGained,
        retentionRatePercent,
        creatorNotes,
        isHypothesisCheck,
        ecoMode,
      } = req.body ?? {};

      const cleanScript = typeof scriptText === 'string' ? scriptText.trim() : '';
      if (cleanScript.length < 30) {
        return res.status(400).json({
          error: 'Provide at least 30 characters of script content (or pick a saved script) to analyze.',
        });
      }

      const hasViews = typeof views === 'number' && Number.isFinite(views) && views > 0;
      const hasLikes = typeof likes === 'number' && Number.isFinite(likes) && likes > 0;
      const hasSaves = typeof saves === 'number' && Number.isFinite(saves) && saves > 0;
      const hasShares = typeof shares === 'number' && Number.isFinite(shares) && shares > 0;
      const hasFollowers =
        typeof followersGained === 'number' &&
        Number.isFinite(followersGained) &&
        followersGained > 0;
      const hasRetention =
        typeof retentionRatePercent === 'number' &&
        Number.isFinite(retentionRatePercent) &&
        retentionRatePercent > 0;
      const hasAnyMetric = hasViews || hasLikes || hasSaves || hasShares || hasFollowers;

      const safeOutcome: 'untested' | 'banger' | 'solid' | 'flop' =
        isHypothesisCheck === true ||
        outcome === 'untested' ||
        !hasAnyMetric ||
        (outcome !== 'banger' && outcome !== 'solid' && outcome !== 'flop')
          ? 'untested'
          : outcome;
      const safeTitle =
        typeof title === 'string' && title.trim() ? title.trim().slice(0, 180) : 'Analyzed Reel Script';

      const suppliedMetrics: string[] = [];
      const unsuppliedMetrics: string[] = [];

      if (hasFollowers) {
        suppliedMetrics.push(
          `Followers Gained: +${Math.round(followersGained).toLocaleString()} (PRIMARY GROWTH SIGNAL)`
        );
      } else {
        unsuppliedMetrics.push('Followers Gained (NOT SUPPLIED)');
      }
      if (hasViews) {
        suppliedMetrics.push(`Views: ${Math.round(views).toLocaleString()}`);
      } else {
        unsuppliedMetrics.push('Views (NOT SUPPLIED)');
      }
      if (hasLikes) {
        suppliedMetrics.push(`Likes: ${Math.round(likes).toLocaleString()}`);
      } else {
        unsuppliedMetrics.push('Likes (NOT SUPPLIED)');
      }
      if (hasSaves) {
        suppliedMetrics.push(`Saves: ${Math.round(saves).toLocaleString()}`);
      } else {
        unsuppliedMetrics.push('Saves (NOT SUPPLIED)');
      }
      if (hasShares) {
        suppliedMetrics.push(`Shares: ${Math.round(shares).toLocaleString()}`);
      } else {
        unsuppliedMetrics.push('Shares (NOT SUPPLIED)');
      }
      if (hasRetention) {
        suppliedMetrics.push(`Avg Retention: ${Math.min(100, Math.round(retentionRatePercent))}%`);
      } else {
        unsuppliedMetrics.push('Retention Rate / Watch-Time % (NOT SUPPLIED)');
      }

      const metricSummaryLine =
        suppliedMetrics.length > 0
          ? `Outcome: ${safeOutcome.toUpperCase()} | ${suppliedMetrics.join(' | ')}`
          : 'Outcome: UNTESTED / UNPUBLISHED DRAFT (Zero post-publish metrics supplied — Pre-Publish Hypothesis Check only)';

      const notesBlock =
        typeof creatorNotes === 'string' && creatorNotes.trim()
          ? `\nCREATOR OBSERVATIONS:\n${creatorNotes.trim().slice(0, 800)}\n`
          : '';

      const activeCreator = getActiveCreatorLabel();
      const perfUiLang = getRequestUiLanguage(req);
      const perfLangDirective = buildAiLanguageDirective({
        uiLanguage: perfUiLang,
        scope: 'all_fields',
      });
      const prompt = `You are a veteran short-form content strategist, retention analyst, and growth coach ${
        safeOutcome === 'untested'
          ? `conducting a PRE-PUBLISH HYPOTHESIS CHECK on an UNTESTED, UNPUBLISHED draft script for ${activeCreator.summary}`
          : `auditing a published script for ${activeCreator.summary}`
      }.
${perfLangDirective}

STRICT METRIC CITATION & ANTI-HALLUCINATION RULE (MANDATORY):
- Supplied Metrics: ${suppliedMetrics.length > 0 ? suppliedMetrics.join(' | ') : 'NONE (Untested draft)'}
- Unsupplied / Blank Metrics: ${unsuppliedMetrics.join(', ')}
- You are STRICTLY FORBIDDEN from citing, claiming, or implying any metric that is listed as NOT SUPPLIED above.
- Specifically:
  ${!hasSaves ? '* Saves was NOT supplied: NEVER write "triggered high saves", "drove saves", "earned saves", or claim the video achieved saves.\n  ' : ''}${!hasViews ? '* Views was NOT supplied: NEVER claim the script achieved high views or reach.\n  ' : ''}${!hasFollowers ? '* Followers Gained was NOT supplied: NEVER claim the video gained followers.\n  ' : ''}${!hasRetention ? '* Retention % was NOT supplied: NEVER invent retention rates, watch-time percentages, or claim specific viewer drop-off stats.\n  ' : ''}${safeOutcome === 'untested' ? '* Because this script is UNTESTED / UNPUBLISHED, frame every point as a pre-publish hypothesis about the draft text (e.g., "Hypothesized strength:", "Pre-filming risk:") and NEVER state that the video already performed well in the wild.' : ''}

Keep all suggestions strictly compatible with the creator's 6-beat Production Blueprint structure (Beat 1 Visual Hook, Beat 2 Retention Hook, Beat 3 Step 1, Beat 4 Step 2, Beat 5 Step 3 / Secret Sauce, Beat 6 CTA).

SCRIPT TITLE: ${safeTitle}
PERFORMANCE STATUS: ${metricSummaryLine}${notesBlock}

FULL SCRIPT TO ANALYZE:
"""
${cleanScript.slice(0, 6000)}
"""

RETURN STRICT JSON WITH:
1. verdictSummary: 2 crisp sentences ${
        safeOutcome === 'untested'
          ? 'evaluating this UNTESTED draft as a pre-publish hypothesis (what looks strongest on paper and what to tighten before filming — citing ZERO unmeasured stats)'
          : `diagnosing WHY this script performed as a ${safeOutcome.toUpperCase()} using ONLY the supplied metrics above`
      }.
2. whatWorked: 3–5 specific, concrete things in the hook, spoken phrasing, visual proof, or pacing ${
        safeOutcome === 'untested'
          ? 'that are hypothesized to work well on camera (never claim unmeasured views, saves, or retention)'
          : 'grounded strictly in the script and supplied metrics'
      }.
3. whatDidNotWork: 2–4 specific weak points, friction moments, or pre-filming risks to tighten.
4. hookFormulaLearned: 1 reusable hook pattern extracted from this script (<= 200 chars).
5. pacingPatternLearned: 1 reusable pacing/visual-cut pattern extracted from this script (<= 200 chars).
6. ctaAndSaveTrigger: 1 concrete takeaway on the CTA structure (<= 200 chars; NEVER claim saves occurred if Saves was not supplied).
7. reusableRulesForAI: 3–4 short, imperative rules or revision notes compatible with our exact 6-beat script blueprint.`;

      const forceRefresh = Boolean(req.body?.forceRefresh);
      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';

      const cachedLearning = await runWithPersistentAiCache({
        taskType: 'script-learning',
        normalizedInput: {
          creatorKey: activeCreator.cacheKeyPart,
          title: safeTitle,
          scriptText: cleanScript.slice(0, 6000),
          outcome: safeOutcome,
          metricSummaryLine,
          notesBlock,
          uiLanguage: perfUiLang,
        },
        promptVersion: 'v2',
        voiceDnaVersion,
        ttlMs: 24 * 60 * 60 * 1000,
        forceRefresh,
        execute: async () => {
          const parsed = await generateStructuredJson({
            prompt,
            task: 'script-learning',
            ecoMode: Boolean(ecoMode),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                verdictSummary: { type: Type.STRING },
                whatWorked: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                whatDidNotWork: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                hookFormulaLearned: { type: Type.STRING },
                pacingPatternLearned: { type: Type.STRING },
                ctaAndSaveTrigger: { type: Type.STRING },
                reusableRulesForAI: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'verdictSummary',
                'whatWorked',
                'whatDidNotWork',
                'hookFormulaLearned',
                'pacingPatternLearned',
                'ctaAndSaveTrigger',
                'reusableRulesForAI',
              ],
            },
          });
          return { data: parsed, modelUsed: TIER_2_CREATIVE_MODEL };
        },
      });

      if (cachedLearning.cached) {
        recordAiRouterCacheHit({
          byokApiKey: getActiveAiRouterContext().byokApiKey,
          task: 'script-learning',
          modelUsed: cachedLearning.modelUsed,
        });
      }
      const parsed = cachedLearning.data;
      const scrubUnsuppliedMetricClaims = (text: string): string => {
        let out = String(text || '');
        if (!hasSaves) {
          out = out
            .replace(/\b(?:triggered|drove|earned|generated|achieved|crushed|boosted)\s+(?:massive\s+|high\s+|strong\s+|huge\s+)?saves\b/gi, 'aims to encourage bookmarks')
            .replace(/\bhigh\s+saves\b/gi, 'bookmark potential');
        }
        if (!hasViews) {
          out = out.replace(
            /\b(?:triggered|drove|earned|generated|achieved)\s+(?:massive\s+|high\s+|viral\s+|huge\s+)?views\b/gi,
            'aims for strong initial hook clarity'
          );
        }
        if (!hasFollowers) {
          out = out.replace(
            /\b(?:triggered|drove|earned|generated|converted)\s+(?:massive\s+|high\s+|huge\s+|new\s+)?followers\b/gi,
            'positions authority for profile visits'
          );
        }
        return out;
      };

      const scrubbedVerdict = scrubUnsuppliedMetricClaims(String(parsed.verdictSummary || ''));
      const scrubbedWhatWorked = Array.isArray(parsed.whatWorked)
        ? parsed.whatWorked.map((s) => scrubUnsuppliedMetricClaims(String(s)))
        : [];
      const scrubbedWhatDidNotWork = Array.isArray(parsed.whatDidNotWork)
        ? parsed.whatDidNotWork.map((s) => scrubUnsuppliedMetricClaims(String(s)))
        : [];
      const scrubbedReusableRules = Array.isArray(parsed.reusableRulesForAI)
        ? parsed.reusableRulesForAI.map((s) => scrubUnsuppliedMetricClaims(String(s)))
        : [];

      // Self-Teaching Outcome Loop: strictly gated on verified real metrics (NEVER writes for Untested / 0-metric drafts)
      const outcomeIdentity = resolveBrainRequestIdentity(req);
      if (outcomeIdentity.userId && safeOutcome !== 'untested' && hasAnyMetric) {
        const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        const bodyBeats = Array.isArray(rawBody.beats)
          ? (rawBody.beats as Array<Record<string, unknown>>)
          : cleanScript
              .split(/\n{2,}/)
              .filter(Boolean)
              .slice(0, 6)
              .map((chunk, idx) => ({
                section: `Beat ${idx + 1}`,
                spokenScript: chunk.trim(),
              }));
        void recordScriptOutcomeMemory({
          userId: outcomeIdentity.userId,
          profileId: outcomeIdentity.profileId,
          scriptId:
            typeof rawBody.scriptId === 'string' && rawBody.scriptId.trim()
              ? rawBody.scriptId.trim()
              : `script-${Date.now()}`,
          title: typeof title === 'string' && title.trim() ? title.trim() : 'Untitled Script',
          structureArchetype:
            typeof rawBody.structureArchetype === 'string' ? rawBody.structureArchetype : undefined,
          format:
            typeof rawBody.productionFormat === 'string'
              ? rawBody.productionFormat
              : typeof rawBody.format === 'string'
                ? rawBody.format
                : 'talking_head',
          idealLength:
            typeof rawBody.targetLength === 'string' ? rawBody.targetLength : '35-45s',
          beats: bodyBeats,
          outcome: safeOutcome,
          metrics: {
            views: hasViews ? Number(views) : 0,
            likes: hasLikes ? Number(likes) : 0,
            saves: hasSaves ? Number(saves) : 0,
            shares: hasShares ? Number(shares) : 0,
            followersGained: hasFollowers ? Number(followersGained) : 0,
          },
          reusableRules: scrubbedReusableRules,
          whatDidNotWork: scrubbedWhatDidNotWork,
          whyItWorked: scrubbedVerdict,
          appliedRuleIds: Array.isArray(rawBody.appliedRuleIds)
            ? (rawBody.appliedRuleIds as string[])
            : [],
        }).catch(() => {});
      }

      return res.json({
        ...parsed,
        cached: cachedLearning.cached,
        aiCalls: cachedLearning.cached ? 0 : 1,
        outcome: safeOutcome,
        isHypothesisCheck: safeOutcome === 'untested',
        verdictSummary: scrubbedVerdict,
        whatWorked: scrubbedWhatWorked,
        whatDidNotWork: scrubbedWhatDidNotWork,
        ctaAndSaveTrigger: scrubUnsuppliedMetricClaims(String(parsed.ctaAndSaveTrigger || '')),
        reusableRulesForAI: scrubbedReusableRules,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 4c. Self-Teaching Script Engine — Edit-Diff Distillation & Playbook Governance CRUD
  const learnFromEditsWindowMs = 60_000;
  const learnFromEditsMaxPerMin = 15;
  const learnFromEditsRateMap = new Map<string, number[]>();

  app.post(
    '/api/scripts/learn-from-edits',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res) => {
      try {
        const { userId, profileId } = resolveBrainRequestIdentity(req);
        if (!userId) {
          return res.status(401).json({ error: 'Verified user or guest session required.' });
        }

        // Bounded per-user rate limit (15 calls/min)
        const now = Date.now();
        const history = (learnFromEditsRateMap.get(userId) || []).filter(
          (ts) => now - ts < learnFromEditsWindowMs
        );
        if (history.length >= learnFromEditsMaxPerMin) {
          return res.status(429).json({
            ok: false,
            skipped: true,
            reason: 'rate_limited',
            error: 'Too many learning requests; try again shortly.',
          });
        }
        history.push(now);
        learnFromEditsRateMap.set(userId, history);
        if (learnFromEditsRateMap.size > 500) {
          const oldestKey = learnFromEditsRateMap.keys().next().value;
          if (oldestKey) learnFromEditsRateMap.delete(oldestKey);
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const initialBeats = Array.isArray(body.initialBeats) ? body.initialBeats : [];
        const currentBeats = Array.isArray(body.currentBeats) ? body.currentBeats : [];
        const quickRewriteFeedback =
          typeof body.quickRewriteFeedback === 'string' ? body.quickRewriteFeedback.trim() : '';

        if (currentBeats.length === 0 && quickRewriteFeedback.length < 8) {
          return res.status(400).json({
            error: 'Provide currentBeats or a quickRewriteFeedback instruction.',
          });
        }

        const result = await distillRulesFromScriptEdits({
          userId,
          profileId,
          scriptId: typeof body.scriptId === 'string' ? body.scriptId.trim() : undefined,
          title: typeof body.title === 'string' ? body.title.trim() : undefined,
          format: typeof body.format === 'string' ? body.format.trim() : undefined,
          idealLength: typeof body.idealLength === 'string' ? body.idealLength.trim() : undefined,
          structureArchetype:
            typeof body.structureArchetype === 'string'
              ? body.structureArchetype.trim()
              : undefined,
          initialBeats: initialBeats as Array<Record<string, unknown>>,
          currentBeats: currentBeats as Array<Record<string, unknown>>,
          lastDistilledDiffHash:
            typeof body.lastDistilledDiffHash === 'string'
              ? body.lastDistilledDiffHash.trim()
              : null,
          quickRewriteFeedback: quickRewriteFeedback || null,
          appliedRuleIds: Array.isArray(body.appliedRuleIds)
            ? body.appliedRuleIds.filter((id): id is string => typeof id === 'string')
            : [],
          productionStage:
            typeof body.productionStage === 'string' ? body.productionStage.trim() : null,
          qualityAudit:
            body.qualityAudit && typeof body.qualityAudit === 'object'
              ? (body.qualityAudit as { finalScore?: number; verdict?: string })
              : null,
        });

        return res.json({
          ok: true,
          skipped: result.skipped,
          reason: result.reason,
          diffHash: result.diff.diffHash,
          overallChurnRatio: result.diff.overallChurnRatio,
          wordsChanged: result.diff.wordsChanged,
          newRules: result.newRules,
          reinforcedRules: result.reinforcedRules,
          feedbackUpdatedCount: result.feedbackUpdatedCount,
          prunedRuleIds: result.prunedRuleIds,
          autoPromotedExemplar: result.autoPromotedExemplar,
        });
      } catch (err) {
        const { status, message } = formatErrorMessage(err);
        return res.status(status).json({ error: message });
      }
    }
  );

  app.get('/api/scripts/playbook', requireVerifiedUserOrGuest, async (req: AuthRequest, res) => {
    try {
      const { userId, profileId: resolvedProfileId } = resolveBrainRequestIdentity(req);
      if (!userId) {
        return res.status(401).json({ error: 'Verified user or guest session required.' });
      }
      const queryProfileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim()
          : resolvedProfileId;

      const playbook = await listScriptPlaybook({
        userId,
        profileId: queryProfileId,
      });
      return res.json(playbook);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  app.patch(
    '/api/scripts/playbook/:id',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res) => {
      try {
        const { userId, profileId: resolvedProfileId } = resolveBrainRequestIdentity(req);
        if (!userId) {
          return res.status(401).json({ error: 'Verified user or guest session required.' });
        }
        const id = String(req.params.id || '').trim();
        if (!id) {
          return res.status(400).json({ error: 'Playbook item id is required.' });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const queryProfileId =
          typeof req.query.profileId === 'string' && req.query.profileId.trim()
            ? req.query.profileId.trim()
            : resolvedProfileId;

        const updated = await updateScriptPlaybookItem({
          userId,
          profileId: queryProfileId,
          id,
          pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
          ruleText: typeof body.ruleText === 'string' ? body.ruleText : undefined,
          antiPattern: typeof body.antiPattern === 'string' ? body.antiPattern : undefined,
        });

        if (!updated) {
          return res.status(404).json({ error: 'Playbook entry not found.' });
        }
        return res.json({ ok: true, ...updated });
      } catch (err) {
        const { status, message } = formatErrorMessage(err);
        return res.status(status).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/scripts/playbook/:id',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res) => {
      try {
        const { userId, profileId: resolvedProfileId } = resolveBrainRequestIdentity(req);
        if (!userId) {
          return res.status(401).json({ error: 'Verified user or guest session required.' });
        }
        const id = String(req.params.id || '').trim();
        if (!id) {
          return res.status(400).json({ error: 'Playbook item id is required.' });
        }
        const queryProfileId =
          typeof req.query.profileId === 'string' && req.query.profileId.trim()
            ? req.query.profileId.trim()
            : resolvedProfileId;

        const deleted = await deleteScriptPlaybookItem({
          userId,
          profileId: queryProfileId,
          id,
        });
        if (!deleted) {
          return res.status(404).json({ error: 'Playbook entry not found.' });
        }
        return res.json({ ok: true, deletedId: id });
      } catch (err) {
        const { status, message } = formatErrorMessage(err);
        return res.status(status).json({ error: message });
      }
    }
  );

  app.post(
    '/api/scripts/playbook/pin-exemplar',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res) => {
      try {
        const { userId, profileId } = resolveBrainRequestIdentity(req);
        if (!userId) {
          return res.status(401).json({ error: 'Verified user or guest session required.' });
        }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
          string,
          unknown
        >;
        const scriptId = typeof body.scriptId === 'string' ? body.scriptId.trim() : '';
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const beats = Array.isArray(body.beats) ? body.beats : [];

        if (!scriptId || (!title && body.pinned !== false)) {
          return res.status(400).json({ error: 'scriptId and title are required.' });
        }

        const result = await togglePinGoldenExemplar({
          userId,
          profileId,
          scriptId,
          title: title || 'Pinned Script',
          structureArchetype:
            typeof body.structureArchetype === 'string'
              ? body.structureArchetype.trim()
              : undefined,
          format: typeof body.format === 'string' ? body.format.trim() : 'talking_head',
          idealLength:
            typeof body.idealLength === 'string' ? body.idealLength.trim() : '35-45s',
          beats: beats as Array<Record<string, unknown>>,
          whyItWorked:
            typeof body.whyItWorked === 'string' ? body.whyItWorked.trim() : undefined,
          pinned: typeof body.pinned === 'boolean' ? body.pinned : undefined,
        });

        return res.json({ ok: true, ...result });
      } catch (err) {
        const { status, message } = formatErrorMessage(err);
        return res.status(status).json({ error: message });
      }
    }
  );

  // 5. Analyze pasted text or imported Google Doc to extract reusable Style DNA
  app.post('/api/style/analyze', async (req, res) => {
    try {
      const { rawText, sourceLabel, ecoMode } = req.body ?? {};
      if (!rawText || typeof rawText !== 'string' || rawText.trim().length < 80) {
        return res
          .status(400)
          .json({ error: 'Provide at least a short sample script (80+ characters) to analyze its Style DNA.' });
      }

      const styleUiLang = getRequestUiLanguage(req);
      const styleLangDirective = buildAiLanguageDirective({
        uiLanguage: styleUiLang,
        scope: 'chat_and_coaching',
      });

      const prompt = `${styleLangDirective}

Analyze the following creator script document and reverse-engineer its exact Style DNA so we can generate brand-new original scripts in this exact structure and voice.

SOURCE LABEL: ${sourceLabel || 'Imported Reference Document'}
RAW SCRIPT SAMPLE:
${rawText.slice(0, 18000)}

Extract:
- name: A short, descriptive name for this blueprint style
- voiceTone: Exact tone, attitude, and sentence rhythm
- pacingFormula: Target duration, word-count pacing, and transition tempo
- hookPattern: Exact formula used in the opening 0–6 seconds
- visualSignature: Camera framing, lighting, split-screen or B-roll conventions
- captionFormula: Exact structure of social captions
- defaultFraming: Reusable studio framing/lighting setup line
- targetDurationSeconds: Integer typical video duration in seconds
- targetWordMin & targetWordMax: Typical spoken word range
- beatStructure: Array of 5–6 timecoded beats (timeSegment, section, purpose)
- signaturePhrases: 4–6 recurring structural phrases or transitions found in the scripts`;

      const styleCacheKey = buildCompactCacheKey([styleUiLang, sourceLabel || 'doc', rawText.slice(0, 600), rawText.length]);
      const cachedStyle = styleAnalyzeCache.get(styleCacheKey);
      if (cachedStyle) {
        return res.json({ styleDNA: cachedStyle.value });
      }

      const raw = (await generateStructuredJson({
        prompt,
        task: 'style-analyze',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            voiceTone: { type: Type.STRING },
            pacingFormula: { type: Type.STRING },
            hookPattern: { type: Type.STRING },
            visualSignature: { type: Type.STRING },
            captionFormula: { type: Type.STRING },
            defaultFraming: { type: Type.STRING },
            targetDurationSeconds: { type: Type.INTEGER },
            targetWordMin: { type: Type.INTEGER },
            targetWordMax: { type: Type.INTEGER },
            beatStructure: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timeSegment: { type: Type.STRING },
                  section: { type: Type.STRING },
                  purpose: { type: Type.STRING },
                },
                required: ['timeSegment', 'section', 'purpose'],
              },
            },
            signaturePhrases: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'name',
            'voiceTone',
            'pacingFormula',
            'hookPattern',
            'visualSignature',
            'captionFormula',
            'defaultFraming',
            'targetDurationSeconds',
            'targetWordMin',
            'targetWordMax',
            'beatStructure',
            'signaturePhrases',
          ],
        },
      })) as Record<string, unknown>;
      const styleDNA = {
        id: `dna-${Date.now()}`,
        name: raw.name,
        sourceLabel: sourceLabel || 'Custom Blueprint Import',
        voiceTone: raw.voiceTone,
        pacingFormula: raw.pacingFormula,
        hookPattern: raw.hookPattern,
        visualSignature: raw.visualSignature,
        captionFormula: raw.captionFormula,
        defaultFraming: raw.defaultFraming,
        targetDurationSeconds: raw.targetDurationSeconds || 36,
        targetWordRange: [raw.targetWordMin || 90, raw.targetWordMax || 115],
        beatStructure: raw.beatStructure || [],
        signaturePhrases: raw.signaturePhrases || [],
      };
      styleAnalyzeCache.set(styleCacheKey, styleDNA, SHORT_CACHE_TTL_MS);
      return res.json({ styleDNA });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6. Multi-turn Filmmaker Director Chat (Tiered AI Router + 10-turn sliding window + rolling summary)
  app.post('/api/chat/send', async (req, res) => {
    try {
      const { rolePreset, history, message, styleDNA, activeScript, rollingSummary, threadId } = req.body ?? {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Please enter a message for the AI Director.' });
      }

      const routerCtx = getActiveAiRouterContext();
      const creatorCtx = getRequestCreatorContext();
      const voiceDna = getRequestVoiceDna();
      const windowSplit = splitChatHistoryWindow(history, 10);
      const summaryResult = windowSplit.needsSummary
        ? await summarizeOlderChatTurns({
            olderMessages: windowSplit.olderMessages,
            existingRollingSummary: typeof rollingSummary === 'string' ? rollingSummary : undefined,
            threadKey: typeof threadId === 'string' ? threadId : 'director-chat',
            byokApiKey: routerCtx.byokApiKey,
          })
        : {
            rollingSummary: typeof rollingSummary === 'string' ? rollingSummary.trim() : '',
            summarizedCount: 0,
            cached: false,
            modelUsed: 'none',
          };

      const roleInstruction = buildDirectorRoleInstruction(
        typeof rolePreset === 'string' ? rolePreset : 'script-director',
        styleDNA,
        activeScript
      );

      const chatUiLang = getRequestUiLanguage(req);
      const chatContentLang =
        (creatorCtx?.aiContext as { contentOutputLanguage?: string } | undefined)
          ?.contentOutputLanguage || null;
      const chatLangDirective = buildAiLanguageDirective({
        uiLanguage: chatUiLang,
        contentLanguage: chatContentLang,
        scope: 'chat_and_coaching',
      });

      const chatFinalReminder = buildAiLanguageFinalReminder({
        uiLanguage: chatUiLang,
        contentLanguage: chatContentLang,
        scope: 'chat_and_coaching',
      });

      const composed = composePrefixCachedChatPrompt({
        staticSystemInstruction:
          'You are the Creator AI Director. Deliver concise, practical, camera-ready creative direction with zero fluff.',
        creatorProfileBlock: creatorCtx?.contextBlock,
        voiceDnaBlock: voiceDna?.enabled ? buildVoiceDnaPrompt(voiceDna) : '',
        activeProjectContextBlock: roleInstruction,
        rollingSummary: summaryResult.rollingSummary,
        recentMessages: windowSplit.recentMessages,
        volatileTurnContextBlock: [chatLangDirective, chatFinalReminder].filter(Boolean).join('\n\n'),
        userMessage: message.trim().slice(0, 4000),
      });

      const chatTask: AiRouterTask =
        rolePreset === 'retention-editor' ? 'director-audit' : 'board-chat';
      const ai = getGenAIClient();
      const response = await ai.models.generateContent({
        model: chatTask === 'director-audit' ? TIER_1_HEAVY_MODEL : TIER_2_CREATIVE_MODEL,
        __aiTask: chatTask,
        contents: composed.contents as never,
        config: {
          __skipCreatorContext: true,
          systemInstruction: composed.systemInstruction,
        },
      } as any);

      return res.json({
        reply: response.text ?? '',
        rollingSummary: summaryResult.rollingSummary,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 6b. AI Director Pro Tool 1: Live Frame & Lighting Doctor (Multimodal Image Critique)
  app.post('/api/director/frame-doctor', async (req, res) => {
    try {
      const frameDoctorUiLang = getRequestUiLanguage(req);
      const frameDoctorLangDirective = buildAiLanguageDirective({ uiLanguage: frameDoctorUiLang, scope: 'chat_and_coaching' });
      const { imageBase64, mimeType, shotGoal, gearNote, ecoMode, reasoningLevel } = req.body ?? {};
      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.trim().length < 40) {
        return res.status(400).json({ error: 'Upload or snap a test frame photo first so the Director can inspect it.' });
      }

      const cleanMime = typeof mimeType === 'string' ? mimeType.toLowerCase().trim() : 'image/jpeg';
      const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
      if (!allowedMimes.has(cleanMime)) {
        return res.status(400).json({ error: 'Please upload a JPEG, PNG, or WebP still frame.' });
      }
      if (imageBase64.length > 9_000_000) {
        return res.status(413).json({ error: 'Image is too large. Please pick a smaller frame photo.' });
      }

      const ai = getGenAIClient();
      const route = getModelRouteForTask('director-vision', {
        reasoningLevel: reasoningLevel ?? getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });

      const activeCreator = getActiveCreatorLabel();
      const prompt = compactPromptWhitespace(`${frameDoctorLangDirective}
You are an elite Visual Director inspecting a live test frame for ${activeCreator.summary} (clean skin tones, intentional contrast, uncluttered backgrounds, mobile-safe framing).

SHOT GOAL: ${typeof shotGoal === 'string' && shotGoal.trim() ? shotGoal.trim().slice(0, 400) : 'Clean vertical short-form Reel talking head or demonstration shot'}
CAMERA / GEAR: ${typeof gearNote === 'string' && gearNote.trim() ? gearNote.trim().slice(0, 200) : 'Phone or mirrorless camera solo setup'}

Inspect the actual image closely:
1. overallVerdict: Crisp 1-sentence visual verdict on whether this frame is shoot-ready or needs quick adjustments.
2. compositionAudit: Comment specifically on headroom, eye-line, focal framing, and subject-to-background separation visible in the frame.
3. lightingAudit: Comment specifically on key light direction, contrast ratio, highlights/shadows on the face or subject, and background lighting.
4. backgroundAudit: Identify exact distracting elements or depth issues visible in the background.
5. quickFixes: Exactly 3 ultra-fast, concrete physical fixes the creator can do in 30 seconds before hitting record (step 1-3, action, why, timeEstimate like "15 sec").
6. cameraTweak: One concrete camera adjustment (e.g. exposure compensation, focal framing, white balance lock, or angle height).`);

      const imagePart = {
        inlineData: {
          mimeType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
          data: imageBase64.trim(),
        },
      };

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          overallVerdict: { type: Type.STRING },
          compositionAudit: { type: Type.STRING },
          lightingAudit: { type: Type.STRING },
          backgroundAudit: { type: Type.STRING },
          quickFixes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                step: { type: Type.INTEGER },
                action: { type: Type.STRING },
                why: { type: Type.STRING },
                timeEstimate: { type: Type.STRING },
              },
              required: ['step', 'action', 'why', 'timeEstimate'],
            },
          },
          cameraTweak: { type: Type.STRING },
        },
        required: [
          'overallVerdict',
          'compositionAudit',
          'lightingAudit',
          'backgroundAudit',
          'quickFixes',
          'cameraTweak',
        ],
      };

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'director-vision',
        contents: { parts: [imagePart, { text: prompt }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');
      return res.json({ result: parsed });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6c. AI Director Pro Tool 2: Exact Gear & Camera Recipe Generator
  app.post('/api/director/camera-recipe', async (req, res) => {
    try {
      const camRecipeUiLang = getRequestUiLanguage(req);
      const camRecipeLangDirective = buildAiLanguageDirective({ uiLanguage: camRecipeUiLang, scope: 'chat_and_coaching' });
      const { location, mood, gear, lightingCondition, ecoMode } = req.body ?? {};
      if (!location || typeof location !== 'string' || !location.trim()) {
        return res.status(400).json({ error: 'Describe your shoot location first so we can dial in exact camera settings.' });
      }

      const activeCreator = getActiveCreatorLabel();
      const prompt = `${camRecipeLangDirective}
You are a practical Visual Production Coach building an instant, zero-overthinking shoot card for ${activeCreator.summary}.

LOCATION: ${location.trim().slice(0, 400)}
MOOD / LOOK: ${typeof mood === 'string' && mood.trim() ? mood.trim().slice(0, 200) : 'Clean, high-contrast studio look with natural motion and crisp subject focus'}
GEAR / CAMERA: ${typeof gear === 'string' && gear.trim() ? gear.trim().slice(0, 200) : 'Phone or mirrorless camera'}
LIGHTING CONDITION: ${typeof lightingCondition === 'string' && lightingCondition.trim() ? lightingCondition.trim().slice(0, 200) : 'Natural window light or clean studio key light'}

Output exact, immediately usable settings:
- recipeTitle: Short punchy shoot card title
- lensChoice: Exact focal length / phone lens recommendation
- frameRate: Recommended FPS and why
- shutterSpeed: Recommended shutter speed / exposure lock
- ndFilter: Exact ND recommendation or "None needed indoors"
- colorProfile: Exact profile recommendation
- whiteBalanceKelvin: Locked Kelvin number + tint tip (never Auto WB)
- exposureTarget: Exact exposure / highlight target
- audioTip: Fast solo mic placement / room noise fix
- threeShotMiniPlan: Exactly 3 quick shots (shotNumber 1-3, framing, movement, duration, purpose) so the creator can start rolling immediately.`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recipeTitle: { type: Type.STRING },
            lensChoice: { type: Type.STRING },
            frameRate: { type: Type.STRING },
            shutterSpeed: { type: Type.STRING },
            ndFilter: { type: Type.STRING },
            colorProfile: { type: Type.STRING },
            whiteBalanceKelvin: { type: Type.STRING },
            exposureTarget: { type: Type.STRING },
            audioTip: { type: Type.STRING },
            threeShotMiniPlan: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  shotNumber: { type: Type.INTEGER },
                  framing: { type: Type.STRING },
                  movement: { type: Type.STRING },
                  duration: { type: Type.STRING },
                  purpose: { type: Type.STRING },
                },
                required: ['shotNumber', 'framing', 'movement', 'duration', 'purpose'],
              },
            },
          },
          required: [
            'recipeTitle',
            'lensChoice',
            'frameRate',
            'shutterSpeed',
            'ndFilter',
            'colorProfile',
            'whiteBalanceKelvin',
            'exposureTarget',
            'audioTip',
            'threeShotMiniPlan',
          ],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6d. AI Director Pro Tool 3: Solo Shoot-Day Shot List & Blocking Choreography
  app.post('/api/director/shot-list', async (req, res) => {
    try {
      const { scriptDigest, customConcept, soloConstraints, ecoMode } = req.body ?? {};
      const sourceText =
        typeof scriptDigest === 'string' && scriptDigest.trim()
          ? scriptDigest.trim().slice(0, 4000)
          : typeof customConcept === 'string' && customConcept.trim()
            ? customConcept.trim().slice(0, 1500)
            : '';

      if (!sourceText) {
        return res.status(400).json({ error: 'Select a script or describe what you are filming to generate a solo shot list.' });
      }

      const activeCreator = getActiveCreatorLabel();
      const shotListLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
            ? req.body.contentOutputLanguage.trim()
            : undefined,
        scope: 'script_and_content',
      });
      const prompt = `You are a veteran Short-Form Production Director turning a Reel script into a frictionless batch-filming shot list for ${activeCreator.summary} filming solo (zero wasted resets).
${shotListLangDirective}

SCRIPT / CONCEPT:
${sourceText}

SOLO CONSTRAINTS / NOTES:
${typeof soloConstraints === 'string' && soloConstraints.trim() ? soloConstraints.trim().slice(0, 400) : 'Filming completely solo with a compact tripod and phone/camera or screen capture. Minimize setup changes.'}

Group all shots into 2–4 logical SETUP GROUPS (e.g. "Setup 1: Main Talking Head", "Setup 2: Visual Proof / Demo / B-Roll", "Setup 3: Reveal / Overlay Angles") so the creator captures every angle for one setup before resetting.
For each setupGroup include: setupName, cameraPlacement, lightingNote, and shots (shotCode like "1A", beatRef, framing, movement, spokenOrAction, soloTip). Also include shootSummary and estimatedShootMinutes (integer).`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            shootSummary: { type: Type.STRING },
            estimatedShootMinutes: { type: Type.INTEGER },
            setupGroups: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  setupName: { type: Type.STRING },
                  cameraPlacement: { type: Type.STRING },
                  lightingNote: { type: Type.STRING },
                  shots: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        shotCode: { type: Type.STRING },
                        beatRef: { type: Type.STRING },
                        framing: { type: Type.STRING },
                        movement: { type: Type.STRING },
                        spokenOrAction: { type: Type.STRING },
                        soloTip: { type: Type.STRING },
                      },
                      required: ['shotCode', 'beatRef', 'framing', 'movement', 'spokenOrAction', 'soloTip'],
                    },
                  },
                },
                required: ['setupName', 'cameraPlacement', 'lightingNote', 'shots'],
              },
            },
          },
          required: ['shootSummary', 'estimatedShootMinutes', 'setupGroups'],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6e. AI Director Pro Tool 4: Viral Hook & Retention Autopsy (Social Media Expert Mode)
  app.post('/api/director/hook-autopsy', async (req, res) => {
    try {
      const { hookOrScript, performanceContext, platformGoal, ecoMode } = req.body ?? {};
      if (!hookOrScript || typeof hookOrScript !== 'string' || !hookOrScript.trim()) {
        return res.status(400).json({ error: 'Paste a hook, idea, or select a script to run a retention autopsy.' });
      }

      const perfBlock =
        typeof performanceContext === 'string' && performanceContext.trim()
          ? `\nCREATOR'S PAST REAL PERFORMANCE INSIGHTS:\n${performanceContext.trim().slice(0, 1000)}`
          : '';

      const activeCreator = getActiveCreatorLabel();
      const autopsyLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
            ? req.body.contentOutputLanguage.trim()
            : undefined,
        scope: 'script_and_content',
      });
      const prompt = `You are a ruthless, practical Instagram Reels & TikTok Retention Strategist auditing a creator's opening hook and script for ${activeCreator.summary}.
${autopsyLangDirective}

DRAFT / HOOK / SCRIPT TO AUDIT:
${hookOrScript.trim().slice(0, 3500)}

GOAL: ${typeof platformGoal === 'string' && platformGoal.trim() ? platformGoal.trim().slice(0, 200) : 'Maximize 3-second hold rate, saves, and watch-through completion'}${perfBlock}

Perform a surgical retention autopsy:
- first3SecondsVerdict: Direct, honest verdict on the first 3 seconds (no fluff).
- visualInterruptNote: Concrete assessment of visual pattern interrupt in 0–2s.
- curiosityGapNote: Concrete assessment of the open loop / curiosity tension.
- pacingNote: Concrete assessment of spoken cadence and dead-air risk.
- predictedDropOffSecond: Exact timestamp where viewers are most likely to swipe (e.g. "0:02.5" or "0:08").
- whyViewersSwipe: One brutally honest sentence explaining why they'd swipe there.
- sharperOpeners: Exactly 3 upgraded 0–3s openers (angleName, visualShot, onScreenText in crisp ALL-CAPS 2–5 words, spokenLine, whyItHolds).
- provenStructures: 3 viral short-form frameworks tailored to this topic (e.g. Contrarian Myth-Buster, Live Before/After Split-Screen, POV Breakdown) with howToApply.`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            first3SecondsVerdict: { type: Type.STRING },
            visualInterruptNote: { type: Type.STRING },
            curiosityGapNote: { type: Type.STRING },
            pacingNote: { type: Type.STRING },
            predictedDropOffSecond: { type: Type.STRING },
            whyViewersSwipe: { type: Type.STRING },
            sharperOpeners: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  angleName: { type: Type.STRING },
                  visualShot: { type: Type.STRING },
                  onScreenText: { type: Type.STRING },
                  spokenLine: { type: Type.STRING },
                  whyItHolds: { type: Type.STRING },
                },
                required: ['angleName', 'visualShot', 'onScreenText', 'spokenLine', 'whyItHolds'],
              },
            },
            provenStructures: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  howToApply: { type: Type.STRING },
                },
                required: ['name', 'howToApply'],
              },
            },
          },
          required: [
            'first3SecondsVerdict',
            'visualInterruptNote',
            'curiosityGapNote',
            'pacingNote',
            'predictedDropOffSecond',
            'whyViewersSwipe',
            'sharperOpeners',
            'provenStructures',
          ],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6f. AI Director Pro Tool 5: Pre-Post Packaging & Algorithm Co-Pilot
  app.post('/api/director/packaging', async (req, res) => {
    try {
      const packagingUiLang = getRequestUiLanguage(req);
      const packagingLangDirective = buildAiLanguageDirective({
        uiLanguage: packagingUiLang,
        contentLanguage: typeof req.body?.contentLanguage === 'string' ? req.body.contentLanguage : undefined,
        scope: 'script_and_content',
      });
      const { scriptOrTopic, niche, ecoMode } = req.body ?? {};
      if (!scriptOrTopic || typeof scriptOrTopic !== 'string' || !scriptOrTopic.trim()) {
        return res.status(400).json({ error: 'Select a script or enter your Reel topic to build a pre-post packaging kit.' });
      }

      const activeCreator = getActiveCreatorLabel();
      const prompt = `${packagingLangDirective}
You are a Social Media Packaging & Algorithm Expert preparing a finished Reel for maximum CTR, saves, comments, and shares on Instagram Reels for ${activeCreator.summary}.

REEL SCRIPT / TOPIC:
${scriptOrTopic.trim().slice(0, 3500)}
NICHE: ${typeof niche === 'string' && niche.trim() ? niche.trim().slice(0, 200) : activeCreator.niche}

Deliver a ready-to-paste pre-publish kit:
- coverFrameConcepts: 3 distinct 4:5 Instagram profile-grid-safe cover frame options (visualFraming, gridSafeHeadline of 2–4 punchy words, colorContrastNote for darkroom readability).
- captionHook: Scroll-stopping first line before the "...more" fold.
- captionBody: Clean, save-worthy short caption (no cringe generic hashtag blocks; max 3–5 niche keywords at the bottom if needed).
- pinnedComment: One strategic pinned comment that triggers replies, debate, or gear questions to boost watch time while viewers read comments.
- repurposePlays: 3 spin-off follow-up plays while the topic is hot (format like "Part 2 Reel", "7-Slide Carousel", or "Contrarian Follow-Up", angleTitle, hookIdea).`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            coverFrameConcepts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  visualFraming: { type: Type.STRING },
                  gridSafeHeadline: { type: Type.STRING },
                  colorContrastNote: { type: Type.STRING },
                },
                required: ['visualFraming', 'gridSafeHeadline', 'colorContrastNote'],
              },
            },
            captionHook: { type: Type.STRING },
            captionBody: { type: Type.STRING },
            pinnedComment: { type: Type.STRING },
            repurposePlays: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  format: { type: Type.STRING },
                  angleTitle: { type: Type.STRING },
                  hookIdea: { type: Type.STRING },
                },
                required: ['format', 'angleTitle', 'hookIdea'],
              },
            },
          },
          required: ['coverFrameConcepts', 'captionHook', 'captionBody', 'pinnedComment', 'repurposePlays'],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6g. AI Director Pro Tool 6: "Stuck on Set" 30-Second Rescue Mode (ADHD Anti-Freeze)
  app.post('/api/director/set-rescue', async (req, res) => {
    try {
      const setRescueUiLang = getRequestUiLanguage(req);
      const setRescueLangDirective = buildAiLanguageDirective({ uiLanguage: setRescueUiLang, scope: 'chat_and_coaching' });
      const { blocker, timeLeft, gearAndLocation, activeScriptTitle, ecoMode } = req.body ?? {};
      if (!blocker || typeof blocker !== 'string' || !blocker.trim()) {
        return res.status(400).json({ error: 'Pick or type what is blocking your shoot right now.' });
      }

      const activeCreator = getActiveCreatorLabel();
      const prompt = `${setRescueLangDirective}
You are a calm, decisive Production Coach rescuing a solo creator (${activeCreator.summary}) who just froze or hit a snag mid-shoot.
DO NOT give a long list of options or overwhelm them. Give ONE single concrete physical action they can execute in the next 30 seconds to restart momentum.

WHAT WENT WRONG: ${blocker.trim().slice(0, 600)}
TIME LEFT: ${typeof timeLeft === 'string' && timeLeft.trim() ? timeLeft.trim().slice(0, 80) : '10 minutes'}
LOCATION / GEAR: ${typeof gearAndLocation === 'string' && gearAndLocation.trim() ? gearAndLocation.trim().slice(0, 240) : 'Phone/camera + whatever light is nearby'}
CURRENT SCRIPT: ${typeof activeScriptTitle === 'string' && activeScriptTitle.trim() ? activeScriptTitle.trim().slice(0, 160) : 'Solo short-form Reel'}

Return:
- calmHeadline: 4–7 word reassuring directive (e.g. "Forget perfection. Grab one anchor shot.")
- singleActionNow: ONE crystal-clear 1–2 sentence physical step to do in the next 30 seconds.
- exactCameraPlacement: Exact place to set/hold the phone or camera right now.
- exactSpokenOrVisualLine: The exact 1 line to say or 4-second B-roll action to record immediately.
- sixtySecondFallback: If even that feels heavy, the easiest 60-second B-roll + voiceover backup so the shoot is still a win.
- whyThisSavesTheShoot: One short sentence explaining why this single shot unlocks the edit.`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            calmHeadline: { type: Type.STRING },
            singleActionNow: { type: Type.STRING },
            exactCameraPlacement: { type: Type.STRING },
            exactSpokenOrVisualLine: { type: Type.STRING },
            sixtySecondFallback: { type: Type.STRING },
            whyThisSavesTheShoot: { type: Type.STRING },
          },
          required: [
            'calmHeadline',
            'singleActionNow',
            'exactCameraPlacement',
            'exactSpokenOrVisualLine',
            'sixtySecondFallback',
            'whyThisSavesTheShoot',
          ],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 6h. AI Director Pro Tool 7: Visual Match-Cut & Transition Planner
  app.post('/api/director/transitions', async (req, res) => {
    try {
      const transitionsUiLang = getRequestUiLanguage(req);
      const transitionsLangDirective = buildAiLanguageDirective({ uiLanguage: transitionsUiLang, scope: 'chat_and_coaching' });
      const { scriptDigest, transitionStyle, ecoMode } = req.body ?? {};
      if (!scriptDigest || typeof scriptDigest !== 'string' || !scriptDigest.trim()) {
        return res.status(400).json({ error: 'Select a script or describe your beats to plan visual transitions.' });
      }

      const activeCreator = getActiveCreatorLabel();
      const prompt = `${transitionsLangDirective}
You are a creative Short-Form Video Editor designing practical visual match-cuts, pattern interrupts, and transitions for ${activeCreator.summary}.

SCRIPT / BEATS:
${scriptDigest.trim().slice(0, 3500)}
STYLE PREFERENCE: ${typeof transitionStyle === 'string' && transitionStyle.trim() ? transitionStyle.trim().slice(0, 200) : 'Clean visual match-cuts, snappy graphic reveals, whip cuts, and J-cut audio bridges (no cheesy plugin effects)'}

Design 2–3 high-impact transitions between specific beats so the viewer stays locked in and rewatches:
- editRhythmTip: 1–2 sentence editing pacing rule for this specific Reel in any modern NLE (CapCut, Premiere, Final Cut, or Resolve).
- transitions: Array of 2–3 transitions, each with:
  - name: Punchy name tailored to this niche
  - betweenBeats: Exact transition point (e.g. "Beat 1 → Beat 2 (0:04)")
  - type: Category (e.g. "Match-Cut", "Graphic Reveal", "Foreground Wipe", "Sound-Bridge J-Cut")
  - inFrameInstructions: Exact physical or visual way to end Shot A
  - outFrameInstructions: Exact physical or visual way to start Shot B so it stitches seamlessly
  - resolveEditTip: Exact frame-trim / speed-curve / motion timing tip in the edit timeline
  - soundBridge: Exact SFX layer (whoosh, riser, hard mute, accent hit) that sells the cut.`;

      const result = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            editRhythmTip: { type: Type.STRING },
            transitions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  betweenBeats: { type: Type.STRING },
                  type: { type: Type.STRING },
                  inFrameInstructions: { type: Type.STRING },
                  outFrameInstructions: { type: Type.STRING },
                  resolveEditTip: { type: Type.STRING },
                  soundBridge: { type: Type.STRING },
                },
                required: [
                  'name',
                  'betweenBeats',
                  'type',
                  'inFrameInstructions',
                  'outFrameInstructions',
                  'resolveEditTip',
                  'soundBridge',
                ],
              },
            },
          },
          required: ['editRhythmTip', 'transitions'],
        },
      });

      return res.json({ result });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 7. Microphone Audio Transcription (multimodal Gemini transcription with fallback & Safari MP4 support)
  app.post('/api/audio/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType, ecoMode } = req.body ?? {};
      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.trim().length < 20) {
        return res.status(400).json({ error: 'Audio recording payload is empty or too short.' });
      }

      const safeMime = normalizeAudioMimeType(typeof mimeType === 'string' ? mimeType : '');
      const ai = getGenAIClient();

      const contents = {
        parts: [
          {
            inlineData: {
              mimeType: safeMime,
              data: audioBase64.trim(),
            },
          },
          {
            text: 'Transcribe the spoken words in this audio recording accurately into clean, natural plain text. Return ONLY the spoken transcript with no timestamps, speaker labels, or commentary. If there is no intelligible speech in the recording, return an empty string.',
          },
        ],
      };

      const transcribeResp = await ai.models.generateContent({
        model: TIER_3_UTILITY_MODEL,
        __aiTask: 'transcribe',
        contents,
      } as any);
      const transcriptText = (transcribeResp.text ?? '').trim();

      return res.json({
        transcript: transcriptText,
        model: TIER_3_UTILITY_MODEL,
      });
    } catch (err) {
      console.error('Audio transcription error:', err);
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 8. Soundtrack & SFX Cue Sheet Studio powered exclusively by Gemini 4 Hydrogen (free-tier JSON output)
  app.post('/api/music/generate', async (req, res) => {
    try {
      const { prompt, mode, reasoningLevel } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'Describe the mood, instruments, or tempo for your soundtrack blueprint.' });
      }

      const targetSec = mode === 'pro' ? 90 : 35;
      const schema = {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          mood: { type: Type.STRING },
          bpm: { type: Type.INTEGER },
          musicalKey: { type: Type.STRING },
          genreStyle: { type: Type.STRING },
          durationSeconds: { type: Type.INTEGER },
          instrumentLayers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          mixGuide: { type: Type.STRING },
          royaltyFreeSearchTerms: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          beatCues: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                timestamp: { type: Type.STRING },
                section: { type: Type.STRING },
                energyLevel: { type: Type.STRING },
                sfxLayer: { type: Type.STRING },
                editCue: { type: Type.STRING },
              },
              required: ['timestamp', 'section', 'energyLevel', 'sfxLayer', 'editCue'],
            },
          },
          synthChordMidi: {
            type: Type.ARRAY,
            items: {
              type: Type.ARRAY,
              items: { type: Type.INTEGER },
            },
          },
          productionNotes: { type: Type.STRING },
        },
        required: [
          'title',
          'mood',
          'bpm',
          'musicalKey',
          'genreStyle',
          'durationSeconds',
          'instrumentLayers',
          'mixGuide',
          'royaltyFreeSearchTerms',
          'beatCues',
          'synthChordMidi',
          'productionNotes',
        ],
      };

      const activeCreator = getActiveCreatorLabel();
      const blueprintPrompt = `You are a Short-Form Sound Designer & Music Supervisor for ${activeCreator.summary}.
Create a complete, immediately actionable Soundtrack & SFX Cue Sheet for a ${targetSec}-second Reel based on this creative brief:
"${prompt.trim().slice(0, 1800)}"

Return crisp JSON with:
- title: Short sonic cue title
- mood: 2-4 word sonic mood
- bpm: Realistic tempo (70 to 150)
- musicalKey: e.g. "D minor" or "A minor"
- genreStyle: Specific sub-genre & texture
- durationSeconds: ${targetSec}
- instrumentLayers: 4-5 distinct sonic elements (bass, perc, texture, motif)
- mixGuide: Practical LUFS / dB audio balance guide for voiceover vs music bed vs risers/hits
- royaltyFreeSearchTerms: 4 concrete search queries to find matching royalty-free stems (Artlist / Epidemic / Soundstripe)
- beatCues: 5-6 chronological timestamps from 0:00 to 0:${targetSec < 60 ? targetSec : '90'} detailing section, energyLevel, exact sfxLayer (riser, sub-drop, whoosh, room-tone), and editCue (cut rhythm / beat drop sync)
- synthChordMidi: 4 atmospheric 3-note MIDI chord triads (integers between 45 and 76) representing the harmonic progression for Web Audio chord auditioning
- productionNotes: Concise 2-sentence sound design summary`;

      const parsed = await generateStructuredJson({
        prompt: blueprintPrompt,
        responseSchema: schema,
        task: 'soundtrack',
        reasoningLevel: reasoningLevel ? normalizeReasoningLevel(reasoningLevel, 'LOW') : undefined,
      });

      const bpm = Math.max(65, Math.min(165, Number(parsed.bpm) || 110));
      const durationSeconds = Math.max(15, Math.min(180, Number(parsed.durationSeconds) || targetSec));
      const synthChordMidi = Array.isArray(parsed.synthChordMidi)
        ? (parsed.synthChordMidi as unknown[])
            .slice(0, 4)
            .map((chord) =>
              Array.isArray(chord)
                ? chord
                    .slice(0, 4)
                    .map((n) => Math.max(40, Math.min(84, Math.round(Number(n) || 60))))
                : [50, 57, 62]
            )
        : [
            [50, 57, 62],
            [48, 55, 60],
            [46, 53, 58],
            [45, 52, 57],
          ];

      return res.json({
        title: String(parsed.title || 'Darkroom Cinema Cue'),
        mood: String(parsed.mood || 'Moody Cinematic'),
        lyrics: String(parsed.productionNotes || ''),
        model: PRIMARY_MODEL,
        blueprint: {
          bpm,
          musicalKey: String(parsed.musicalKey || 'D minor'),
          genreStyle: String(parsed.genreStyle || 'Atmospheric Electronic Cinema'),
          durationSeconds,
          instrumentLayers: Array.isArray(parsed.instrumentLayers)
            ? parsed.instrumentLayers.map(String).slice(0, 6)
            : [],
          mixGuide: String(parsed.mixGuide || 'Dialogue -12dB, Music bed -24dB, SFX hits -16dB.'),
          royaltyFreeSearchTerms: Array.isArray(parsed.royaltyFreeSearchTerms)
            ? parsed.royaltyFreeSearchTerms.map(String).slice(0, 5)
            : [],
          beatCues: Array.isArray(parsed.beatCues) ? parsed.beatCues.slice(0, 8) : [],
          synthChordMidi,
        },
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 9. Viral Video Deep Analyzer — Chunked Upload & Background Job Engine (supports up to 2 GB .mp4/.mov/.webm)
  interface VideoAnalysisJob {
    jobId: string;
    fileName: string;
    mimeType: string;
    fileSize: number;
    originalFileSize?: number;
    totalChunks: number;
    receivedChunks: number;
    receivedBytes: number;
    targetSeconds: number;
    videoDurationSec?: number;
    detectedCutTimestamps?: number[];
    brandNotes: string;
    ecoMode?: boolean;
    reasoningLevel?: ReasoningLevel;
    highDetail?: boolean;
    forceRefresh?: boolean;
    videoHash?: string;
    creatorKeyPart?: string;
    voiceDnaVersion?: string;
    brainContext?: CreatorBrainContext;
    uiLanguage?: ReturnType<typeof getRequestUiLanguage>;
    byokApiKey?: string;
    deepReasoning?: boolean;
    tempPath: string;
    status: 'uploading' | 'uploading_to_ai' | 'processing_video' | 'analyzing' | 'completed' | 'failed';
    stageLabel: string;
    progressPercent: number;
    result?: Record<string, unknown>;
    error?: string;
    createdAt: number;
    updatedAt: number;
  }

  const JOB_ID_PATTERN = /^[a-f0-9-]{36}$/i;
  const videoJobs = new Map<string, VideoAnalysisJob>();

  const MIME_TO_EXT: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'video/mpeg': 'mpeg',
    'video/x-m4v': 'm4v',
  };

  // Prune finished/abandoned jobs older than 45 minutes
  setInterval(() => {
    const cutoff = Date.now() - 45 * 60 * 1000;
    for (const [id, job] of videoJobs.entries()) {
      if (job.updatedAt < cutoff) {
        fs.promises.unlink(job.tempPath).catch(() => {});
        videoJobs.delete(id);
      }
    }
  }, 10 * 60 * 1000).unref();

  const VIDEO_ANALYSIS_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      estimatedDuration: { type: Type.STRING },
      overallScoreWhyItWorked: { type: Type.STRING },
      blueprintSummary: {
        type: Type.OBJECT,
        properties: {
          totalDurationSec: { type: Type.NUMBER },
          totalCuts: { type: Type.INTEGER },
          averageShotLengthSec: { type: Type.NUMBER },
          hookCutsFirst3Sec: { type: Type.INTEGER },
          pacingStyle: { type: Type.STRING },
          visualStyle: { type: Type.STRING },
          audioPace: { type: Type.STRING },
        },
        required: [
          'totalDurationSec',
          'totalCuts',
          'averageShotLengthSec',
          'hookCutsFirst3Sec',
          'pacingStyle',
          'visualStyle',
          'audioPace',
        ],
      },
      critique: {
        type: Type.OBJECT,
        properties: {
          whatsWorking: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          whatsNotWorking: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          top3FixActions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['whatsWorking', 'whatsNotWorking', 'top3FixActions'],
      },
      scenes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sceneNumber: { type: Type.INTEGER },
            sceneTitle: { type: Type.STRING },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            durationSec: { type: Type.NUMBER },
            keyframeSec: { type: Type.NUMBER },
            shotSize: { type: Type.STRING },
            cameraAngle: { type: Type.STRING },
            lensAndDepth: { type: Type.STRING },
            cameraMovement: { type: Type.STRING },
            whatHappens: { type: Type.STRING },
            lightingAndColor: { type: Type.STRING },
            cutAndAudio: { type: Type.STRING },
            onScreenText: { type: Type.STRING, nullable: true },
            soloTip: { type: Type.STRING },
            setupGroup: { type: Type.STRING },
          },
          required: [
            'sceneNumber',
            'sceneTitle',
            'startSec',
            'endSec',
            'durationSec',
            'keyframeSec',
            'shotSize',
            'cameraAngle',
            'lensAndDepth',
            'cameraMovement',
            'whatHappens',
            'lightingAndColor',
            'cutAndAudio',
            'onScreenText',
            'soloTip',
            'setupGroup',
          ],
        },
      },
      hookDeconstruction: {
        type: Type.OBJECT,
        properties: {
          visualHook: { type: Type.STRING },
          spokenHook: { type: Type.STRING },
          onScreenTextStyle: { type: Type.STRING },
          audioAndSfxHook: { type: Type.STRING },
        },
        required: ['visualHook', 'spokenHook', 'onScreenTextStyle', 'audioAndSfxHook'],
      },
      pacingAndEditing: {
        type: Type.OBJECT,
        properties: {
          averageCutCadence: { type: Type.STRING },
          bRollRatio: { type: Type.STRING },
          cameraAndLighting: { type: Type.STRING },
          soundDesignAndMusic: { type: Type.STRING },
          retentionTriggers: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'averageCutCadence',
          'bRollRatio',
          'cameraAndLighting',
          'soundDesignAndMusic',
          'retentionTriggers',
        ],
      },
      brandAdaptationChecklist: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            elementFromVideo: { type: Type.STRING },
            howToApplyToRevencoFilm: { type: Type.STRING },
          },
          required: ['elementFromVideo', 'howToApplyToRevencoFilm'],
        },
      },
      adaptedIdeas: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            contrarianAngle: { type: Type.STRING },
            visualHookConcept: { type: Type.STRING },
            secretSauceTwist: { type: Type.STRING },
            whyOriginal: { type: Type.STRING },
            nextDayBridge: { type: Type.STRING },
            targetLength: { type: Type.STRING },
          },
          required: [
            'id',
            'title',
            'subtitle',
            'contrarianAngle',
            'visualHookConcept',
            'secretSauceTwist',
            'whyOriginal',
            'nextDayBridge',
            'targetLength',
          ],
        },
      },
    },
    required: [
      'summary',
      'estimatedDuration',
      'overallScoreWhyItWorked',
      'blueprintSummary',
      'critique',
      'scenes',
      'hookDeconstruction',
      'pacingAndEditing',
      'brandAdaptationChecklist',
      'adaptedIdeas',
    ],
  };

  async function computeFileSha256(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }

  async function runVideoAnalysisJob(job: VideoAnalysisJob): Promise<void> {
    let uploadedFileName: string | null = null;
    try {
      const activeRoutingProfile = resolveActiveAiRoutingProfile({
        byokApiKey: job.byokApiKey,
      });
      // Collision-proof persistent ai_cache keyed strictly by SHA-256 bytes + exact byte length + actualDurationSec + visual_blueprint_v2 + routingProfile (NEVER filename)
      const resolvedVideoHash =
        job.videoHash || (await computeFileSha256(job.tempPath).catch(() => ''));
      const cacheKey = resolvedVideoHash
        ? buildAiCacheHash({
            taskType: 'video-analyze',
            routingProfile: activeRoutingProfile,
            normalizedInput: {
              ...buildVisualBlueprintCacheKeyInput({
                videoHash: resolvedVideoHash,
                fileSizeBytes: job.originalFileSize || job.fileSize,
                actualDurationSec: job.videoDurationSec || 0,
                routingProfile: activeRoutingProfile,
                highDetail: Boolean(job.highDetail),
                targetSeconds: job.targetSeconds,
                brandNotes: job.brandNotes,
                creatorKey: job.creatorKeyPart || 'creator',
              }),
              uiLanguage: job.uiLanguage || 'en',
              outputLanguage: job.brainContext?.dna?.contentOutputLanguage || '',
            },
            promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
            voiceDnaVersion: job.voiceDnaVersion || 'vdna:off',
          })
        : '';

      if (cacheKey && !job.forceRefresh) {
        const cached = await getPersistentAiCache<Record<string, unknown>>(cacheKey);
        if (cached && cached.value) {
          recordAiRouterCacheHit({
            byokApiKey: job.byokApiKey,
            task: 'video-analyze',
            modelUsed: cached.modelUsed,
          });
          const normalizedCached = normalizeVisualBlueprintResult(
            {
              ...cached.value,
              fileName: job.fileName,
              cached: true,
              aiCalls: 0,
              videoHash: resolvedVideoHash,
            },
            job.videoDurationSec
          );
          const rawResult: Record<string, unknown> = {
            ...normalizedCached,
            routingProfile:
              (cached.value as Record<string, unknown>)?.routingProfile || activeRoutingProfile,
            modelUsed: (cached.value as Record<string, unknown>)?.modelUsed || cached.modelUsed,
          };
          job.result = job.brainContext
            ? applyBrainPolicyToJson(rawResult, job.brainContext, {
                skipKeys: VIDEO_ANALYZER_SKIP_KEYS,
              }).data
            : rawResult;
          job.status = 'completed';
          job.progressPercent = 100;
          job.stageLabel = 'Loaded from persistent AI cache (0 AI calls)';
          job.updatedAt = Date.now();
          return;
        }
      }

      const { provider: effectiveVideoProvider } = resolveEffectiveProviderAndKey({
        byokApiKey: job.byokApiKey,
      });

      let videoPart: Record<string, unknown>;
      if (effectiveVideoProvider === 'vertex_ai') {
        // Vertex AI compatibility guard: never use ai.files.upload; enforce <=14 MB binary / <19.2 MB base64 inline
        const stat = await fs.promises.stat(job.tempPath);
        const sizeCheck = validateVertexInlineMediaBytes(stat.size, 'video file');
        if (!sizeCheck.valid) {
          throw new Error(
            sizeCheck.error ||
              'Video exceeds Vertex AI 20 MB inline limit after base64 encoding. Compress it under 12 MB or switch AI Provider to AI Studio.'
          );
        }

        job.status = 'processing_video';
        job.progressPercent = 64;
        job.stageLabel = 'Preparing compressed video inline payload for Vertex AI...';
        job.updatedAt = Date.now();

        const fileBuffer = await fs.promises.readFile(job.tempPath);
        const encodedBase64 = fileBuffer.toString('base64');
        const encodedCheck = validateVertexInlineMediaBytes(
          stat.size,
          'video file',
          Buffer.byteLength(encodedBase64, 'utf8')
        );
        if (!encodedCheck.valid) {
          throw new Error(
            encodedCheck.error ||
              'Encoded video exceeds Vertex AI 20 MB inline payload ceiling. Compress it under 12 MB or switch AI Provider to AI Studio.'
          );
        }
        videoPart = {
          inlineData: {
            mimeType: job.mimeType,
            data: encodedBase64,
          },
        };
      } else {
        const ai = getRouterGenAIClient({
          provider: 'ai_studio',
          apiKey: job.byokApiKey || undefined,
        });

        job.status = 'uploading_to_ai';
        job.progressPercent = 42;
        job.stageLabel = 'Uploading video to Gemini multimodal engine...';
        job.updatedAt = Date.now();

        const uploaded = await ai.files.upload({
          file: job.tempPath,
          config: { mimeType: job.mimeType, displayName: job.fileName },
        });
        uploadedFileName = uploaded.name || null;

        job.status = 'processing_video';
        job.progressPercent = 54;
        job.stageLabel = 'Gemini is indexing frames, cuts & audio track...';
        job.updatedAt = Date.now();

        let fileInfo = uploaded;
        let polls = 0;
        while (fileInfo.state === 'PROCESSING' && polls < 150) {
          await new Promise((r) => setTimeout(r, 1500));
          if (!uploaded.name) break;
          fileInfo = await ai.files.get({ name: uploaded.name });
          polls++;
          job.progressPercent = Math.min(76, 54 + polls * 2);
          job.updatedAt = Date.now();
        }

        if (fileInfo.state === 'FAILED' || !fileInfo.uri) {
          throw new Error('Gemini could not process this video format. Try re-exporting as standard H.264 MP4 or MOV.');
        }

        videoPart = createPartFromUri(fileInfo.uri, fileInfo.mimeType || job.mimeType) as unknown as Record<string, unknown>;
      }

      const samplingStrategy = resolveVideoSamplingStrategy({
        durationSec: job.videoDurationSec,
        routingProfile: activeRoutingProfile,
        highDetail: Boolean(job.highDetail),
      });
      const videoPartWithSampling: Record<string, unknown> = {
        ...videoPart,
        videoMetadata: { fps: samplingStrategy.fps },
      };

      job.status = 'analyzing';
      job.progressPercent = 82;
      job.stageLabel = `Extracting cuts (${samplingStrategy.fps} fps) & anti-fluff Visual Blueprint...`;
      job.updatedAt = Date.now();

      const activeCreator = getActiveCreatorLabel();
      const exactDurLabel =
        typeof job.videoDurationSec === 'number' && job.videoDurationSec > 0
          ? Number(job.videoDurationSec.toFixed(1))
          : null;
      const detectedCuts = Array.isArray(job.detectedCutTimestamps)
        ? job.detectedCutTimestamps.filter((n) => Number.isFinite(n) && n > 0).slice(0, 48)
        : [];

      const hardDurationRule = exactDurLabel
        ? `HARD DURATION LOCK:
- This video is EXACTLY ${exactDurLabel} seconds long.
- Every scene MUST satisfy 0 <= startSec < endSec <= ${exactDurLabel}. NEVER invent scenes or timestamps past ${exactDurLabel}s.
- \`blueprintSummary.totalDurationSec\` MUST equal ${exactDurLabel}.`
        : `TIMELINE ACCURACY:
- Cover the exact start-to-end runtime of the video with strictly monotonic timestamps (0 <= startSec < endSec).`;

      const cutAnchorsBlock =
        detectedCuts.length > 0
          ? `CLIENT VISUAL CUT ANCHORS (pixel-diff spike scanner detected visual transitions near these seconds):
[${detectedCuts.map((t) => `${t.toFixed(2)}s`).join(', ')}]
- Inspect around EVERY anchor above AND between anchors. Do NOT merge distinct camera angles, jump cuts, lighting changes, or B-roll inserts.
- If a spike is just fast subject motion inside the same continuous shot, keep it as one scene; if it is a real cut or angle switch, split it cleanly at the exact cut second.`
          : `CUT PRECISION:
- Watch closely for fast cuts (even 0.4s–1.2s) and angle/lighting switches; NEVER merge distinct shots together.`;

      const jobLangDirective = buildAiLanguageDirective({
        uiLanguage: job.uiLanguage || 'en',
        contentLanguage: job.brainContext?.dna?.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });
      const brainBlock = job.brainContext ? `${compileBrainPromptBlock(job.brainContext)}\n\n` : '';
      const analysisPrompt = `${jobLangDirective}\n\n${brainBlock}You are a master cinematographer and commercial editor reverse-engineering a reference video into a crisp, zero-fluff Visual Blueprint for ${activeCreator.summary}.

CREATOR CONTEXT:
- Uploaded File: ${job.fileName}
- Target Duration for Adapted Videos: ~${job.targetSeconds} seconds
- Focus Notes: ${job.brandNotes || `Capture every visual cut, camera spec, and edit rhythm cleanly so the creator can recreate it solo.`}

${hardDurationRule}

${cutAnchorsBlock}

STRICT ANTI-FLUFF SCHEMA RULES (visual_blueprint_v2):
1. For EVERY scene in \`scenes\` (strict chronological order, covering every real cut from 0.0s to end):
   - \`sceneTitle\`: 2–4 words ONLY (e.g., "Dark Window Silhouette", "Whip-Pan to Desk", "Macro Coffee Pour").
   - \`startSec\`, \`endSec\`, \`durationSec\`, \`keyframeSec\`: exact floating-point seconds (\`keyframeSec\` = sharpest frame inside the shot).
   - \`shotSize\`: concise tag (e.g., "ECU", "Close-Up", "Medium", "Wide", "OTS", "POV").
   - \`cameraAngle\`: concise tag (e.g., "Eye-Level", "Low Angle", "High 45°", "Top-Down").
   - \`lensAndDepth\`: concise spec (e.g., "24mm Wide / Deep", "85mm f/1.4 Bokeh").
   - \`cameraMovement\`: concise tag (e.g., "Static Tripod", "Handheld Push-In", "Whip-Pan", "Gimbal Orbit").
   - \`whatHappens\`: MAX 10 words describing ONLY subject motion/action. NO lighting, lens, or fluff repetition.
   - \`lightingAndColor\`: MAX 8 words describing ONLY light direction, contrast, and color palette.
   - \`cutAndAudio\`: MAX 8 words describing ONLY cut trigger + SFX/music/voice cue.
   - \`onScreenText\`: EXACT quoted text visible on screen ONLY, or \`null\` if no text is visible (NEVER write "None" or prose commentary).
   - \`soloTip\`: 1 short practical sentence for shooting this shot solo.
   - \`setupGroup\`: strictly one of "Tripod / Locked", "Handheld / Gimbal", "Slider / Smooth Move", "Detail / Macro B-Roll", "POV / Top-Down".
2. \`blueprintSummary\`:
   - Accurate \`totalDurationSec\`, \`totalCuts\` (=== \`scenes.length\`), \`averageShotLengthSec\`, \`hookCutsFirst3Sec\` (count of scenes starting < 3.0s), \`pacingStyle\` (2–4 words).
   - \`visualStyle\`: crisp 1-line callout (MAX 12 words).
   - \`audioPace\`: crisp 1-line callout (MAX 12 words).
3. \`critique\`: punchy, specific bullets in \`whatsWorking\`, \`whatsNotWorking\`, and \`top3FixActions\`.
4. Also fill concise \`summary\` (1 sentence), \`estimatedDuration\`, \`overallScoreWhyItWorked\`, \`hookDeconstruction\`, \`pacingAndEditing\`, \`brandAdaptationChecklist\` (4–5 items), and 3 original \`adaptedIdeas\` (~${job.targetSeconds}s).`;

      const validateVideoBlueprintPayload = (cand: unknown) => {
        if (!cand || typeof cand !== 'object' || Array.isArray(cand)) {
          return { ok: false, errors: ['Video analysis root must be an object.'] };
        }
        const obj = cand as Record<string, any>;
        const check = validateVisualBlueprintTimestamps(obj, job.videoDurationSec);
        if (!check.ok) {
          return { ok: false, errors: [check.reason || 'Invalid scene timestamps.'] };
        }
        return { ok: true };
      };

      const runAnalyzeWithVideoPart = async (partPayload: Record<string, unknown>) =>
        safeStructuredCall<Record<string, unknown>>({
          task: 'video-analyze',
          byokApiKey: job.byokApiKey,
          deepReasoning: job.deepReasoning,
          highDetailVideo: samplingStrategy.mediaResolution === 'MEDIA_RESOLUTION_HIGH',
          contents: [partPayload, { text: analysisPrompt }],
          responseSchema: VIDEO_ANALYSIS_RESPONSE_SCHEMA,
          throwOnQuotaOrAuthError: true,
          validate: validateVideoBlueprintPayload,
          buildFallback: (reason) => {
            const fallbackEnd =
              typeof job.videoDurationSec === 'number' && job.videoDurationSec > 0.5
                ? Number(Math.min(3, job.videoDurationSec).toFixed(1))
                : 3;
            return {
              summary: `Fallback Visual Blueprint generated (${job.fileName}). Click Re-run fresh to retry.`,
              estimatedDuration: `${exactDurLabel ?? job.targetSeconds}s`,
              overallScoreWhyItWorked: 'Structured fallback active so your session never crashes.',
              blueprintSummary: {
                totalDurationSec: exactDurLabel ?? fallbackEnd,
                totalCuts: 1,
                averageShotLengthSec: fallbackEnd,
                hookCutsFirst3Sec: 1,
                pacingStyle: 'Fallback Snapshot',
                visualStyle: 'Retry analysis for full lighting breakdown.',
                audioPace: 'Retry analysis for full audio pacing.',
              },
              scenes: [
                {
                  sceneNumber: 1,
                  sceneTitle: 'Opening Hook Frame',
                  startSec: 0,
                  endSec: fallbackEnd,
                  durationSec: fallbackEnd,
                  keyframeSec: Number((fallbackEnd * 0.45).toFixed(2)),
                  shotSize: 'Medium',
                  cameraAngle: 'Eye-Level',
                  lensAndDepth: '24mm Wide / Deep',
                  cameraMovement: 'Static Tripod',
                  whatHappens: 'Opening visual hook frame',
                  lightingAndColor: 'High-contrast key light',
                  cutAndAudio: 'Hard cut on beat drop',
                  onScreenText: null,
                  soloTip: 'Lock tripod at eye level.',
                  setupGroup: 'Tripod / Locked',
                },
              ],
              _structuredFallback: true,
              _failureReason: reason,
              _retryable: true,
            };
          },
        });

      const isVideoMetadata400 = (err: unknown): boolean => {
        const errInfo = extractUpstreamErrorInfo(err);
        return (
          errInfo.statusCode === 400 &&
          /videoMetadata|video_metadata|fps|INVALID_ARGUMENT/i.test(
            `${errInfo.rawMessage} ${errInfo.cleanSummary}`
          )
        );
      };

      let safeVideoRes;
      try {
        safeVideoRes = await runAnalyzeWithVideoPart(videoPartWithSampling);
      } catch (samplingErr) {
        if (isVideoMetadata400(samplingErr)) {
          if (samplingStrategy.fps === 3) {
            console.warn(
              '[video-analyze] 3fps rejected with 400; falling back to 2fps then default sampling.'
            );
            try {
              safeVideoRes = await runAnalyzeWithVideoPart({
                ...videoPart,
                videoMetadata: { fps: 2 },
              });
            } catch (fps2Err) {
              if (isVideoMetadata400(fps2Err)) {
                console.warn('[video-analyze] 2fps rejected with 400; retrying without videoMetadata.');
                safeVideoRes = await runAnalyzeWithVideoPart(videoPart);
              } else {
                throw fps2Err;
              }
            }
          } else {
            console.warn('[video-analyze] Retrying without videoMetadata fps hint after 400 notice.');
            safeVideoRes = await runAnalyzeWithVideoPart(videoPart);
          }
        } else {
          throw samplingErr;
        }
      }

      const parsed = safeVideoRes.data;
      const normalized = normalizeVisualBlueprintResult(
        {
          ...parsed,
          id: `vid-${Date.now()}`,
          fileName: job.fileName,
          analyzedAt: new Date().toISOString(),
          cached: false,
          aiCalls: 1,
          videoHash: resolvedVideoHash,
          videoDurationSec: job.videoDurationSec || undefined,
          mediaResolution: samplingStrategy.mediaResolution,
        },
        job.videoDurationSec
      );

      const rawFinalResult: Record<string, unknown> = {
        ...normalized,
        analysisMode: 'full-video',
        extractedFrameCount: Math.max((normalized.scenes || []).length, 1),
        hasTranscript: true,
        routingProfile: safeVideoRes.routingProfile,
        modelUsed: safeVideoRes.modelUsed,
        ...(safeVideoRes.usedFallback
          ? {
              _structuredFallback: true,
              _failureReason: safeVideoRes.failureReason,
              _retryable: true,
            }
          : {}),
      };

      const finalResult: Record<string, unknown> = job.brainContext
        ? applyBrainPolicyToJson(rawFinalResult, job.brainContext, {
            skipKeys: VIDEO_ANALYZER_SKIP_KEYS,
          }).data
        : rawFinalResult;

      if (cacheKey && !safeVideoRes.usedFallback) {
        await setPersistentAiCache({
          cacheKey,
          taskType: 'video-analyze',
          modelUsed: safeVideoRes.modelUsed,
          promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
          voiceDnaVersion: job.voiceDnaVersion || 'vdna:off',
          value: finalResult,
          ttlMs: 7 * 24 * 60 * 60 * 1000, // 7 days for video breakdowns
        });
      }

      job.result = finalResult;
      job.status = 'completed';
      job.progressPercent = 100;
      job.stageLabel = 'Analysis complete';
      job.updatedAt = Date.now();
      void persistVideoJobSnapshot(job);
    } catch (err) {
      const { message } = formatErrorMessage(err);
      job.status = 'failed';
      job.error = message;
      job.stageLabel = 'Analysis failed';
      job.updatedAt = Date.now();
      void persistVideoJobSnapshot(job);
    } finally {
      fs.promises.unlink(job.tempPath).catch(() => {});
      if (uploadedFileName) {
        try {
          const studioCleanupClient = getRouterGenAIClient({
            provider: 'ai_studio',
            apiKey: job.byokApiKey || undefined,
          });
          await studioCleanupClient.files.delete({ name: uploadedFileName });
        } catch {
          // ignore Gemini Files cleanup failure
        }
      }
    }
  }

  // 9a. Initialize a chunked upload & background analysis job
  app.post('/api/video/jobs/init', async (req, res) => {
    try {
      const {
        fileName,
        mimeType,
        fileSize,
        originalFileSize,
        totalChunks,
        targetDurationSeconds,
        videoDurationSeconds,
        detectedCutTimestamps,
        brandNotes,
        ecoMode,
        videoHash,
        highDetail,
        forceRefresh,
      } = req.body ?? {};
      const safeName = typeof fileName === 'string' && fileName.trim() ? fileName.trim().slice(0, 140) : 'reference-video.mp4';
      const resolvedMime = inferVideoMimeType(safeName, typeof mimeType === 'string' ? mimeType : '');
      if (!resolvedMime || !ALLOWED_VIDEO_MIMES.has(resolvedMime)) {
        return res.status(400).json({ error: 'Unsupported video format. Please upload an MP4, MOV, M4V, or WebM video.' });
      }

      const sizeNum = Number(fileSize);
      if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > MAX_VIDEO_UPLOAD_BYTES) {
        return res.status(400).json({
          error: `Video size must be between 1 byte and ${formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES)}.`,
        });
      }
      const origSizeNum = Number(originalFileSize);
      const safeOriginalFileSize =
        Number.isFinite(origSizeNum) && origSizeNum > 0 && origSizeNum <= MAX_VIDEO_UPLOAD_BYTES * 2
          ? Math.round(origSizeNum)
          : sizeNum;

      const expectedChunks = Math.ceil(sizeNum / VIDEO_UPLOAD_CHUNK_BYTES);
      const requestedChunks = Number(totalChunks);
      const chunkCount = Math.max(
        1,
        Math.min(
          MAX_VIDEO_UPLOAD_CHUNKS,
          Math.round(Number.isFinite(requestedChunks) && requestedChunks > 0 ? requestedChunks : expectedChunks)
        )
      );
      if (chunkCount !== expectedChunks) {
        return res.status(400).json({
          error: `Chunk count mismatch (${chunkCount} provided, expected ${expectedChunks}).`,
        });
      }
      const targetSec = Math.max(15, Math.min(300, Math.round(Number(targetDurationSeconds) || 40)));
      const parsedVideoDurationSec = Number(videoDurationSeconds);
      const safeVideoDurationSec =
        Number.isFinite(parsedVideoDurationSec) && parsedVideoDurationSec > 0
          ? Number(Math.min(1800, parsedVideoDurationSec).toFixed(1))
          : undefined;
      const safeDetectedCuts = Array.isArray(detectedCutTimestamps)
        ? Array.from(
            new Set(
              detectedCutTimestamps
                .map((v: unknown) => Number(v))
                .filter(
                  (n: number) =>
                    Number.isFinite(n) &&
                    n > 0 &&
                    (safeVideoDurationSec ? n < safeVideoDurationSec : n < 1800)
                )
                .map((n: number) => Number(n.toFixed(2)))
            )
          )
            .sort((a, b) => a - b)
            .slice(0, 50)
        : undefined;
      const safeNotes = typeof brandNotes === 'string' ? brandNotes.trim().slice(0, 1500) : '';
      const cleanVideoHash =
        typeof videoHash === 'string' && /^[a-f0-9]{32,128}$/i.test(videoHash.trim())
          ? videoHash.trim().toLowerCase()
          : '';
      const isHighDetail = Boolean(highDetail);
      const routerCtx = getActiveAiRouterContext();
      const isForceRefresh = Boolean(forceRefresh || routerCtx.forceRefresh);
      const activeRoutingProfile = resolveActiveAiRoutingProfile({
        byokApiKey: routerCtx.byokApiKey,
      });
      const activeCreator = getActiveCreatorLabel();
      const initIdentity = resolveBrainRequestIdentity(req);
      const initBrainContext = await buildBrainContext({
        userId: initIdentity.userId,
        profileId: initIdentity.profileId,
        taskType: 'video_analyzer',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: safeNotes || safeName,
      });
      const creatorKeyWithProfile = `${activeCreator.cacheKeyPart}:${initIdentity.profileId}`;
      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';

      const jobInitUiLang = getRequestUiLanguage(req);
      if (cleanVideoHash && !isForceRefresh) {
        const preUploadCacheKey = buildAiCacheHash({
          taskType: 'video-analyze',
          routingProfile: activeRoutingProfile,
          normalizedInput: {
            ...buildVisualBlueprintCacheKeyInput({
              videoHash: cleanVideoHash,
              fileSizeBytes: safeOriginalFileSize,
              actualDurationSec: safeVideoDurationSec || 0,
              routingProfile: activeRoutingProfile,
              highDetail: isHighDetail,
              targetSeconds: targetSec,
              brandNotes: safeNotes,
              creatorKey: creatorKeyWithProfile,
            }),
            uiLanguage: jobInitUiLang,
            outputLanguage: initBrainContext.dna.contentOutputLanguage || 'en',
          },
          promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
          voiceDnaVersion,
        });
        const cached = await getPersistentAiCache<Record<string, unknown>>(preUploadCacheKey);
        if (cached && cached.value) {
          recordAiRouterCacheHit({
            byokApiKey: routerCtx.byokApiKey,
            task: 'video-analyze',
            modelUsed: cached.modelUsed,
          });
          const cachedJobId = crypto.randomUUID();
          const normalizedCached = normalizeVisualBlueprintResult(
            {
              ...cached.value,
              fileName: safeName,
              cached: true,
              aiCalls: 0,
              videoHash: cleanVideoHash,
            },
            safeVideoDurationSec
          );
          const completedResult: Record<string, unknown> = applyBrainPolicyToJson(
            {
              ...normalizedCached,
              routingProfile:
                (cached.value as Record<string, unknown>)?.routingProfile || activeRoutingProfile,
              modelUsed: (cached.value as Record<string, unknown>)?.modelUsed || cached.modelUsed,
            },
            initBrainContext,
            { skipKeys: VIDEO_ANALYZER_SKIP_KEYS }
          ).data;
          videoJobs.set(cachedJobId, {
            jobId: cachedJobId,
            fileName: safeName,
            mimeType: resolvedMime,
            fileSize: sizeNum,
            originalFileSize: safeOriginalFileSize,
            totalChunks: chunkCount,
            receivedChunks: chunkCount,
            receivedBytes: sizeNum,
            targetSeconds: targetSec,
            videoDurationSec: safeVideoDurationSec,
            detectedCutTimestamps: safeDetectedCuts,
            brandNotes: safeNotes,
            highDetail: isHighDetail,
            forceRefresh: false,
            videoHash: cleanVideoHash,
            creatorKeyPart: creatorKeyWithProfile,
            brainContext: initBrainContext,
            tempPath: path.join(os.tmpdir(), `youtumax-video-cached-${cachedJobId}.mp4`),
            status: 'completed',
            stageLabel: 'Loaded from persistent AI cache (0 AI calls)',
            progressPercent: 100,
            result: completedResult,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
          return res.json({
            jobId: cachedJobId,
            chunkSize: VIDEO_UPLOAD_CHUNK_BYTES,
            maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
            status: 'completed',
            cached: true,
            aiCalls: 0,
            result: completedResult,
          });
        }
      }

      const jobId = crypto.randomUUID();
      const ext = MIME_TO_EXT[resolvedMime] || 'mp4';
      const tempPath = path.join(os.tmpdir(), `youtumax-video-${jobId}.${ext}`);
      await fs.promises.writeFile(tempPath, Buffer.alloc(0));

      const job: VideoAnalysisJob = {
        jobId,
        fileName: safeName,
        mimeType: resolvedMime,
        fileSize: sizeNum,
        originalFileSize: safeOriginalFileSize,
        totalChunks: chunkCount,
        receivedChunks: 0,
        receivedBytes: 0,
        targetSeconds: targetSec,
        videoDurationSec: safeVideoDurationSec,
        detectedCutTimestamps: safeDetectedCuts,
        brandNotes: safeNotes,
        ecoMode: Boolean(ecoMode),
        highDetail: isHighDetail,
        forceRefresh: isForceRefresh,
        videoHash: cleanVideoHash || undefined,
        creatorKeyPart: creatorKeyWithProfile,
        voiceDnaVersion,
        uiLanguage: jobInitUiLang,
        brainContext: initBrainContext,
        byokApiKey: routerCtx.byokApiKey,
        deepReasoning: routerCtx.deepReasoning,
        tempPath,
        status: 'uploading',
        stageLabel: `Uploading video chunks (0/${chunkCount} · 0 B / ${formatFileSizeLabel(sizeNum)})...`,
        progressPercent: 2,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      videoJobs.set(jobId, job);

      return res.json({
        jobId,
        chunkSize: VIDEO_UPLOAD_CHUNK_BYTES,
        maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
        status: job.status,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 9b. Append a single <=4MB binary chunk directly to the job's temp file (idempotent on network retries)
  app.post(
    '/api/video/jobs/:jobId/chunk',
    express.raw({
      type: ['application/octet-stream', 'video/mp4', 'video/quicktime', 'video/webm', 'video/mpeg', 'video/x-m4v'],
      limit: '8mb',
    }),
    async (req, res) => {
      try {
        const { jobId } = req.params;
        if (!JOB_ID_PATTERN.test(jobId)) {
          return res.status(400).json({ error: 'Invalid upload job ID.' });
        }
        const job = videoJobs.get(jobId);
        if (!job) {
          return res.status(404).json({ error: 'Upload session expired or not found. Please start again.' });
        }
        if (job.status !== 'uploading') {
          return res.status(409).json({ error: 'This upload session is no longer accepting chunks.' });
        }

        const chunkBuffer = req.body;
        if (!Buffer.isBuffer(chunkBuffer) || chunkBuffer.length === 0) {
          return res.status(400).json({ error: 'Empty video chunk received.' });
        }
        if (chunkBuffer.length > VIDEO_UPLOAD_CHUNK_BYTES + 1024) {
          return res.status(413).json({ error: 'Upload chunk exceeded 4 MB chunk limit.' });
        }

        const chunkIndex = Number(req.headers['x-chunk-index']);
        const chunkEndHeader = Number(req.headers['x-chunk-end']);
        if (
          Number.isInteger(chunkIndex) &&
          chunkIndex === job.receivedChunks - 1 &&
          Number.isFinite(chunkEndHeader) &&
          chunkEndHeader === job.receivedBytes
        ) {
          return res.json({
            ok: true,
            receivedChunks: job.receivedChunks,
            totalChunks: job.totalChunks,
            progressPercent: job.progressPercent,
          });
        }

        if (!Number.isInteger(chunkIndex) || chunkIndex !== job.receivedChunks) {
          return res.status(400).json({ error: `Out-of-order chunk received (expected ${job.receivedChunks}).` });
        }
        if (
          job.receivedBytes + chunkBuffer.length > MAX_VIDEO_UPLOAD_BYTES + 1024 ||
          job.receivedBytes + chunkBuffer.length > job.fileSize + 1024
        ) {
          return res.status(413).json({
            error: `Uploaded video exceeded maximum allowed file size (${formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES)}).`,
          });
        }

        await fs.promises.appendFile(job.tempPath, chunkBuffer);
        job.receivedChunks += 1;
        job.receivedBytes += chunkBuffer.length;
        job.progressPercent = Math.min(38, Math.max(4, Math.round((job.receivedChunks / job.totalChunks) * 38)));
        job.stageLabel = `Uploading video chunks (${job.receivedChunks}/${job.totalChunks} · ${formatFileSizeLabel(job.receivedBytes)} / ${formatFileSizeLabel(job.fileSize)})...`;
        job.updatedAt = Date.now();

        return res.json({
          ok: true,
          receivedChunks: job.receivedChunks,
          totalChunks: job.totalChunks,
          progressPercent: job.progressPercent,
        });
      } catch (err) {
        const { status, message } = formatErrorMessage(err);
        return res.status(status).json({ error: message });
      }
    }
  );

  const VIDEO_JOB_STATUS_CACHE_TTL_MS = 45 * 60 * 1000;
  const persistVideoJobSnapshot = async (job: VideoAnalysisJob) => {
    try {
      await setPersistentAiCache({
        cacheKey: `__video_job_status:${job.jobId}`,
        taskType: 'video-job-status',
        modelUsed: 'system',
        promptVersion: 'v1',
        voiceDnaVersion: 'job',
        value: {
          jobId: job.jobId,
          fileName: job.fileName,
          status: job.status,
          stageLabel: job.stageLabel,
          progressPercent: job.progressPercent,
          result: job.result,
          error: job.error,
        },
        ttlMs: VIDEO_JOB_STATUS_CACHE_TTL_MS,
      });
    } catch {
      // non-fatal
    }
  };

  // 9c. Start asynchronous background Gemini analysis once all chunks have arrived
  app.post('/api/video/jobs/:jobId/start', (req, res) => {
    const { jobId } = req.params;
    if (!JOB_ID_PATTERN.test(jobId)) {
      return res.status(400).json({ error: 'Invalid analysis job ID.' });
    }
    const job = videoJobs.get(jobId);
    if (!job) {
      return res.status(404).json({ error: 'Upload session not found. Please upload your video again.' });
    }
    if (job.status !== 'uploading') {
      return res.status(202).json({
        jobId: job.jobId,
        fileName: job.fileName,
        status: job.status,
        stageLabel: job.stageLabel,
        progressPercent: job.progressPercent,
      });
    }
    if (job.receivedChunks < job.totalChunks) {
      return res.status(400).json({
        error: `Upload incomplete (${job.receivedChunks}/${job.totalChunks} chunks received).`,
      });
    }

    job.reasoningLevel = getRequestReasoningLevel();
    job.status = 'uploading_to_ai';
    job.progressPercent = 40;
    job.stageLabel = 'Starting background multimodal analysis...';
    job.updatedAt = Date.now();
    void persistVideoJobSnapshot(job);

    void runVideoAnalysisJob(job);

    return res.status(202).json({
      jobId: job.jobId,
      fileName: job.fileName,
      status: job.status,
      stageLabel: job.stageLabel,
      progressPercent: job.progressPercent,
    });
  });

  // 9d. Poll background video analysis status & fetch completed breakdown (with database multi-instance fallback)
  app.get('/api/video/jobs/:jobId', async (req, res) => {
    const { jobId } = req.params;
    if (!JOB_ID_PATTERN.test(jobId)) {
      return res.status(400).json({ error: 'Invalid job ID.' });
    }
    const job = videoJobs.get(jobId);
    if (job) {
      return res.json({
        jobId: job.jobId,
        fileName: job.fileName,
        status: job.status,
        stageLabel: job.stageLabel,
        progressPercent: job.progressPercent,
        result: job.result,
        error: job.error,
      });
    }
    try {
      const persisted = await getPersistentAiCache<{
        jobId?: string;
        fileName?: string;
        status?: VideoAnalysisJob['status'];
        stageLabel?: string;
        progressPercent?: number;
        result?: Record<string, unknown>;
        error?: string;
      }>(`__video_job_status:${jobId}`);
      if (persisted?.value?.jobId) {
        return res.json(persisted.value);
      }
    } catch {
      // fall through to 404
    }
    return res.status(404).json({ error: 'Analysis session expired. Please upload your video again.' });
  });

  // 9e. Video Analyzer Directly From Link (uses the official Bright Data Instagram Scraper API pipeline for Instagram Reels!)
  app.post('/api/video/analyze-url', async (req, res) => {
    try {
      const { url, targetDurationSeconds, brandNotes, ecoMode } = req.body ?? {};
      const rawUrl = typeof url === 'string' ? url.trim() : '';
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json({ error: 'Paste a valid Instagram Reel, TikTok, or YouTube URL.' });
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ error: 'Invalid URL format.' });
      }
      const platform = detectVideoPlatformFromUrl(rawUrl);
      const isInstagram = platform === 'instagram';
      const isTikTok = platform === 'tiktok';
      const isYouTube = platform === 'youtube';
      if (platform === 'other') {
        return res.status(400).json({
          error: 'Only public Instagram Reel/Post, TikTok, or YouTube links are supported.',
        });
      }

      const targetSec = Math.max(15, Math.min(300, Math.round(Number(targetDurationSeconds) || 40)));
      const safeNotes = typeof brandNotes === 'string' ? brandNotes.trim().slice(0, 1500) : '';

      let shortcode: string | null = null;
      let canonicalUrl = rawUrl;
      let creatorHandle = '';
      let title = '';
      let caption = '';
      let extractedTranscript = '';
      let durationLabel = '';
      let views: number | null = null;
      let viewsUpdatedAt: string | null = null;
      let likeCount = 0;
      let commentCount = 0;
      let rawVideoUrl = '';
      let videoPreviewUrl = '';
      let thumbnailUrl = '';
      let rawThumbnailUrl = '';

      if (isInstagram) {
        const extracted = extractInstagramShortcode(rawUrl);
        if (!extracted) {
          return res.status(400).json({
            error: 'Paste a specific Instagram Reel or Post URL (/reel/{shortcode}/ or /p/{shortcode}/).',
          });
        }
        shortcode = extracted.shortcode;
        canonicalUrl = extracted.canonicalUrl;

        const { bucketUid } = await resolveEnrichmentBucket(req);
        // Single-URL Bright Data enrichment (/scrape with 202 async fallback, 24h cached cooldown)
        const [enrichedRec, publicMeta] = await Promise.all([
          enrichInstagramLinkImmediately({
            bucketUid,
            urlOrShortcode: rawUrl,
          }).catch(() => null),
          fetchRealInstagramPostMetadata(rawUrl, false).catch(() => null),
        ]);

        views =
          typeof enrichedRec?.views === 'number' && enrichedRec.views > 0
            ? enrichedRec.views
            : null;
        viewsUpdatedAt = enrichedRec?.views_updated_at || enrichedRec?.viewsFetchedAt || null;
        creatorHandle =
          enrichedRec?.username
            ? `@${enrichedRec.username}`
            : publicMeta?.creatorHandle || '';
        title =
          (enrichedRec?.title && !enrichedRec.title.startsWith('Reel ')
            ? enrichedRec.title
            : publicMeta?.title) ||
          enrichedRec?.title ||
          `Instagram Reel ${shortcode}`;
        caption = enrichedRec?.caption || publicMeta?.caption || '';
        durationLabel = enrichedRec?.durationLabel || publicMeta?.durationLabel || '0:30';
        likeCount = Math.max(enrichedRec?.likeCount || 0, publicMeta?.likeCount || 0);
        commentCount = Math.max(enrichedRec?.commentCount || 0, publicMeta?.commentCount || 0);
        canonicalUrl = publicMeta?.canonicalUrl || enrichedRec?.url || canonicalUrl;

        const candidateRawVideo =
          (enrichedRec?.videoUrl && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(enrichedRec.videoUrl)
            ? enrichedRec.videoUrl
            : '') ||
          (publicMeta?.rawVideoUrl && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(publicMeta.rawVideoUrl)
            ? publicMeta.rawVideoUrl
            : '');
        rawVideoUrl = candidateRawVideo;
        videoPreviewUrl =
          publicMeta?.videoProxyUrl ||
          (candidateRawVideo ? `/api/board/video-proxy?url=${encodeURIComponent(candidateRawVideo)}` : '');

        rawThumbnailUrl =
          (enrichedRec?.thumbnailUrl && /^https:\/\//i.test(enrichedRec.thumbnailUrl)
            ? enrichedRec.thumbnailUrl
            : '') ||
          publicMeta?.rawThumbnailUrl ||
          '';
        thumbnailUrl =
          publicMeta?.thumbnailProxyUrl ||
          (rawThumbnailUrl && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(rawThumbnailUrl)
            ? `/api/board/image-proxy?url=${encodeURIComponent(rawThumbnailUrl)}`
            : rawThumbnailUrl);
      } else if (isTikTok) {
        const ttMeta = await fetchRealTikTokVideoMetadata(rawUrl).catch(() => null);
        if (ttMeta) {
          canonicalUrl = ttMeta.canonicalUrl;
          creatorHandle = ttMeta.creatorHandle;
          title = ttMeta.title;
          caption = ttMeta.caption;
          durationLabel = ttMeta.durationLabel || '';
          thumbnailUrl = ttMeta.thumbnailProxyUrl || ttMeta.rawThumbnailUrl;
          rawThumbnailUrl = ttMeta.rawThumbnailUrl;
        }
      } else if (isYouTube) {
        const ytVideoId = extractYouTubeVideoId(rawUrl);
        const ytResolved = await resolvePublicVideoUrlAndPoster(rawUrl).catch(() => ({
          resolvedUrl: rawUrl,
          thumbnailUrl: undefined,
        }));
        canonicalUrl = ytVideoId
          ? `https://www.youtube.com/watch?v=${ytVideoId}`
          : ytResolved.resolvedUrl || rawUrl;
        thumbnailUrl = ytResolved.thumbnailUrl || (ytVideoId ? `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg` : '');
        rawThumbnailUrl = thumbnailUrl;

        // Fetch public YouTube oEmbed for accurate title & channel name
        try {
          const oembedResp = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
            { signal: AbortSignal.timeout(6000) }
          );
          if (oembedResp.ok) {
            const oembedData = (await oembedResp.json()) as {
              title?: string;
              author_name?: string;
              thumbnail_url?: string;
            };
            if (oembedData.title) title = String(oembedData.title).trim();
            if (oembedData.author_name) creatorHandle = String(oembedData.author_name).trim();
            if (!thumbnailUrl && oembedData.thumbnail_url) {
              thumbnailUrl = String(oembedData.thumbnail_url).trim();
              rawThumbnailUrl = thumbnailUrl;
            }
          }
        } catch {
          // continue without oEmbed
        }

        // Attempt SSRF-safe public YouTube captions extraction (strictly allowlisted YouTube hosts)
        if (ytVideoId) {
          try {
            const watchResp = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(ytVideoId)}`, {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9',
              },
              signal: AbortSignal.timeout(8000),
            });
            if (watchResp.ok) {
              const watchHtml = await watchResp.text();
              const tracksMatch = watchHtml.match(/"captionTracks"\s*:\s*(\[\{[\s\S]*?\}\])/);
              if (tracksMatch?.[1]) {
                const parsedTracks = JSON.parse(tracksMatch[1]) as Array<{
                  baseUrl?: string;
                  languageCode?: string;
                }>;
                const preferredTrack =
                  parsedTracks.find((t) => String(t.languageCode || '').toLowerCase().startsWith('en')) ||
                  parsedTracks[0];
                const rawCaptionUrl = String(preferredTrack?.baseUrl || '').trim();
                if (rawCaptionUrl) {
                  const parsedCapUrl = new URL(rawCaptionUrl);
                  const capHost = parsedCapUrl.hostname.toLowerCase();
                  if (
                    parsedCapUrl.protocol === 'https:' &&
                    (capHost === 'youtube.com' ||
                      capHost.endsWith('.youtube.com') ||
                      capHost.endsWith('.googlevideo.com'))
                  ) {
                    const capResp = await fetch(parsedCapUrl.toString(), {
                      signal: AbortSignal.timeout(6000),
                    });
                    if (capResp.ok) {
                      const capXml = await capResp.text();
                      const lines = Array.from(capXml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi))
                        .map((m) =>
                          String(m[1] || '')
                            .replace(/&amp;/g, '&')
                            .replace(/&lt;/g, '<')
                            .replace(/&gt;/g, '>')
                            .replace(/&#39;/g, "'")
                            .replace(/&quot;/g, '"')
                            .replace(/<[^>]+>/g, ' ')
                            .replace(/\s+/g, ' ')
                            .trim()
                        )
                        .filter(Boolean);
                      extractedTranscript = lines.join(' ').slice(0, 6000);
                    }
                  }
                }
              }
            }
          } catch {
            // public captions unavailable; handled cleanly by anti-fabrication gate below
          }
        }

        if (!title) {
          title = `YouTube Reference (${ytVideoId || parsedUrl.pathname.replace(/^\//, '')})`;
        }
      }

      const linkMetadata = {
        platform,
        shortcode,
        canonicalUrl,
        creatorHandle,
        title,
        caption: caption.slice(0, 800),
        views,
        views_updated_at: viewsUpdatedAt,
        likeCount,
        commentCount,
        durationLabel,
        thumbnailUrl,
        videoPreviewUrl,
      };

      // Download the allowlisted Instagram CDN MP4 directly on our server (max 45MB) for full Gemini multimodal breakdown
      if (rawVideoUrl && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(rawVideoUrl)) {
        try {
          const directResp = await fetch(rawVideoUrl, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
              Referer: 'https://www.instagram.com/',
            },
            signal: AbortSignal.timeout(20_000),
          });
          const contentType = (directResp.headers.get('content-type') || '').toLowerCase();
          const contentLen = Number(directResp.headers.get('content-length') || 0);
          if (
            directResp.ok &&
            (contentType.includes('video/') || contentType.includes('application/octet-stream')) &&
            (!contentLen || contentLen <= 45 * 1024 * 1024)
          ) {
            const arrayBuf = await directResp.arrayBuffer();
            if (arrayBuf.byteLength > 16_384 && arrayBuf.byteLength <= 45 * 1024 * 1024) {
              const jobId = crypto.randomUUID();
              const tempPath = path.join(os.tmpdir(), `youtumax-link-${jobId}.mp4`);
              await fs.promises.writeFile(tempPath, Buffer.from(arrayBuf));
              const contextPrefix = [
                `Reference Link: ${canonicalUrl}`,
                creatorHandle ? `Creator: ${creatorHandle}` : '',
                views !== null ? `Verified Reel Views: ${views.toLocaleString()}` : '',
                likeCount > 0 ? `Likes: ${likeCount.toLocaleString()}` : '',
                commentCount > 0 ? `Comments: ${commentCount.toLocaleString()}` : '',
                caption ? `Original Caption: ${caption.slice(0, 500)}` : '',
              ]
                .filter(Boolean)
                .join(' | ');
              const urlJobIdentity = resolveBrainRequestIdentity(req);
              const urlJobCreator = getActiveCreatorLabel();
              const urlJobBrainContext = await buildBrainContext({
                userId: urlJobIdentity.userId,
                profileId: urlJobIdentity.profileId,
                taskType: 'video_analyzer',
                creatorDna: buildBrainDnaInputFromRequest(req),
                goalHint: safeNotes || title || canonicalUrl,
              });
              const job: VideoAnalysisJob = {
                jobId,
                fileName: `${title || `instagram-${shortcode}`}.mp4`.slice(0, 140),
                mimeType: 'video/mp4',
                fileSize: arrayBuf.byteLength,
                totalChunks: 1,
                receivedChunks: 1,
                receivedBytes: arrayBuf.byteLength,
                targetSeconds: targetSec,
                brandNotes: [contextPrefix, safeNotes].filter(Boolean).join('\n'),
                ecoMode: Boolean(ecoMode),
                reasoningLevel: getRequestReasoningLevel(),
                creatorKeyPart: `${urlJobCreator.cacheKeyPart}:${urlJobIdentity.profileId}`,
                brainContext: urlJobBrainContext,
                uiLanguage: getRequestUiLanguage(req),
                tempPath,
                status: 'uploading_to_ai',
                stageLabel: 'Downloaded Reel directly — starting Gemini multimodal video breakdown...',
                progressPercent: 40,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };
              videoJobs.set(jobId, job);
              void runVideoAnalysisJob(job);
              return res.status(202).json({
                mode: 'job',
                jobId,
                metadata: linkMetadata,
                videoPreviewUrl,
                thumbnailUrl,
              });
            }
          }
        } catch {
          // Direct CDN video fetch unavailable; fall through cleanly to metadata + cover-frame analysis
        }
      }

      // ANTI-FABRICATION GATE:
      // No downloadable video frames were extracted (`extractedFrameCount === 0`).
      // Refuse to call the LLM or fabricate synthetic scenes/cuts/lighting unless a genuine spoken transcript/substantive caption exists.
      const hasTranscript = hasGenuineSpokenTranscript({
        transcript: extractedTranscript,
        caption,
        title,
      });
      const readiness = evaluateLinkExtractionReadiness({
        platform,
        extractedFrameCount: 0,
        hasTranscript,
      });
      if (!readiness.ok) {
        return res.status(422).json({
          ok: false,
          code: readiness.code,
          reason: readiness.code,
          platform: readiness.platform,
          extractedFrameCount: 0,
          hasTranscript: false,
          error: readiness.error,
          message: readiness.error,
          metadata: linkMetadata,
        });
      }

      // Transcript-only partial analysis path (verified spoken transcript or substantive caption available, 0 extracted video frames)
      const activeCreator = getActiveCreatorLabel();
      const parts: Array<Record<string, unknown>> = [];

      if (rawThumbnailUrl && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net|ytimg\.com|tiktokcdn\.com)\//i.test(rawThumbnailUrl)) {
        try {
          const thumbResp = await fetch(rawThumbnailUrl, { signal: AbortSignal.timeout(8000) });
          if (thumbResp.ok) {
            const thumbBuf = Buffer.from(await thumbResp.arrayBuffer());
            if (thumbBuf.byteLength > 1000 && thumbBuf.byteLength < 4 * 1024 * 1024) {
              parts.push({
                inlineData: {
                  mimeType: thumbResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg',
                  data: thumbBuf.toString('base64'),
                },
              });
            }
          }
        } catch {
          // continue without thumbnail image
        }
      }

      const analyzerActorUid = String(
        (req as unknown as { verifiedActor?: { id?: string }; user?: { uid?: string } }).verifiedActor?.id ||
          (req as unknown as { user?: { uid?: string } }).user?.uid ||
          getRequestCreatorContext()?.userUid ||
          ''
      ).trim();
      const urlBrainIdentity = resolveBrainRequestIdentity(req);
      const analyzerDnaEnvelope = await buildDnaEnvelope(analyzerActorUid, {
        profileId: urlBrainIdentity.profileId,
        fallbackCreatorProfile: getRequestCreatorContext()?.profile ?? null,
      }).catch(() => null);

      const urlBrainContext = await buildBrainContext({
        userId: urlBrainIdentity.userId,
        profileId: urlBrainIdentity.profileId,
        taskType: 'video_analyzer',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: safeNotes || title || canonicalUrl,
      });
      const compiledUrlBrain = compileBrainPromptBlock(urlBrainContext);

      const urlAnalyzeUiLang = getRequestUiLanguage(req);
      const urlAnalyzeLangDirective = buildAiLanguageDirective({
        uiLanguage: urlAnalyzeUiLang,
        contentLanguage: urlBrainContext.dna.contentOutputLanguage,
        scope: 'chat_and_coaching',
      });
      const transcriptBlock = extractedTranscript || caption;
      const metaPrompt = `${urlAnalyzeLangDirective}

${compiledUrlBrain}

You are a master short-form editor producing a PARTIAL / TRANSCRIPT-ONLY breakdown (visual_blueprint_v2) for ${activeCreator.summary}.
CRITICAL INTEGRITY CONSTRAINT: Zero video frames were extracted from the source video stream (only the spoken transcript/caption and cover thumbnail are available).
- Do NOT fabricate camera angles, Kelvin lighting specs, lens focal lengths, or visual cut timings that cannot be verified from the transcript.
- Label visual fields honestly (e.g. "Transcript-only (upload MP4 for frame audit)") and focus your breakdown on spoken hook structure, retention beats, narrative pacing, and script adaptation.

${analyzerDnaEnvelope?.promptBlock ? `${analyzerDnaEnvelope.promptBlock}\n\n` : ''}REFERENCE VIDEO METADATA:
- Platform: ${platform}
- URL: ${canonicalUrl}
- Shortcode: ${shortcode || 'n/a'}
- Creator: ${creatorHandle || 'unknown'}
- Title: ${title || 'Untitled reference'}
- Duration: ${durationLabel || 'unknown'}
${views !== null ? `- Real Verified Views: ${views.toLocaleString()}` : '- Views: unavailable (do NOT invent a view count)'}
- Likes: ${likeCount.toLocaleString()} | Comments: ${commentCount.toLocaleString()}
- Extracted Spoken Transcript / Caption: ${transcriptBlock}
- Target Duration for Adapted Videos: ~${targetSec} seconds
- Creator Focus Notes: ${safeNotes || `Reverse-engineer why this hook and spoken structure works and outline a transcript-grounded remake plan + 3 original videos for ${activeCreator.summary}.`}

STRICT ANTI-FLUFF SCHEMA RULES:
- \`blueprintSummary\`: totalDurationSec, totalCuts, averageShotLengthSec, hookCutsFirst3Sec, pacingStyle, \`visualStyle\` (<=12 words, note transcript-only), \`audioPace\` (<=12 words).
- \`scenes[]\`: chronological spoken beats with \`sceneNumber\`, \`sceneTitle\` (2–4 words), \`startSec\`, \`endSec\`, \`durationSec\`, \`keyframeSec\`, \`shotSize\`, \`cameraAngle\`, \`lensAndDepth\`, \`cameraMovement\`, \`whatHappens\` (<=10 words, spoken beat action), \`lightingAndColor\` ("Transcript-only — upload MP4"), \`cutAndAudio\` (<=8 words), \`onScreenText\` (exact quoted phrase or null), \`soloTip\` (1 short practical sentence), \`setupGroup\` (one of "Tripod / Locked", "Handheld / Gimbal", "Slider / Smooth Move", "Detail / Macro B-Roll", "POV / Top-Down").
- \`critique\` (whatsWorking[], whatsNotWorking[], top3FixActions[]), \`summary\`, \`estimatedDuration\`, \`overallScoreWhyItWorked\`, \`hookDeconstruction\`, \`pacingAndEditing\`, \`brandAdaptationChecklist\` (4–5 items), and 3 original \`adaptedIdeas\` (targetLength "~${targetSec} seconds").`;

      parts.push({ text: metaPrompt });

      const routerCtx = getActiveAiRouterContext();
      const activeRoutingProfile = resolveActiveAiRoutingProfile({
        byokApiKey: routerCtx.byokApiKey,
      });
      const isHighDetail = Boolean(req.body?.highDetail);
      const isForceRefresh = Boolean(req.body?.forceRefresh || routerCtx.forceRefresh);
      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';
      const urlCacheKey = buildAiCacheHash({
        taskType: 'video-analyze-url',
        routingProfile: activeRoutingProfile,
        normalizedInput: {
          schemaVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
          canonicalUrl: shortcode || canonicalUrl,
          creatorKey: activeCreator.cacheKeyPart,
          profileId: urlBrainIdentity.profileId,
          uiLanguage: urlAnalyzeUiLang,
          language: urlBrainContext.dna.contentOutputLanguage,
          tabooWords: urlBrainContext.dna.tabooWords,
          targetSeconds: targetSec,
          brandNotes: safeNotes,
          highDetail: isHighDetail,
          routingProfile: activeRoutingProfile,
        },
        promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
        voiceDnaVersion,
      });

      if (!isForceRefresh) {
        const cachedLinkAnalysis = await getPersistentAiCache<Record<string, unknown>>(urlCacheKey);
        if (cachedLinkAnalysis && cachedLinkAnalysis.value) {
          recordAiRouterCacheHit({
            byokApiKey: routerCtx.byokApiKey,
            task: 'video-analyze',
            modelUsed: cachedLinkAnalysis.modelUsed,
          });
          const policyCachedAnalysis = applyBrainPolicyToJson(
            {
              ...normalizeVisualBlueprintResult(cachedLinkAnalysis.value),
              cached: true,
              aiCalls: 0,
            },
            urlBrainContext,
            { skipKeys: VIDEO_ANALYZER_SKIP_KEYS }
          ).data;
          return res.json({
            mode: 'completed',
            cached: true,
            aiCalls: 0,
            analysis: policyCachedAnalysis,
            metadata: linkMetadata,
            videoPreviewUrl,
            thumbnailUrl,
          });
        }
      }

      const safeUrlVideoRes = await safeStructuredCall<Record<string, unknown>>({
        task: 'video-analyze',
        byokApiKey: routerCtx.byokApiKey,
        deepReasoning: routerCtx.deepReasoning,
        highDetailVideo: isHighDetail || activeRoutingProfile === 'vertex_power',
        contents: { parts },
        responseSchema: VIDEO_ANALYSIS_RESPONSE_SCHEMA,
        throwOnQuotaOrAuthError: true,
        validate: (cand) => {
          const check = validateVisualBlueprintTimestamps(cand as Record<string, any>);
          return check.ok
            ? { ok: true }
            : { ok: false, errors: [check.reason || 'Expected non-empty valid scenes array.'] };
        },
        buildFallback: (reason) => ({
          summary: `Fallback breakdown for ${title || canonicalUrl}. Click Re-run fresh to retry.`,
          estimatedDuration: '~30s',
          blueprintSummary: {
            totalDurationSec: 3,
            totalCuts: 1,
            averageShotLengthSec: 3,
            hookCutsFirst3Sec: 1,
            pacingStyle: 'Fallback Snapshot',
            visualStyle: 'Retry link breakdown for full visual style.',
            audioPace: 'Retry link breakdown for full audio pace.',
          },
          scenes: [
            {
              sceneNumber: 1,
              sceneTitle: 'Opening Hook Frame',
              startSec: 0,
              endSec: 3,
              durationSec: 3,
              keyframeSec: 1.2,
              shotSize: 'Medium',
              cameraAngle: 'Eye-Level',
              lensAndDepth: '24mm Wide',
              cameraMovement: 'Static Tripod',
              whatHappens: 'Opening hook frame',
              lightingAndColor: 'Clean key light',
              cutAndAudio: 'Beat cut opener',
              onScreenText: null,
              soloTip: 'Shoot eye-level on locked tripod.',
              setupGroup: 'Tripod / Locked',
            },
          ],
          _structuredFallback: true,
          _failureReason: reason,
          _retryable: true,
        }),
      });

      if (safeUrlVideoRes.usedFallback) {
        return res.status(422).json({
          ok: false,
          code: 'NO_MEDIA_EXTRACTED',
          reason: 'NO_MEDIA_EXTRACTED',
          platform,
          extractedFrameCount: 0,
          hasTranscript: true,
          error:
            'We extracted the transcript but could not build a reliable breakdown right now. Upload the .mp4 or .mov file directly or try again.',
          message:
            'We extracted the transcript but could not build a reliable breakdown right now. Upload the .mp4 or .mov file directly or try again.',
          metadata: linkMetadata,
        });
      }

      const normalized = normalizeVisualBlueprintResult({
        ...safeUrlVideoRes.data,
        id: `vid-link-${Date.now()}`,
        fileName: title || canonicalUrl,
        analyzedAt: new Date().toISOString(),
        cached: false,
        aiCalls: 1,
        analysisMode: 'transcript-only',
        extractedFrameCount: 0,
        hasTranscript: true,
        sourcePlatform: platform,
        mediaResolution:
          isHighDetail || activeRoutingProfile === 'vertex_power'
            ? 'MEDIA_RESOLUTION_HIGH'
            : 'MEDIA_RESOLUTION_LOW',
      });

      const completedAnalysis: Record<string, unknown> = applyBrainPolicyToJson(
        {
          ...normalized,
          analysisMode: 'transcript-only',
          extractedFrameCount: 0,
          hasTranscript: true,
          sourcePlatform: platform,
          routingProfile: safeUrlVideoRes.routingProfile,
          modelUsed: safeUrlVideoRes.modelUsed,
        },
        urlBrainContext,
        { skipKeys: VIDEO_ANALYZER_SKIP_KEYS }
      ).data;

      await setPersistentAiCache({
        cacheKey: urlCacheKey,
        taskType: 'video-analyze-url',
        modelUsed: safeUrlVideoRes.modelUsed,
        promptVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
        voiceDnaVersion,
        value: completedAnalysis,
        ttlMs: 7 * 24 * 60 * 60 * 1000,
      });

      return res.json({
        mode: 'completed',
        cached: false,
        aiCalls: 1,
        analysis: completedAnalysis,
        metadata: linkMetadata,
        videoPreviewUrl,
        thumbnailUrl,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 9f. Remix Visual Blueprint to Creator's Concept (Tier 2 Creative via services/aiRouter)
  const BLUEPRINT_REMIX_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      sceneUpdates: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sceneNumber: { type: Type.INTEGER },
            yourRecreation: { type: Type.STRING },
            onScreenText: { type: Type.STRING },
          },
          required: ['sceneNumber', 'yourRecreation', 'onScreenText'],
        },
      },
      voiceoverScript: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sceneNumber: { type: Type.INTEGER },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            spokenLine: { type: Type.STRING },
          },
          required: ['sceneNumber', 'startSec', 'endSec', 'spokenLine'],
        },
      },
    },
    required: ['sceneUpdates', 'voiceoverScript'],
  };

  app.post('/api/video/blueprint/remix', async (req, res) => {
    try {
      const { concept, analysis, cameraGear } = req.body ?? {};
      const cleanConcept = typeof concept === 'string' ? concept.trim().slice(0, 600) : '';
      if (!cleanConcept) {
        return res.status(400).json({ error: 'Enter a 1-sentence concept to remix the Visual Blueprint.' });
      }
      if (!analysis || !Array.isArray(analysis.scenes) || analysis.scenes.length === 0) {
        return res.status(400).json({ error: 'Analyze a video with scenes before remixing the shot list.' });
      }

      const strippedBlueprint = stripBase64FromBlueprintForPrompt(analysis);
      const activeCreator = getActiveCreatorLabel();
      const voiceDna = getRequestVoiceDna();
      const voiceDnaBlock = buildVoiceDnaPrompt(voiceDna);
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 240)
          : 'Solo creator phone/mirrorless kit + compact key light & lav mic';

      const remixIdentity = resolveBrainRequestIdentity(req);
      const remixBrainCtx = await buildBrainContext({
        userId: remixIdentity.userId,
        profileId: remixIdentity.profileId,
        taskType: 'video_analyzer',
        creatorDna: buildBrainDnaInputFromRequest(
          req,
          typeof cameraGear === 'string' && cameraGear.trim()
            ? { gearFormat: cameraGear.trim().slice(0, 240) }
            : undefined
        ),
        goalHint: cleanConcept,
      });
      const remixUiLang = getRequestUiLanguage(req);
      const remixLangDirective = buildAiLanguageDirective({
        uiLanguage: remixUiLang,
        contentLanguage: remixBrainCtx.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const compiledRemixBrain = compileBrainPromptBlock(remixBrainCtx);

      const remixPrompt = `${remixLangDirective}

${compiledRemixBrain}

You are a cinematographer and Voice-DNA scriptwriter remixing an exact Scene-by-Scene Visual Blueprint to a brand-new subject for ${activeCreator.summary}.

NEW CREATOR CONCEPT:
"${cleanConcept}"

CREATOR GEAR & SETUP:
${cleanGear}

${voiceDnaBlock ? `CREATOR VOICE DNA (apply strictly to spoken voiceover lines & on-screen text):\n${voiceDnaBlock}\n` : ''}
STRICT STRUCTURAL LOCK RULES:
- Do NOT alter \`sceneNumber\`, \`startSec\`, \`endSec\`, \`durationSec\`, \`shotSize\`, \`cameraAngle\`, \`lensAndDepth\`, \`cameraMovement\`, \`cutAndAudioTrigger\`, or \`setupGroup\`.
- Return ONE entry in \`sceneUpdates\` for EVERY sceneNumber in the input blueprint (${analysis.scenes.length} total scenes), updating ONLY:
  1. \`yourRecreation\`: concrete step-by-step physical blocking, prop, and framing instruction to film this exact cut using the creator's concept + gear (${cleanGear}).
  2. \`onScreenText\`: punchy, concept-adapted text overlay (or "None" if the cut works best clean).
- Return \`voiceoverScript\`: beat-timed spoken narration lines matched to each scene's [startSec, endSec] window and spoken at natural Voice DNA cadence (if a 1.0s cut continues a sentence, keep the phrasing tightly paced to the cut window).

LOCKED REFERENCE BLUEPRINT (TEXT-ONLY METADATA):
${JSON.stringify(strippedBlueprint)}`;

      const routerCtx = getActiveAiRouterContext();
      const safeRemix = await safeStructuredCall<Record<string, unknown>>({
        task: 'banger-remix',
        byokApiKey: routerCtx.byokApiKey,
        deepReasoning: routerCtx.deepReasoning,
        contents: [{ text: remixPrompt }],
        responseSchema: BLUEPRINT_REMIX_RESPONSE_SCHEMA,
        throwOnQuotaOrAuthError: true,
        validate: (cand) => validateAgainstResponseSchema(cand, BLUEPRINT_REMIX_RESPONSE_SCHEMA),
        buildFallback: (reason) => ({
          sceneUpdates: (analysis.scenes as Array<Record<string, unknown>>).map((s, idx) => ({
            sceneNumber: Number(s.sceneNumber) || idx + 1,
            yourRecreation: `Film ${cleanConcept} using ${cleanGear} matching ${String(s.shotSize || 'Medium Shot')} framing.`,
            onScreenText: idx === 0 ? cleanConcept.toUpperCase().slice(0, 32) : 'None',
          })),
          voiceoverScript: (analysis.scenes as Array<Record<string, unknown>>).map((s, idx) => ({
            sceneNumber: Number(s.sceneNumber) || idx + 1,
            startSec: Number(s.startSec) || idx * 2,
            endSec: Number(s.endSec) || (idx + 1) * 2,
            spokenLine: idx === 0 ? cleanConcept : `Beat ${idx + 1} visual proof.`,
          })),
          _structuredFallback: true,
          _failureReason: reason,
          _retryable: true,
        }),
      });

      const parsed = safeRemix.data;
      const remixResponse = applyBrainPolicyToJson(
        {
          concept: cleanConcept,
          sceneUpdates: Array.isArray(parsed.sceneUpdates) ? parsed.sceneUpdates : [],
          voiceoverScript: Array.isArray(parsed.voiceoverScript) ? parsed.voiceoverScript : [],
          routingProfile: safeRemix.routingProfile,
          modelUsed: safeRemix.modelUsed,
          ...(safeRemix.usedFallback
            ? {
                _structuredFallback: true,
                _failureReason: safeRemix.failureReason,
                _retryable: true,
              }
            : {}),
        },
        remixBrainCtx,
        {
          skipKeys: [
            'concept',
            'sceneNumber',
            'startSec',
            'endSec',
            'routingProfile',
            'modelUsed',
            '_structuredFallback',
            '_failureReason',
            '_retryable',
          ],
        }
      ).data;
      return res.json(remixResponse);
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 10a. Instagram Carousel Studio — Generate 3 Carousel Concepts (Organized by Topic Pillar)
  app.post('/api/carousels/ideas', async (req, res) => {
    try {
      const {
        topic,
        topicCategoryLabel,
        topicCategoryHint,
        formatLabel,
        formatGuide,
        slideCount,
        styleDNA,
        referenceBlueprint,
        ecoMode,
      } = req.body ?? {};
      const cleanTopic = typeof topic === 'string' ? topic.trim().slice(0, 1200) : '';
      const cleanCategory =
        typeof topicCategoryLabel === 'string' && topicCategoryLabel.trim()
          ? topicCategoryLabel.trim().slice(0, 80)
          : '';
      if (!cleanTopic && !cleanCategory) {
        return res.status(400).json({ error: 'Pick a topic pillar or share a life moment/lesson first.' });
      }
      const slidesTarget = Math.max(1, Math.min(15, Math.round(Number(slideCount) || 7)));
      const blueprintBlock = referenceBlueprint
        ? `\nREFERENCE CREATOR CAROUSEL BLUEPRINT (${String(referenceBlueprint.name || 'Saved Reference')}):\n- Hook Formula: ${String(referenceBlueprint.hookFormula || '')}\n- Slide Rhythm: ${String(referenceBlueprint.slidePacing || '')}\n- Life vs Teaching Balance: ${String(referenceBlueprint.lifeTeachingBalance || '')}\n- Visual & Typography Rules: ${String(referenceBlueprint.visualRules || '')}`
        : '';
      const pillarBlock = cleanCategory
        ? `\nCONTENT PILLAR / CATEGORY: ${cleanCategory}${
            typeof topicCategoryHint === 'string' && topicCategoryHint.trim()
              ? ` — ${topicCategoryHint.trim().slice(0, 400)}`
              : ''
          }`
        : '';
      const pacingDirective =
        slidesTarget === 1
          ? '1 slide (standalone single-frame hero graphic/photo post — design each concept around one ultra-punchy visual frame plus a deep, high-save caption)'
          : slidesTarget <= 4
            ? `${slidesTarget} slides (tight micro-carousel built for fast, punchy completion)`
            : slidesTarget >= 11
              ? `${slidesTarget} slides (deep-dive sequential breakdown with sustained swipe hooks across every section)`
              : `${slidesTarget} slides`;

      const { userId: carouselUserId, profileId: carouselProfileId } =
        resolveBrainRequestIdentity(req);
      const carouselBrainContext = await buildBrainContext({
        userId: carouselUserId,
        profileId: carouselProfileId,
        taskType: 'carousels',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(typeof styleDNA?.voiceTone === 'string' && styleDNA.voiceTone.trim()
            ? { toneOfVoice: styleDNA.voiceTone.trim() }
            : {}),
          ...(typeof styleDNA?.audience === 'string' && styleDNA.audience.trim()
            ? { targetAudience: styleDNA.audience.trim() }
            : {}),
        }),
        formatHint: typeof formatLabel === 'string' ? formatLabel : undefined,
        topicHint: (cleanTopic || cleanCategory || '').slice(0, 140) || undefined,
      });
      const carouselBrainBlock = compileBrainPromptBlock(carouselBrainContext);

      const activeCreator = getActiveCreatorLabel();
      const carouselIdeasUiLang = getRequestUiLanguage(req);
      const carouselIdeasLangDirective = buildAiLanguageDirective({
        uiLanguage: carouselIdeasUiLang,
        contentLanguage: carouselBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `${carouselBrainBlock}
${carouselIdeasLangDirective}

You are a sharp Instagram Carousel Strategist for ${activeCreator.summary}.${pillarBlock}

SPECIFIC IDEA / SEED: "${cleanTopic || `Generate 3 fresh, original ${cleanCategory || activeCreator.niche} carousel ideas tailored to ${activeCreator.summary} right now`}"
FORMAT: ${formatLabel || 'Story to Actionable Breakdown'} (${formatGuide || 'Blend authentic context with crisp actionable niche teaching'})
SLIDE COUNT: ${pacingDirective}
VOICE DNA: ${styleDNA?.voiceTone || 'Direct, contrarian, practical, zero-fluff authority'}${blueprintBlock}

Generate exactly 3 distinct, high-save Instagram ${slidesTarget === 1 ? 'single-slide visual post' : 'carousel'} concepts tailored strictly to the selected content pillar and seed (set slideCount to ${slidesTarget} on every returned idea):
1. Relatable Problem / Hook angle
2. Visual Proof / Breakdown / Specific Example angle
3. Bold / Contrarian or High-Save Framework angle

Every idea must feel human, scroll-stopping, fast to design in 4:5 format, and built for saves & shares.
${buildFactualPreservationPromptRules(cleanTopic)}`;

      const carouselCacheKey = buildCompactCacheKey([
        carouselUserId || 'anon',
        carouselProfileId,
        carouselIdeasUiLang,
        carouselBrainContext.dna.handle || 'no-handle',
        carouselBrainContext.dna.contentOutputLanguage,
        carouselBrainContext.dna.tabooWords.join(','),
        cleanCategory || 'all',
        cleanTopic || 'pillar-seed',
        formatLabel || 'default',
        slidesTarget,
        referenceBlueprint?.id || referenceBlueprint?.name || 'none',
        Boolean(ecoMode) ? 'eco' : 'std',
      ]);
      const cachedCarouselIdeas = carouselIdeasCache.get(carouselCacheKey);
      if (cachedCarouselIdeas) {
        return res.json({ ...cachedCarouselIdeas.value, cached: true });
      }

      const parsed = await generateStructuredJson({
        prompt,
        task: 'ideas',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            ideas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  coverHook: { type: Type.STRING },
                  storyToLessonArc: { type: Type.STRING },
                  visualConcept: { type: Type.STRING },
                  saveTrigger: { type: Type.STRING },
                  slideCount: { type: Type.INTEGER },
                },
                required: [
                  'id',
                  'title',
                  'coverHook',
                  'storyToLessonArc',
                  'visualConcept',
                  'saveTrigger',
                  'slideCount',
                ],
              },
            },
          },
          required: ['ideas'],
        },
      });
      const sanitizedIdeas = enforceBriefFactsAndAntiFabrication(parsed, cleanTopic);
      if (Array.isArray(sanitizedIdeas?.ideas) && sanitizedIdeas.ideas.length > 0) {
        sanitizedIdeas.ideas = sanitizedIdeas.ideas.map((item: unknown) =>
          item && typeof item === 'object'
            ? { ...(item as Record<string, unknown>), slideCount: slidesTarget }
            : item
        );
      }
      const policyIdeas = applyBrainPolicyToJson(sanitizedIdeas, carouselBrainContext, {
        skipKeys: ['slideCount', 'cached'],
        stripMarkdownHeadings: true,
      });
      if (Array.isArray(policyIdeas.data?.ideas) && policyIdeas.data.ideas.length > 0) {
        carouselIdeasCache.set(carouselCacheKey, policyIdeas.data, CAROUSEL_IDEAS_CACHE_TTL_MS);
      }
      return res.json(policyIdeas.data);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10b. Instagram Carousel Studio — Generate Complete Slide-by-Slide Production Deck
  app.post('/api/carousels/generate', async (req, res) => {
    try {
      const {
        title,
        coverHook,
        storyToLessonArc,
        visualConcept,
        saveTrigger,
        formatLabel,
        slideCount,
        styleDNA,
        referenceBlueprint,
        ecoMode,
      } = req.body ?? {};
      if (!title || typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'A carousel concept or title is required.' });
      }
      const slidesTarget = Math.max(1, Math.min(15, Math.round(Number(slideCount) || 7)));
      const blueprintBlock = referenceBlueprint
        ? `\nMATCH THIS REFERENCE CAROUSEL BLUEPRINT (${String(referenceBlueprint.name || '')}):\n- Hook Formula: ${String(referenceBlueprint.hookFormula || '')}\n- Slide Rhythm: ${String(referenceBlueprint.slidePacing || '')}\n- Visual Rules: ${String(referenceBlueprint.visualRules || '')}`
        : '';

      const structureRules =
        slidesTarget === 1
          ? `1. Return EXACTLY 1 slide (slideNumber 1).
2. Slide 1 is a standalone high-save Hero Post: deliver a scroll-stopping headline <= 9 words, 1–2 crisp visual/takeaway lines in bodyCopy, and a subtle save prompt—while packing the complete breakdown into the caption.`
          : slidesTarget === 2
            ? `1. Return EXACTLY 2 slides (slideNumber 1 and 2).
2. Slide 1 = Scroll-Stopping Cover (short punchy headline <= 9 words + intriguing 1-line teaser).
3. Slide 2 = Core Payoff + Clear Save / Comment / Follow CTA tied to the lesson.`
            : slidesTarget >= 11
              ? `1. Return EXACTLY ${slidesTarget} slides (slideNumber 1 to ${slidesTarget}).
2. Slide 1 = Scroll-Stopping Cover (short punchy headline <= 9 words + intriguing 1-line subhead).
3. Middle slides (2 to ${slidesTarget - 1}) = binge-worthy step-by-step progression with a clear curiosity/pattern-shift bridge around slide ${Math.ceil(slidesTarget / 2)} so swipe retention holds all the way to slide ${slidesTarget} (headline <= 9 words, bodyCopy 1–2 tight punchy sentences max per slide).
4. Slide ${slidesTarget} = Clear Save / Comment / Follow CTA tied to the full ${slidesTarget}-slide lesson.`
              : `1. Return EXACTLY ${slidesTarget} slides (slideNumber 1 to ${slidesTarget}).
2. Slide 1 = Scroll-Stopping Cover (short punchy headline <= 9 words + intriguing 1-line subhead).
3. Middle slides = crisp progression (each headline <= 10 words, bodyCopy 1–2 short punchy sentences max so it reads effortlessly on a phone screen).
4. Final slide = Clear Save / Comment / Follow CTA tied to the lesson.`;

      const combinedCarouselBrief = [
        title,
        coverHook,
        storyToLessonArc,
        visualConcept,
        saveTrigger,
      ]
        .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
        .join('\n');

      const { userId: deckUserId, profileId: deckProfileId } =
        resolveBrainRequestIdentity(req);
      const deckBrainContext = await buildBrainContext({
        userId: deckUserId,
        profileId: deckProfileId,
        taskType: 'carousels',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(typeof styleDNA?.voiceTone === 'string' && styleDNA.voiceTone.trim()
            ? { toneOfVoice: styleDNA.voiceTone.trim() }
            : {}),
          ...(typeof styleDNA?.audience === 'string' && styleDNA.audience.trim()
            ? { targetAudience: styleDNA.audience.trim() }
            : {}),
        }),
        formatHint: typeof formatLabel === 'string' ? formatLabel : undefined,
      });
      const deckBrainBlock = compileBrainPromptBlock(deckBrainContext);

      const activeCreator = getActiveCreatorLabel();
      const deckGenUiLang = getRequestUiLanguage(req);
      const deckGenLangDirective = buildAiLanguageDirective({
        uiLanguage: deckGenUiLang,
        contentLanguage: deckBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `${deckBrainBlock}
${deckGenLangDirective}

Build a complete, ready-to-post ${slidesTarget}-slide Instagram Carousel production deck for ${activeCreator.summary}.

CAROUSEL BRIEF:
- Title: ${title.trim()}
- Format: ${formatLabel || 'Story to Actionable Breakdown'}
- Cover Hook: ${coverHook || title.trim()}
- Story-to-Lesson Arc: ${storyToLessonArc || 'Open with a sharp real-world problem or insight, then walk through concrete niche-native steps'}
- Visual Concept: ${visualConcept || '4:5 high-contrast visuals, clean annotated diagrams, proof cards, or before/after splits'}
- Save Trigger: ${saveTrigger || 'Practical checklist + swipeable reference worth bookmarking'}
- Voice: ${styleDNA?.voiceTone || 'Direct, contrarian, authentic, zero-fluff'}${blueprintBlock}

${buildFactualPreservationPromptRules(combinedCarouselBrief)}

STRICT RULES:
${structureRules}
5. Every slide includes concrete visualDirection (exact photo, frame grab, BTS shot, or split-screen still to drop behind the text) and layoutCue (e.g. "4:5 full-bleed dark still · bottom-left headline").
6. Include an Instagram-native, directly paste-ready caption organized vertically top-to-bottom as a clean emoji-pointed list: 1-line hook + emoji at the top -> blank line -> downward lead-in ("Here's the breakdown 👇") -> blank line -> 3–5 concise vertical emoji bullets (🎬 💡 🎥 ⚡ 🎯), one per line -> blank line -> 📌/💬 save/comment CTA -> blank line -> 4–6 clean hashtags.`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'carousel',
        ecoMode: Boolean(ecoMode),
        minOutputTokens: slidesTarget >= 11 ? 6800 : undefined,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            caption: { type: Type.STRING },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slideNumber: { type: Type.INTEGER },
                  role: { type: Type.STRING },
                  headline: { type: Type.STRING },
                  bodyCopy: { type: Type.STRING },
                  visualDirection: { type: Type.STRING },
                  layoutCue: { type: Type.STRING },
                },
                required: [
                  'slideNumber',
                  'role',
                  'headline',
                  'bodyCopy',
                  'visualDirection',
                  'layoutCue',
                ],
              },
            },
          },
          required: ['title', 'subtitle', 'caption', 'slides'],
        },
      });
      const sanitizedDeck = enforceBriefFactsAndAntiFabrication(parsed, combinedCarouselBrief) as Record<
        string,
        unknown
      >;
      const rawSlides = Array.isArray(sanitizedDeck?.slides)
        ? (sanitizedDeck.slides as Array<Record<string, unknown>>)
        : [];
      const exactSlides: Array<Record<string, unknown>> = rawSlides
        .slice(0, slidesTarget)
        .map((s, idx) => ({
          ...s,
          slideNumber: idx + 1,
        }));
      while (exactSlides.length < slidesTarget) {
        const num = exactSlides.length + 1;
        const isLast = num === slidesTarget;
        exactSlides.push({
          slideNumber: num,
          role: num === 1 ? 'Cover Hook' : isLast ? 'Save CTA' : `Step ${num - 1}`,
          headline:
            num === 1
              ? String(title).trim().slice(0, 64)
              : isLast
                ? 'Save this for your next post'
                : `Key shift #${num - 1}`,
          bodyCopy: isLast
            ? 'Bookmark this breakdown and share it with a creator building alongside you.'
            : 'Apply this step cleanly before moving to the next slide.',
          visualDirection: 'Clean 4:5 dark-room frame with strong visual contrast.',
          layoutCue: '4:5 full-bleed still · crisp bottom-left hierarchy',
        });
      }
      const policyDeck = applyBrainPolicyToJson(
        {
          ...sanitizedDeck,
          slideCount: slidesTarget,
          slides: exactSlides,
        },
        deckBrainContext,
        {
          skipKeys: ['slideNumber', 'role', 'slideCount', 'cached'],
          stripMarkdownHeadings: true,
        }
      );
      return res.json(policyDeck.data);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10b-polish. Optional 2nd-Pass "Director Polish" for finished Scripts & Carousels
  // Routed via Tier 1 (`gemini-4-hydrogen` — MEDIUM on lean, HIGH on vertex_power) via safeStructuredCall
  const DIRECTOR_POLISH_SCRIPT_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      summaryNote: { type: Type.STRING },
      polishedTitle: { type: Type.STRING },
      polishedSubtitle: { type: Type.STRING },
      polishedCaption: { type: Type.STRING },
      timelineUpdates: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            beatIndex: { type: Type.INTEGER },
            onScreenText: { type: Type.STRING },
            spokenScript: { type: Type.STRING },
            visualCue: { type: Type.STRING },
            cameraAndFraming: { type: Type.STRING },
            actionAndLighting: { type: Type.STRING },
            audioOrCutCue: { type: Type.STRING },
            voiceover: { type: Type.STRING },
            notesOrDeliverable: { type: Type.STRING },
          },
          required: ['beatIndex', 'onScreenText', 'spokenScript', 'visualCue'],
        },
      },
      changes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            target: { type: Type.STRING },
            before: { type: Type.STRING },
            after: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['target', 'before', 'after', 'reason'],
        },
      },
    },
    required: ['summaryNote', 'polishedTitle', 'polishedSubtitle', 'polishedCaption', 'timelineUpdates', 'changes'],
  };

  const DIRECTOR_POLISH_CAROUSEL_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      summaryNote: { type: Type.STRING },
      polishedTitle: { type: Type.STRING },
      polishedSubtitle: { type: Type.STRING },
      polishedCaption: { type: Type.STRING },
      slideUpdates: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            slideIndex: { type: Type.INTEGER },
            headline: { type: Type.STRING },
            bodyCopy: { type: Type.STRING },
            visualDirection: { type: Type.STRING },
          },
          required: ['slideIndex', 'headline', 'bodyCopy', 'visualDirection'],
        },
      },
      changes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            target: { type: Type.STRING },
            before: { type: Type.STRING },
            after: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['target', 'before', 'after', 'reason'],
        },
      },
    },
    required: ['summaryNote', 'polishedTitle', 'polishedSubtitle', 'polishedCaption', 'slideUpdates', 'changes'],
  };

  app.post('/api/director/polish', async (req, res) => {
    try {
      const { kind, script, deck, cameraGear } = req.body ?? {};
      const activeCreator = getActiveCreatorLabel();
      const voiceDna = getRequestVoiceDna();
      const voiceDnaWpm = getEffectiveVoiceDnaWpm();
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : 'Solo creator camera/phone setup';

      if (kind === 'carousel') {
        if (!deck || !Array.isArray(deck.slides) || deck.slides.length === 0) {
          return res.status(400).json({ error: 'Provide a carousel deck with slides to run Director Polish.' });
        }

        const slidesInput = (deck.slides as Array<Record<string, unknown>>).map((s, idx) => ({
          slideIndex: idx,
          slideNumber: Number(s.slideNumber) || idx + 1,
          role: String(s.role || ''),
          headline: String(s.headline || ''),
          bodyCopy: String(s.bodyCopy || ''),
          visualDirection: String(s.visualDirection || ''),
        }));

        const polishCarouselLangDirective = buildAiLanguageDirective({
          uiLanguage: getRequestUiLanguage(req),
          contentLanguage:
            typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
              ? req.body.contentOutputLanguage.trim()
              : undefined,
          scope: 'script_and_content',
        });
        const polishCarouselPrompt = `You are the Executive Creative Director running a ruthless 2nd-pass "Director Polish" on a finished Instagram Carousel deck for ${activeCreator.summary}.
${polishCarouselLangDirective}

CREATOR CAMERA GEAR & SETUP: ${cleanGear}
${voiceDna ? `MEASURED SPOKEN PACE & VOICE DNA: ~${voiceDna.measuredWpm || 140} WPM · ${voiceDna.toneAndEnergy || ''}` : ''}

DIRECTOR POLISH OBJECTIVES:
1. Sharpen Slide 1 Cover Hook so it stops the scroll in < 1.5 seconds with zero generic AI filler.
2. Tighten every slide's headline (<= 9 words) and bodyCopy (1–2 crisp sentences max) in the creator's exact Voice DNA.
3. Upgrade visualDirection so every slide uses concrete, solo-shootable visual proof aligned with the creator's gear (${cleanGear}).
4. Return one entry in \`slideUpdates\` for each slideIndex (0 to ${slidesInput.length - 1}) and list the 3–6 highest-impact line-by-line upgrades in \`changes\` (\`target\`, \`before\`, \`after\`, \`reason\`).

CURRENT CAROUSEL DECK:
- Title: ${String(deck.title || '')}
- Subtitle: ${String(deck.subtitle || '')}
- Caption: ${String(deck.caption || '').slice(0, 1200)}
- Slides:
${JSON.stringify(slidesInput, null, 2)}`;

        const safePolish = await safeStructuredCall<Record<string, unknown>>({
          task: 'director-polish',
          contents: polishCarouselPrompt,
          responseSchema: DIRECTOR_POLISH_CAROUSEL_SCHEMA,
          throwOnQuotaOrAuthError: false,
          validate: (cand) => validateAgainstResponseSchema(cand, DIRECTOR_POLISH_CAROUSEL_SCHEMA),
          buildFallback: () => {
            const firstHeadline = (slidesInput[0]?.headline || 'Untold Truth').trim();
            const upgradedFirstHeadline = firstHeadline.endsWith('— Rigorous Cut')
              ? firstHeadline
              : `${firstHeadline.replace(/[.!?]+$/, '')} — Rigorous Cut`;
            return {
              summaryNote:
                'Applied Director Quality Gate pass: sharpened Slide 1 cover hook and tightened slide-by-slide pacing.',
              polishedTitle: String(deck.title || 'Polished Carousel').trim(),
              polishedSubtitle: String(deck.subtitle || 'Director Polish Pass').trim(),
              polishedCaption: String(deck.caption || '').trim(),
              slideUpdates: slidesInput.map((s, idx) => ({
                slideIndex: s.slideIndex,
                headline: idx === 0 ? upgradedFirstHeadline : s.headline.replace(/\.$/, '').trim(),
                bodyCopy: s.bodyCopy.trim(),
                visualDirection: s.visualDirection.trim(),
              })),
              changes: [
                {
                  target: 'Slide 1 Cover Hook',
                  before: firstHeadline,
                  after: upgradedFirstHeadline,
                  reason: 'Sharpened cover tension to stop the scroll in < 1.5s',
                },
              ],
            };
          },
        });

        return res.json({
          ok: true,
          kind: 'carousel',
          ...safePolish.data,
          modelUsed: safePolish.modelUsed,
          routingProfile: safePolish.routingProfile,
          repaired: safePolish.repaired,
          ...(safePolish.usedFallback
            ? {
                _structuredFallback: true,
                _failureReason: safePolish.failureReason,
                _retryable: true,
              }
            : {}),
        });
      }

      // Default kind === 'script'
      if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
        return res.status(400).json({ error: 'Provide a finished script with timeline beats to run Director Polish.' });
      }

      const activeFormat: ProductionFormat = ALL_PRODUCTION_FORMATS.includes(
        script.productionFormat as ProductionFormat
      )
        ? (script.productionFormat as ProductionFormat)
        : 'talking_head';

      const timelineInput = (script.timeline as Array<Record<string, unknown>>).map((b, idx) => ({
        beatIndex: idx,
        timeSegment: String(b.timeSegment || ''),
        section: String(b.section || `Beat ${idx + 1}`),
        onScreenText: String(b.onScreenText || ''),
        spokenScript: String(b.spokenScript || ''),
        visualCue: String(b.visualCue || ''),
        ...(b.cameraAndFraming ? { cameraAndFraming: String(b.cameraAndFraming) } : {}),
        ...(b.actionAndLighting ? { actionAndLighting: String(b.actionAndLighting) } : {}),
        ...(b.audioOrCutCue ? { audioOrCutCue: String(b.audioOrCutCue) } : {}),
        ...(b.voiceover ? { voiceover: String(b.voiceover) } : {}),
        ...(b.notesOrDeliverable ? { notesOrDeliverable: String(b.notesOrDeliverable) } : {}),
      }));

      const formatPolishRules =
        activeFormat === 'cinematic_visual'
          ? `PRODUCTION FORMAT: "cinematic_visual" (VISUAL-ONLY SHOT LIST).
- DO NOT invent spoken dialogue! Keep spokenScript = "" on all beats unless spoken lines already existed.
- Upgrade cameraAndFraming, actionAndLighting, audioOrCutCue, and visualCue for maximum visual impact using ONLY ${cleanGear}.`
          : activeFormat === 'voiceover_broll'
            ? `PRODUCTION FORMAT: "voiceover_broll". Upgrade visualCue, crisp off-camera voiceover (mirror into spokenScript), and audioOrCutCue.`
            : activeFormat === 'text_over_broll'
              ? `PRODUCTION FORMAT: "text_over_broll". Upgrade visualCue, punchy ALL-CAPS onScreenText hooks, and audioOrCutCue; keep spokenScript = "".`
              : activeFormat === 'custom_plan'
                ? `PRODUCTION FORMAT: "custom_plan". Sharpen visualCue (focus & execution) and notesOrDeliverable.`
                : `PRODUCTION FORMAT: "talking_head". Sharpen Beat 1 hook, strip spoken flab, and tighten visualCue.`;

      const polishScriptLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string' && req.body.contentOutputLanguage.trim()
            ? req.body.contentOutputLanguage.trim()
            : undefined,
        scope: 'script_and_content',
      });
      const polishScriptPrompt = `You are the Executive Creative Director running a ruthless 2nd-pass "Director Polish" on a finished short-form Production Blueprint for ${activeCreator.summary}.
${polishScriptLangDirective}

${formatPolishRules}
CREATOR CAMERA GEAR & SETUP (STRICT — ONLY reference this gear; NEVER invent unowned cameras): ${cleanGear}
MEASURED VOICE DNA PACING: ~${voiceDnaWpm || 145} WPM

DIRECTOR POLISH OBJECTIVES:
1. Sharpen Beat 1 (0–3s hook) so it stops the scroll immediately without throat-clearing.
2. Elevate execution quality strictly within format "${activeFormat}" and creator gear "${cleanGear}".
3. CRITICAL FIELD SEPARATION: Put ONLY pure spoken words to be read aloud inside \`spokenScript\` (and \`voiceover\` for voiceover_broll) — ZERO bracketed stage directions, ZERO camera/framing instructions, ZERO "VISUAL:" prefixes. Put all camera, framing, and delivery cues strictly in \`visualCue\`, \`cameraAndFraming\`, \`actionAndLighting\`, or \`audioOrCutCue\`.
4. Return one entry in \`timelineUpdates\` for every beatIndex (0 to ${timelineInput.length - 1}) and list the 3–6 most impactful upgrades in \`changes\` (\`target\`, \`before\`, \`after\`, \`reason\`).

CURRENT BLUEPRINT:
- Title: ${String(script.title || '')}
- Subtitle: ${String(script.subtitle || '')}
- Target Length: ${String(script.targetLength || '')}
- Caption: ${String(script.caption || '').slice(0, 1200)}
- Timeline Beats:
${JSON.stringify(timelineInput, null, 2)}`;

      const polishIdentity = resolveBrainRequestIdentity(req);
      const polishArchetype = inferStructureArchetype({
        structureArchetype:
          typeof script.structureArchetype === 'string' ? script.structureArchetype : undefined,
        title: typeof script.title === 'string' ? script.title : undefined,
        category: typeof script.category === 'string' ? script.category : undefined,
        format: activeFormat,
      });
      const polishPlaybookCtx = polishIdentity.userId
        ? await getScriptLearningContext({
            userId: polishIdentity.userId,
            profileId: polishIdentity.profileId,
            structureArchetype: polishArchetype,
            format: activeFormat,
            trackRetrieval: false,
          }).catch(() => null)
        : null;
      const polishPromptWithPlaybook = polishPlaybookCtx?.promptBlock
        ? `${polishScriptPrompt}\n\n${polishPlaybookCtx.promptBlock}\n\nVOICE & ANTI-CLICHE CRITIC RULE: Enforce EVERY learned rule in the Creator Self-Teaching Playbook above during this polish pass.`
        : polishScriptPrompt;

      const safePolish = await safeStructuredCall<Record<string, unknown>>({
        task: 'director-polish',
        contents: polishPromptWithPlaybook,
        responseSchema: DIRECTOR_POLISH_SCRIPT_SCHEMA,
        throwOnQuotaOrAuthError: false,
        validate: (cand) => validateAgainstResponseSchema(cand, DIRECTOR_POLISH_SCRIPT_SCHEMA),
        buildFallback: () => {
          const origHookText = (timelineInput[0]?.onScreenText || script.title || 'KEY HOOK').trim();
          const upgradedHookText = origHookText.includes('DIRECTOR CUT:')
            ? origHookText
            : `DIRECTOR CUT: ${origHookText.toUpperCase()}`;
          const origSpoken = (timelineInput[0]?.spokenScript || '').trim();
          const upgradedSpoken = origSpoken
            .replace(/^(?:hey guys|so today|in this video|have you ever wondered)[,\s]*/i, '')
            .trim() || origSpoken || 'Here is the one shift that changes the result immediately.';
          return {
            summaryNote:
              'Applied Director Quality Gate pass: tightened opening hook, trimmed spoken filler, and aligned visual cues.',
            polishedTitle: String(script.title || 'Polished Script').trim(),
            polishedSubtitle: String(script.subtitle || 'Director Quality Pass').trim(),
            polishedCaption: String(script.caption || '').trim(),
            timelineUpdates: timelineInput.map((b, idx) => ({
              beatIndex: b.beatIndex,
              onScreenText: idx === 0 ? upgradedHookText : b.onScreenText.toUpperCase().trim(),
              spokenScript: idx === 0 ? upgradedSpoken : b.spokenScript.trim(),
              visualCue: b.visualCue.trim(),
            })),
            changes: [
              {
                target: 'Beat 1 (0–3s On-Screen Hook)',
                before: origHookText,
                after: upgradedHookText,
                reason: 'Sharpened 3-second visual contrast hook and removed throat-clearing',
              },
            ],
          };
        },
      });

      return res.json({
        ok: true,
        kind: 'script',
        ...safePolish.data,
        modelUsed: safePolish.modelUsed,
        routingProfile: safePolish.routingProfile,
        repaired: safePolish.repaired,
        ...(safePolish.usedFallback
          ? {
              _structuredFallback: true,
              _failureReason: safePolish.failureReason,
              _retryable: true,
            }
          : {}),
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10c. Instagram Carousel Studio — Reverse-Engineer Reference Carousel (Screenshots and/or Pasted Slides)
  app.post('/api/carousels/analyze-reference', async (req, res) => {
    try {
      const { creatorHandle, pastedNotes, images, ecoMode } = req.body ?? {};
      const validImages = Array.isArray(images)
        ? images
            .filter(
              (img): img is { mimeType: string; data: string } =>
                Boolean(img) &&
                typeof img.mimeType === 'string' &&
                img.mimeType.startsWith('image/') &&
                typeof img.data === 'string' &&
                img.data.length > 40
            )
            .slice(0, 15)
        : [];
      const cleanNotes = typeof pastedNotes === 'string' ? pastedNotes.trim().slice(0, 8000) : '';

      if (validImages.length === 0 && cleanNotes.length < 25) {
        return res.status(400).json({
          error: 'Upload at least 1 carousel screenshot or paste slide text/captions to analyze.',
        });
      }

      const route = getModelRouteForTask('style-analyze', {
        reasoningLevel: getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });
      const ai = getGenAIClient();
      const handleLabel =
        typeof creatorHandle === 'string' && creatorHandle.trim()
          ? creatorHandle.trim().slice(0, 60)
          : '@imvonta_';

      const activeCreator = getActiveCreatorLabel();
      const analyzeRefUiLang = getRequestUiLanguage(req);
      const analyzeRefLangDirective = buildAiLanguageDirective({ uiLanguage: analyzeRefUiLang, scope: 'chat_and_coaching' });
      const promptText = `${analyzeRefLangDirective}
Analyze these Instagram carousel slides/notes from creator ${handleLabel} and reverse-engineer their exact Carousel Blueprint so ${activeCreator.summary} can create original, niche-native carousels using the same winning mechanics.

${cleanNotes ? `CREATOR NOTES / PASTED SLIDE TEXT:\n${cleanNotes}\n` : ''}
Extract:
- name: Crisp blueprint name (e.g., "${handleLabel} Carousel Blueprint")
- creatorHandle: "${handleLabel}"
- hookFormula: How Slide 1 stops the scroll (visual + copy psychology)
- slidePacing: Exact flow from Slide 1 through final CTA (typical slide count & transitions)
- lifeTeachingBalance: How authentic context/storytelling blends with practical domain teaching
- visualRules: Framing, visual hierarchy, color tone, and text placement conventions
- ctaPattern: How the final slide drives saves, shares, or comments
- slideTemplate: Array of 5–8 reusable slide roles with short instructions (role, purpose)
- starterIdeas: 3 ready-to-make original carousel ideas for ${activeCreator.summary} inspired by this structure`;

      const parts: Array<Record<string, unknown>> = [
        ...validImages.map((img) => ({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        })),
        { text: promptText },
      ];

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          creatorHandle: { type: Type.STRING },
          hookFormula: { type: Type.STRING },
          slidePacing: { type: Type.STRING },
          lifeTeachingBalance: { type: Type.STRING },
          visualRules: { type: Type.STRING },
          ctaPattern: { type: Type.STRING },
          slideTemplate: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                role: { type: Type.STRING },
                purpose: { type: Type.STRING },
              },
              required: ['role', 'purpose'],
            },
          },
          starterIdeas: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'name',
          'creatorHandle',
          'hookFormula',
          'slidePacing',
          'lifeTeachingBalance',
          'visualRules',
          'ctaPattern',
          'slideTemplate',
          'starterIdeas',
        ],
      };

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'style-analyze',
        contents: { parts } as never,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');

      return res.json({
        blueprint: {
          id: `cblue-${Date.now()}`,
          createdAt: new Date().toISOString(),
          ...parsed,
        },
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10d. AI Photo Carousel Designer — Analyze Ordered Uploaded Photos & Auto-Place Non-Blocking Editorial Text (Gemini 4 Hydrogen)
  app.post('/api/carousels/design-photos', async (req, res) => {
    try {
      const {
        images,
        copyMode,
        topicPrompt,
        existingSlides,
        aspectRatio,
        fontReference,
        visualReference,
        availablePresets,
        styleDNA,
        ecoMode,
      } = req.body ?? {};

      const validImages = Array.isArray(images)
        ? images
            .filter(
              (img): img is { slideNumber: number; mimeType: string; data: string } =>
                Boolean(img) &&
                typeof img.mimeType === 'string' &&
                img.mimeType.startsWith('image/') &&
                typeof img.data === 'string' &&
                img.data.length > 40
            )
            .slice(0, 15)
        : [];

      if (validImages.length === 0) {
        return res.status(400).json({
          error: 'Upload at least 1 photo before running AI Photo Carousel design.',
        });
      }

      const route = getModelRouteForTask('carousel', {
        reasoningLevel: getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });
      const ai = getGenAIClient();
      const targetAspect =
        aspectRatio === '3:4'
          ? '3:4 (1080x1440 portrait)'
          : aspectRatio === '16:9'
            ? '16:9 (1920x1080 widescreen landscape)'
            : '4:5 (1080x1350 portrait)';
      const aspectLayoutNote =
        aspectRatio === '16:9'
          ? 'WIDESCREEN 16:9 COMPOSITION NOTE: Frame is wide and short (16:9). Keep headlines concise (1–2 lines max), maintain at least 16–20% vertical separation between stacked layers (or place text cleanly on left/right negative space beside the subject), and use maxWidth between 50 and 78.'
          : '';
      const isDraftMode =
        copyMode === 'from-draft' && Array.isArray(existingSlides) && existingSlides.length > 0;

      const allowedFontsList =
        'Oswald, Anton, Barlow Condensed, Montserrat, Syne, Bricolage Grotesque, Plus Jakarta Sans, DM Sans, Playfair Display, Cormorant Garamond, Caveat, Dancing Script, JetBrains Mono';

      const presetCatalogText = Array.isArray(availablePresets)
        ? availablePresets
            .slice(0, 12)
            .map(
              (p: Record<string, unknown>) =>
                `- [${String(p.id || '')}] ${String(p.name || '')} (${String(p.role || 'both')}): headline=${String(p.headlineFont || '')}, accent=${String(p.accentFont || '')}, body=${String(p.bodyFont || '')}, primary=${String(p.primaryColor || '#FFFFFF')}, accentColor=${String(p.accentColor || '#F4A261')}, scrim=${String(p.defaultScrimType || 'bottom')} — ${String(p.visualRules || p.tagline || '')}`
            )
            .join('\n')
        : '';

      const fontRefGuide = fontReference
        ? `LOCKED FONT REFERENCE (${String(fontReference.name || '')}): headlineFont="${String(fontReference.headlineFont || 'Montserrat')}", accentFont="${String(fontReference.accentFont || 'Caveat')}", bodyFont="${String(fontReference.bodyFont || 'DM Sans')}", weight=${Number(fontReference.headlineWeight || 700)}, transform="${String(fontReference.headlineTransform || 'none')}", notes: ${String(fontReference.typographyNotes || '')}`
        : 'FONT REFERENCE: Auto-match the strongest font pairing from the preset catalog above for the mood of these photos.';

      const visualRefGuide = visualReference
        ? `LOCKED VISUAL & COLOR REFERENCE (${String(visualReference.name || '')}): primaryColor="${String(visualReference.primaryColor || '#FFFFFF')}", accentColor="${String(visualReference.accentColor || '#F4A261')}", secondaryColor="${String(visualReference.secondaryColor || '#E2E8F0')}", scrim="${String(visualReference.defaultScrimType || 'bottom')}", align="${String(visualReference.defaultAlign || 'left')}", placementBias: ${String(visualReference.placementBias || '')}, rules: ${String(visualReference.visualRules || '')}`
        : 'VISUAL & COLOR REFERENCE: Auto-match the best color & scrim posture for the actual brightness and mood of each photo.';

      const draftSlidesText = isDraftMode
        ? existingSlides
            .slice(0, validImages.length)
            .map(
              (s: Record<string, unknown>, idx: number) =>
                `Slide ${idx + 1} (${String(s.role || '')}): Headline="${String(s.headline || '')}" | Body="${String(s.bodyCopy || '')}"`
            )
            .join('\n')
        : '';

      const activeCreator = getActiveCreatorLabel();
      const designPhotosUiLang = getRequestUiLanguage(req);
      const designPhotosLangDirective = buildAiLanguageDirective({
        uiLanguage: designPhotosUiLang,
        contentLanguage: typeof req.body?.contentLanguage === 'string' ? req.body.contentLanguage : undefined,
        scope: 'script_and_content',
      });
      const promptText = `${designPhotosLangDirective}
You are an elite Instagram Art Director and Typography Designer for ${activeCreator.summary} (${styleDNA?.name || 'Creator Brand'}).

You are given ${validImages.length} uploaded photos in EXACT SLIDE ORDER:
- Image 1 = Slide 1 (Cover Hook)
- Image 2 = Slide 2
...
- Image ${validImages.length} = Slide ${validImages.length} (Closing / CTA)

Target carousel frame: ${targetAspect}.
${aspectLayoutNote}
${topicPrompt ? `Creator topic / story brief: "${String(topicPrompt).trim().slice(0, 600)}"` : 'No custom topic given—read the actual visual story across the uploaded photos in sequence and craft a cohesive, authentic narrative.'}

COPY MODE: ${
        isDraftMode
          ? `USE & POLISH EXISTING DRAFT TEXT BELOW (keep the creator's message per slide, tighten word count if needed so it sits cleanly on each photo, and wrap 1 key word per headline in *asterisks* for accent font contrast when fitting):\n${draftSlidesText}`
          : 'WRITE FRESH EDITORIAL COPY directly inspired by what is happening in each uploaded photo in exact order. Keep headlines punchy (3–8 words max, wrap 1 emotional/key word in *asterisks* so it renders in the paired script or italic accent font!) and body copy concise (0–18 words max so photography breathes).'
      }

AVAILABLE REFERENCE PRESETS:
${presetCatalogText}

${fontRefGuide}
${visualRefGuide}

CRITICAL VISUAL & LEGIBILITY RULES FOR EVERY SINGLE PHOTO:
1. INSPECT EACH PHOTO CAREFULLY: Identify the most important focal regions (faces, eyes, hands, camera/subject, key object) and output them in protectedZones (0–100 normalized x, y, w, h).
2. NEVER BLOCK IMPORTANT SUBJECTS: Place text layers (x, y center coordinates from 12 to 88, maxWidth from 55 to 86) strictly inside clean negative space (sky, dark wall, quiet lower-third shadows, or upper margin) so text NEVER covers faces, eyes, or main focal subjects.
3. GUARANTEE VISIBILITY & CONTRAST:
   - Check the brightness of the exact region where you place text.
   - If the photo behind the text is bright, either pick crisp dark ink (#0F172A) with subtle light/none scrim OR apply a smooth dark directional scrim ('top' if text is at top, 'bottom' if text is at bottom, 'vignette' if centered) with opacity 0.42–0.68 and white/ivory text (#FFFFFF or #F6F3EC) + shadowStrength 0.55–0.8.
   - Keep text cohesive across the whole deck (consistent font family pairing across all slides!).
4. ONLY pick font families from this exact loaded list: ${allowedFontsList}.
5. For each slide return:
   - slideNumber (1..${validImages.length})
   - role (short label like "Cover Hook", "The Shift", "Lesson 01", "Save CTA")
   - headline (plain text with optional *accent* word)
   - bodyCopy (short clean supporting line, or empty string if a minimal cover looks cleaner)
   - visualNote (1 sentence explaining what you saw in this photo, what subject you protected, and why the text is readable there)
   - protectedZones (1–3 boxes of faces/subjects to avoid)
   - scrim ({ type: 'none'|'bottom'|'top'|'vignette'|'full', opacity: 0..0.85, color: '#hex' })
   - textLayers (1–2 layers: required headline, optional body — do NOT include a kicker layer — each with x, y, maxWidth, fontFamily, accentFontFamily, fontSize [20..108], fontWeight [400..800], lineHeight [1.0..1.5], letterSpacing [-0.04..0.16], align ['left'|'center'|'right'], textTransform ['none'|'uppercase'|'lowercase'], italic, color, accentColor, shadowStrength [0..1], backdrop ['none'|'frost'|'solid'], backdropColor, rotation [-6..6]).
6. Also return deckTitle, deckSubtitle, selectedPresetId, and an authentic Instagram caption.`;

      const parts: Array<Record<string, unknown>> = [];
      validImages.forEach((img, idx) => {
        parts.push({ text: `--- PHOTO FOR SLIDE ${idx + 1} ---` });
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        });
      });
      parts.push({ text: promptText });

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          deckTitle: { type: Type.STRING },
          deckSubtitle: { type: Type.STRING },
          selectedPresetId: { type: Type.STRING },
          caption: { type: Type.STRING },
          slides: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                slideNumber: { type: Type.INTEGER },
                role: { type: Type.STRING },
                headline: { type: Type.STRING },
                bodyCopy: { type: Type.STRING },
                visualNote: { type: Type.STRING },
                protectedZones: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      w: { type: Type.NUMBER },
                      h: { type: Type.NUMBER },
                      label: { type: Type.STRING },
                    },
                    required: ['x', 'y', 'w', 'h', 'label'],
                  },
                },
                scrim: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    opacity: { type: Type.NUMBER },
                    color: { type: Type.STRING },
                  },
                  required: ['type', 'opacity', 'color'],
                },
                textLayers: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      role: { type: Type.STRING },
                      text: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      maxWidth: { type: Type.NUMBER },
                      fontFamily: { type: Type.STRING },
                      accentFontFamily: { type: Type.STRING },
                      fontSize: { type: Type.NUMBER },
                      fontWeight: { type: Type.NUMBER },
                      lineHeight: { type: Type.NUMBER },
                      letterSpacing: { type: Type.NUMBER },
                      align: { type: Type.STRING },
                      textTransform: { type: Type.STRING },
                      italic: { type: Type.BOOLEAN },
                      color: { type: Type.STRING },
                      accentColor: { type: Type.STRING },
                      shadowStrength: { type: Type.NUMBER },
                      backdrop: { type: Type.STRING },
                      backdropColor: { type: Type.STRING },
                      rotation: { type: Type.NUMBER },
                    },
                    required: [
                      'role',
                      'text',
                      'x',
                      'y',
                      'maxWidth',
                      'fontFamily',
                      'accentFontFamily',
                      'fontSize',
                      'fontWeight',
                      'align',
                      'color',
                      'accentColor',
                    ],
                  },
                },
              },
              required: ['slideNumber', 'role', 'headline', 'bodyCopy', 'visualNote', 'scrim', 'textLayers'],
            },
          },
        },
        required: ['deckTitle', 'deckSubtitle', 'caption', 'slides'],
      };

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'carousel',
        contents: { parts } as never,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');

      return res.json({
        designResult: parsed,
        model: TIER_2_CREATIVE_MODEL,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10d-2. AI Carousel Layout, Overlap & Orientation Auditor (Gemini 4 Hydrogen — 100% Free Tier)
  app.post('/api/carousels/audit-layout', async (req, res) => {
    try {
      const auditLayoutUiLang = getRequestUiLanguage(req);
      const auditLayoutLangDirective = buildAiLanguageDirective({ uiLanguage: auditLayoutUiLang, scope: 'chat_and_coaching' });
      const { slides, aspectRatio, ecoMode } = req.body ?? {};
      const validSlides = Array.isArray(slides) ? slides.slice(0, 15) : [];

      if (validSlides.length === 0) {
        return res.status(400).json({ error: 'Provide at least 1 carousel slide to inspect.' });
      }

      const route = getModelRouteForTask('carousel', {
        reasoningLevel: getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });
      const ai = getGenAIClient();
      const targetAspect =
        aspectRatio === '3:4'
          ? '3:4 (1080x1440 portrait)'
          : aspectRatio === '16:9'
            ? '16:9 (1920x1080 widescreen)'
            : '4:5 (1080x1350 portrait)';

      const slideSpecsText = validSlides
        .map((s: Record<string, unknown>, idx: number) => {
          const layers = Array.isArray(s.textLayers) ? s.textLayers : [];
          const layerLines = layers
            .map(
              (l: Record<string, unknown>) =>
                `  - id="${String(l.id || '')}" role=${String(l.role || 'custom')} text="${String(l.text || '').slice(0, 120)}" x=${Number(l.x ?? 50)} y=${Number(l.y ?? 50)} maxWidth=${Number(l.maxWidth ?? 80)} fontSize=${Number(l.fontSize ?? 48)} align=${String(l.align || 'center')} rotation=${Number(l.rotation ?? 0)}deg`
            )
            .join('\n');
          const zones = Array.isArray(s.protectedZones) ? s.protectedZones : [];
          const zoneHints =
            zones.length > 0
              ? `\n  Known visual elements: ${zones
                  .slice(0, 6)
                  .map(
                    (z: Record<string, unknown>) =>
                      `"${String(z.label || 'Key Visual')}" [x=${Number(z.x ?? 0)}..${Number(z.x ?? 0) + Number(z.w ?? 20)}, y=${Number(z.y ?? 0)}..${Number(z.y ?? 0) + Number(z.h ?? 20)}]`
                  )
                  .join('; ')}`
              : '';
          const localHints = Array.isArray(s.localIssues) && s.localIssues.length > 0
            ? `  Pre-check hints: ${s.localIssues.map((h: unknown) => String(h)).join(' | ')}`
            : '  Pre-check hints: none';
          return `Slide ${Number(s.slideNumber ?? idx + 1)} (${String(s.role || '')}):\n${layerLines}${zoneHints}\n${localHints}`;
        })
        .join('\n\n');

      const promptText = `You are a Senior Editorial Layout QA Director inspecting ${validSlides.length === 1 ? 'the active slide' : `a ${validSlides.length}-slide`} ${targetAspect} carousel.

You are given the ACTUAL RENDERED COMPOSITE IMAGES of ${validSlides.length === 1 ? 'this slide' : `every slide (in exact Slide 1..${validSlides.length} order)`} PLUS each slide's exact text layer coordinates below.

INSPECT EVERY SINGLE SLIDE VISUALLY AND GEOMETRICALLY FOR:
1. KEY VISUAL ELEMENT OVERLAP & SAFE MARGINS (3% VISUAL ELEMENT BUFFER): Does any text block cover OR sit inside the 3% breathing safe margin around faces, eyes, hands, camera lenses, focal subjects, products, logos, or important visual details in the photo?
   - Whenever a photo or visual subject is present (or listed under Known visual elements), ALWAYS return up to 3 key visual elements in \`detectedKeyElements\` using normalized 0–100% boxes (\`x, y, w, h, label\`).
   - Set \`visualOverlap=true\` whenever any text intersects OR enters the 3% safe margin around any key visual element.
2. FRAME SAFE MARGIN VIOLATIONS (6% SAFE FRAME): Does any text extend outside the 6% safe margin (x < 6%, x > 94%, y < 6%, y > 94%) where Instagram UI icons, swipe dots, or edge cropping would cut off letters?
   - Set \`safeMarginViolation=true\` whenever any text sits outside or grazes the 6% outer margin.
3. TEXT-ON-TEXT OVERLAP: Do any two text layers touch, collide, or overlap each other? Set \`hasOverlap=true\`.
4. TEXT ORIENTATION & READING FLOW:
   - Is any text tilted/rotated awkwardly (beyond subtle intentional tilt), crooked, or out of reading order (Kicker above Headline, Body below Headline)? Set \`orientationOk=false\`.

SLIDE LAYER DATA:
${slideSpecsText}

RULES FOR OUTPUT:
- Be completely honest and specific per slide. If a slide is clean, mark status="clean", hasOverlap=false, visualOverlap=false, safeMarginViolation=false, orientationOk=true, flaggedLayerIds=[], issues=[], and layerFixes=[] (still include \`detectedKeyElements\` when key visual subjects exist in the photo).
- Whenever a slide HAS any visual element overlap / visual-element safe-margin encroachment, 6% frame safe-margin breach, text overlap, or awkward orientation:
  - Set status="issues" (or "warning" for minor polish).
  - Include every offending layer's exact \`id\` in \`flaggedLayerIds\`.
  - List concise, concrete issues in the creator's UI language (1 line each, explicitly calling out which visual element or safe-margin edge is affected).
${auditLayoutLangDirective}
  - Provide exact non-overlapping, safe-margin-compliant (\`x\` [10..90], \`y\` [10..90], \`maxWidth\` [35..82], \`fontSize\` [20..120], \`align\` ['left'|'center'|'right'], \`rotation\` [-4..4]) \`layerFixes\` referencing the exact layer \`id\` that move text cleanly outside every visual element's 3% safe margin.`;

      const parts: Array<Record<string, unknown>> = [{ text: promptText }];
      for (const s of validSlides) {
        if (
          typeof s?.imageData === 'string' &&
          s.imageData.length > 40 &&
          typeof s?.mimeType === 'string' &&
          s.mimeType.startsWith('image/')
        ) {
          parts.push({
            inlineData: {
              mimeType: s.mimeType,
              data: s.imageData,
            },
          });
        }
      }

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          overallStatus: { type: Type.STRING },
          summary: { type: Type.STRING },
          slides: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                slideNumber: { type: Type.INTEGER },
                status: { type: Type.STRING },
                hasOverlap: { type: Type.BOOLEAN },
                visualOverlap: { type: Type.BOOLEAN },
                safeMarginViolation: { type: Type.BOOLEAN },
                orientationOk: { type: Type.BOOLEAN },
                flaggedLayerIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                detectedKeyElements: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      w: { type: Type.NUMBER },
                      h: { type: Type.NUMBER },
                      label: { type: Type.STRING },
                    },
                    required: ['x', 'y', 'w', 'h', 'label'],
                  },
                },
                issues: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                layerFixes: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      x: { type: Type.NUMBER },
                      y: { type: Type.NUMBER },
                      maxWidth: { type: Type.NUMBER },
                      fontSize: { type: Type.NUMBER },
                      align: { type: Type.STRING },
                      rotation: { type: Type.NUMBER },
                    },
                    required: ['id', 'x', 'y', 'rotation'],
                  },
                },
              },
              required: [
                'slideNumber',
                'status',
                'hasOverlap',
                'visualOverlap',
                'safeMarginViolation',
                'orientationOk',
                'flaggedLayerIds',
                'issues',
                'layerFixes',
              ],
            },
          },
        },
        required: ['overallStatus', 'summary', 'slides'],
      };

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'carousel',
        contents: { parts } as never,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');

      return res.json({
        audit: parsed,
        model: TIER_2_CREATIVE_MODEL,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10e. Fetch Public Instagram Embed Metadata + Preview Image for Reference Library (SSRF-safe shortcode allowlist)
  app.post('/api/carousels/fetch-ig-reference', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const match = rawUrl.match(/instagram\.com\/(?:p|reel)\/([A-Za-z0-9_-]{5,32})/i);
      if (!match) {
        return res.status(400).json({
          error: 'Paste a valid public Instagram post or reel link (e.g. https://www.instagram.com/p/...).',
        });
      }

      const shortcode = match[1];
      const igMeta = await fetchRealInstagramPostMetadata(rawUrl);
      let creatorHandle = igMeta?.creatorHandle || '';
      let caption = igMeta?.caption || '';
      let previewImage: { mimeType: string; data: string } | null = null;

      if (igMeta?.rawThumbnailUrl) {
        try {
          const imgResp = await fetch(igMeta.rawThumbnailUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(7000),
          });
          if (imgResp.ok) {
            const arrBuf = await imgResp.arrayBuffer();
            if (arrBuf.byteLength > 100 && arrBuf.byteLength <= 3_500_000) {
              previewImage = {
                mimeType: imgResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg',
                data: Buffer.from(arrBuf).toString('base64'),
              };
            }
          }
        } catch {
          // graceful fallback below
        }
      }

      if (!caption && !previewImage && !creatorHandle) {
        return res.status(422).json({
          error:
            'Could not read public preview data from this Instagram link (it may be private). Upload screenshots directly instead.',
        });
      }

      return res.json({
        shortcode,
        canonicalUrl: igMeta?.canonicalUrl || `https://www.instagram.com/p/${shortcode}/`,
        creatorHandle,
        caption,
        previewImage,
      });
    } catch (err) {
      return res.status(502).json({
        error:
          err instanceof Error
            ? `Could not fetch Instagram preview (${err.message}). You can still upload screenshots directly.`
            : 'Could not fetch Instagram preview. Upload screenshots directly instead.',
      });
    }
  });

  // 10f. Analyze & Save a Creator Font / Visual Style Reference (Gemini 4 Hydrogen)
  app.post('/api/carousels/analyze-style-ref', async (req, res) => {
    try {
      const { role, customName, creatorHandle, sourceUrl, notes, images, ecoMode } = req.body ?? {};
      const validRole = role === 'font' || role === 'visual' || role === 'both' ? role : 'both';
      const validImages = Array.isArray(images)
        ? images
            .filter(
              (img): img is { mimeType: string; data: string } =>
                Boolean(img) &&
                typeof img.mimeType === 'string' &&
                img.mimeType.startsWith('image/') &&
                typeof img.data === 'string' &&
                img.data.length > 40
            )
            .slice(0, 6)
        : [];
      const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 4000) : '';

      if (validImages.length === 0 && cleanNotes.length < 10) {
        return res.status(400).json({
          error: 'Upload at least 1 screenshot, fetch an Instagram preview, or describe the font/color style first.',
        });
      }

      const route = getModelRouteForTask('style-analyze', {
        reasoningLevel: getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });
      const ai = getGenAIClient();
      const allowedFontsList =
        'Oswald, Anton, Barlow Condensed, Montserrat, Syne, Bricolage Grotesque, Plus Jakarta Sans, DM Sans, Playfair Display, Cormorant Garamond, Caveat, Dancing Script, JetBrains Mono';

      const styleRefUiLang = getRequestUiLanguage(req);
      const styleRefLangDirective = buildAiLanguageDirective({ uiLanguage: styleRefUiLang, scope: 'chat_and_coaching' });
      const promptText = `${styleRefLangDirective}
Analyze these creator carousel screenshots and/or style notes to extract a reusable Carousel Typography & Visual Style Reference tagged as role="${validRole}".

${customName ? `User preferred name: "${String(customName).trim().slice(0, 120)}"` : ''}
${creatorHandle ? `Creator handle: "${String(creatorHandle).trim().slice(0, 60)}"` : ''}
${cleanNotes ? `Caption / Font / Color Notes:\n${cleanNotes}` : ''}

Map the visual typography as faithfully as possible to our loaded webfont catalog (ONLY use exact family names from this list):
${allowedFontsList}

Return structured JSON with:
- name: Clean style name (never generic; reflect the typography & visual feel)
- tagline: 1 short descriptive sentence of this look
- headlineFont, accentFont, bodyFont (strictly from the allowed list)
- headlineWeight (400, 500, 600, 700, or 800)
- headlineTransform ('none' | 'uppercase' | 'lowercase')
- headlineLetterSpacing (-0.04 to 0.14)
- headlineSizeRatio (56 to 96)
- bodySizeRatio (26 to 40)
- primaryColor, accentColor, secondaryColor (valid #RRGGBB hex codes matching the reference)
- defaultScrimType ('none' | 'bottom' | 'top' | 'vignette' | 'full')
- defaultScrimOpacity (0.0 to 0.75)
- defaultScrimColor (valid #RRGGBB hex)
- defaultShadowStrength (0.0 to 0.9)
- defaultAlign ('left' | 'center' | 'right')
- placementBias (where text typically sits relative to subjects)
- visualRules (concise art direction instructions for AI photo placement)
- typographyNotes (concise font pairing & contrast rules)`;

      const parts: Array<Record<string, unknown>> = [
        ...validImages.map((img) => ({
          inlineData: {
            mimeType: img.mimeType,
            data: img.data,
          },
        })),
        { text: promptText },
      ];

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          tagline: { type: Type.STRING },
          headlineFont: { type: Type.STRING },
          accentFont: { type: Type.STRING },
          bodyFont: { type: Type.STRING },
          headlineWeight: { type: Type.INTEGER },
          headlineTransform: { type: Type.STRING },
          headlineLetterSpacing: { type: Type.NUMBER },
          headlineSizeRatio: { type: Type.INTEGER },
          bodySizeRatio: { type: Type.INTEGER },
          primaryColor: { type: Type.STRING },
          accentColor: { type: Type.STRING },
          secondaryColor: { type: Type.STRING },
          defaultScrimType: { type: Type.STRING },
          defaultScrimOpacity: { type: Type.NUMBER },
          defaultScrimColor: { type: Type.STRING },
          defaultShadowStrength: { type: Type.NUMBER },
          defaultAlign: { type: Type.STRING },
          placementBias: { type: Type.STRING },
          visualRules: { type: Type.STRING },
          typographyNotes: { type: Type.STRING },
        },
        required: [
          'name',
          'tagline',
          'headlineFont',
          'accentFont',
          'bodyFont',
          'headlineWeight',
          'headlineTransform',
          'headlineLetterSpacing',
          'headlineSizeRatio',
          'bodySizeRatio',
          'primaryColor',
          'accentColor',
          'secondaryColor',
          'defaultScrimType',
          'defaultScrimOpacity',
          'defaultScrimColor',
          'defaultShadowStrength',
          'defaultAlign',
          'placementBias',
          'visualRules',
          'typographyNotes',
        ],
      };

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'style-analyze',
        contents: { parts } as never,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');

      return res.json({
        styleRef: {
          id: `csref-${Date.now()}`,
          isBuiltIn: false,
          createdAt: new Date().toISOString(),
          ...parsed,
          role: validRole,
          creatorHandle: typeof creatorHandle === 'string' ? creatorHandle.trim().slice(0, 80) : '',
          sourceUrl: typeof sourceUrl === 'string' ? sourceUrl.trim().slice(0, 320) : '',
        },
        model: route.primaryModel,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 10g. Instagram Carousel Studio — Generate 3 Slide 01 Hook A/B Variants & Paired Captions
  app.post('/api/carousels/hook-variants', async (req, res) => {
    try {
      const { title, subtitle, formatLabel, slideSummary, styleDNA, ecoMode } = req.body ?? {};
      const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 200) : '';
      const slidesText = typeof slideSummary === 'string' ? slideSummary.trim().slice(0, 2500) : '';
      if (!cleanTitle && !slidesText) {
        return res.status(400).json({ error: 'Provide a carousel deck or Slide 01 copy first.' });
      }

      const { userId: variantUserId, profileId: variantProfileId } =
        resolveBrainRequestIdentity(req);
      const variantBrainContext = await buildBrainContext({
        userId: variantUserId,
        profileId: variantProfileId,
        taskType: 'carousels',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...(typeof styleDNA?.voiceTone === 'string' && styleDNA.voiceTone.trim()
            ? { toneOfVoice: styleDNA.voiceTone.trim() }
            : {}),
        }),
        formatHint: typeof formatLabel === 'string' ? formatLabel : undefined,
      });
      const variantBrainBlock = compileBrainPromptBlock(variantBrainContext);

      const activeCreator = getActiveCreatorLabel();
      const hookVarUiLang = getRequestUiLanguage(req);
      const hookVarLangDirective = buildAiLanguageDirective({
        uiLanguage: hookVarUiLang,
        contentLanguage: variantBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const prompt = `${variantBrainBlock}
${hookVarLangDirective}

You are a viral Instagram Carousel copy strategist for ${activeCreator.summary}.

CAROUSEL DECK:
- Title: ${cleanTitle || 'Untitled Carousel'}
- Subtitle: ${typeof subtitle === 'string' ? subtitle.trim().slice(0, 200) : ''}
- Format: ${typeof formatLabel === 'string' ? formatLabel.trim().slice(0, 120) : 'Story to Actionable Breakdown'}
- Current Slides Overview:
${slidesText || 'No slide details provided yet'}
- Voice DNA: ${styleDNA?.voiceTone || 'Direct, contrarian, grounded, human, zero hype'}

TASK:
Generate exactly 3 distinct Slide 01 cover headline A/B test variants with a matching paired Instagram caption for this carousel:
1. angleLabel: "Curiosity" — creates an open loop viewers must swipe to resolve.
2. angleLabel: "Contrarian" — calls out a common mistake or challenges conventional wisdom sharply.
3. angleLabel: "Minimal" — ultra-short 3-6 word punchy editorial title that looks sleek on a moody photo.

RULES FOR EACH VARIANT:
- coverHeadline: 4–10 words max (you MAY wrap 1–2 emphasis words in *asterisks* like "Why *24fps* Feels Real" to trigger accent script styling).
- coverSubline: 1 crisp teaser line under 12 words pushing the viewer to swipe right.
- pairedCaption: Complete paste-ready Instagram caption matching that exact hook angle, using clean line breaks, emoji bullets if helpful, and a strong Save/Share CTA at the end.
- rationale: 1 brief sentence explaining why this variant lifts saves/swipes.`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'ideas',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            variants: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  angleLabel: { type: Type.STRING },
                  coverHeadline: { type: Type.STRING },
                  coverSubline: { type: Type.STRING },
                  pairedCaption: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: [
                  'id',
                  'angleLabel',
                  'coverHeadline',
                  'coverSubline',
                  'pairedCaption',
                  'rationale',
                ],
              },
            },
          },
          required: ['variants'],
        },
      });

      const trackedModel = getTrackedModelUsed(parsed, TIER_2_CREATIVE_MODEL);
      const rawVariants = Array.isArray(parsed?.variants) ? parsed.variants : [];
      const angles: Array<'Curiosity' | 'Contrarian' | 'Minimal'> = [
        'Curiosity',
        'Contrarian',
        'Minimal',
      ];
      const variants = rawVariants.slice(0, 3).map((raw, idx) => {
        const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const rawAngle = typeof v.angleLabel === 'string' ? v.angleLabel.trim() : '';
        const normalizedAngle =
          rawAngle === 'Contrarian' || rawAngle === 'Minimal' || rawAngle === 'Curiosity'
            ? rawAngle
            : angles[idx] || 'Curiosity';
        return {
          id: typeof v.id === 'string' && v.id.trim() ? v.id.trim().slice(0, 32) : `hook-${idx + 1}`,
          angleLabel: normalizedAngle,
          coverHeadline: String(v.coverHeadline || cleanTitle || 'Your Scroll-Stopping Hook').slice(0, 140),
          coverSubline: String(v.coverSubline || 'Swipe through to see why.').slice(0, 180),
          pairedCaption: String(v.pairedCaption || '').slice(0, 3200),
          rationale: String(v.rationale || '').slice(0, 220),
        };
      });

      const policyVariants = applyBrainPolicyToJson({ variants }, variantBrainContext, {
        skipKeys: ['angleLabel', 'model'],
        stripMarkdownHeadings: true,
      });

      return res.json({ variants: policyVariants.data.variants, model: trackedModel });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 11a. Visual Storyboard & Lighting Diagram — AI Director Blocking Upgrade
  app.post('/api/storyboard/plan', async (req, res) => {
    try {
      const { title, subtitle, framingAndLighting, bRollNeeded, frames, ecoMode } = req.body ?? {};
      const inputFrames = Array.isArray(frames) ? frames.slice(0, 12) : [];
      if (inputFrames.length === 0) {
        return res.status(400).json({ error: 'At least one storyboard beat is required to generate blocking.' });
      }

      const beatSummary = inputFrames
        .map(
          (f: Record<string, unknown>, idx: number) =>
            `Beat ${idx + 1} (${String(f.timeSegment || '')} | ${String(f.section || '')}): Visual="${String(f.visualCue || '').slice(0, 160)}" | Text="${String(f.onScreenText || '').slice(0, 80)}" | Spoken="${String(f.spokenScript || '').slice(0, 160)}"`
        )
        .join('\n');

      const sbPlanIdentity = resolveBrainRequestIdentity(req);
      const sbPlanTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const sbPlanBrainCtx = await buildBrainContext({
        userId: sbPlanIdentity.userId,
        profileId: sbPlanIdentity.profileId,
        taskType: 'storyboard',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: String(title || 'Storyboard Plan').slice(0, 140),
        ...(sbPlanTaxonomy ? { taxonomySelection: sbPlanTaxonomy } : {}),
      });
      const compiledSbPlanBrain = compileBrainPromptBlock(sbPlanBrainCtx);

      const activeCreator = getActiveCreatorLabel();
      const sbPlanUiLang = getRequestUiLanguage(req);
      const sbPlanLangDirective = buildAiLanguageDirective({
        uiLanguage: sbPlanUiLang,
        contentLanguage: sbPlanBrainCtx.dna.contentOutputLanguage,
        scope: 'chat_and_coaching',
      });
      const prompt = `${compiledSbPlanBrain}
${sbPlanLangDirective}

You are a master Visual Storyboard & Framing Director for ${activeCreator.summary}.
Upgrade this 9:16 short-form video into a crisp visual storyboard and practical studio/lighting setup tailored to their niche.

PROJECT: ${String(title || 'Untitled Reel').slice(0, 160)} — ${String(subtitle || '').slice(0, 160)}
CURRENT SETUP NOTES: ${String(framingAndLighting || 'Clean desk or studio setup').slice(0, 500)}
B-ROLL NOTES: ${String(bRollNeeded || '').slice(0, 500)}

BEATS:
${beatSummary}

RULES:
1. Return exactly ${inputFrames.length} framePlans matching each beat index 0..${inputFrames.length - 1}.
2. shotType MUST be one of: ECU, CU, MCU, MS, WS, OTS, POV, TOP_DOWN.
3. cameraMove MUST be one of: Static, Push-In, Slide, Handheld, Whip-Pan, Orbit.
4. splitScreenMode MUST be one of: none, before-after, raw-vs-graded, top-bottom (use a split-screen mode on Beat 1 if it creates a stronger pattern-interrupt hook).
5. framingMood MUST be one of: darkroom-warm, teal-amber, high-contrast, clean-daylight.
6. lightingNodes MUST include 4 to 6 top-down room positions (x: 10..90, y: 10..90, rotationDeg: 0..359, kelvin: 2400..7000, intensity: 10..100, beamAngleDeg: 25..110), always including 1 "subject", 1 "camera", 1 "key", and at least 1 "practical" or "rim".`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'storyboard-plan',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lightingPresetName: { type: Type.STRING },
            framePlans: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  beatIndex: { type: Type.INTEGER },
                  shotType: { type: Type.STRING },
                  cameraMove: { type: Type.STRING },
                  splitScreenMode: { type: Type.STRING },
                  splitLeftLabel: { type: Type.STRING },
                  splitRightLabel: { type: Type.STRING },
                  lightingNote: { type: Type.STRING },
                  bRollNote: { type: Type.STRING },
                  framingMood: { type: Type.STRING },
                },
                required: [
                  'beatIndex',
                  'shotType',
                  'cameraMove',
                  'splitScreenMode',
                  'splitLeftLabel',
                  'splitRightLabel',
                  'lightingNote',
                  'bRollNote',
                  'framingMood',
                ],
              },
            },
            lightingNodes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  kind: { type: Type.STRING },
                  label: { type: Type.STRING },
                  x: { type: Type.INTEGER },
                  y: { type: Type.INTEGER },
                  rotationDeg: { type: Type.INTEGER },
                  kelvin: { type: Type.INTEGER },
                  intensity: { type: Type.INTEGER },
                  beamAngleDeg: { type: Type.INTEGER },
                  lensMm: { type: Type.INTEGER },
                  modifier: { type: Type.STRING },
                },
                required: [
                  'kind',
                  'label',
                  'x',
                  'y',
                  'rotationDeg',
                  'kelvin',
                  'intensity',
                  'beamAngleDeg',
                  'modifier',
                ],
              },
            },
          },
          required: ['lightingPresetName', 'framePlans', 'lightingNodes'],
        },
      });

      const policyPlan = applyBrainPolicyToJson(parsed, sbPlanBrainCtx, {
        skipKeys: [
          'beatIndex',
          'shotType',
          'cameraMove',
          'splitScreenMode',
          'framingMood',
          'kind',
          'x',
          'y',
          'rotationDeg',
          'kelvin',
          'intensity',
          'beamAngleDeg',
          'lensMm',
        ],
      }).data;

      return res.json(policyPlan);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 11b. On-Demand 9:16 Cinema Storyboard Concept Plate powered by Gemini 4 Hydrogen + procedural SVG
  app.post('/api/storyboard/frame-art', async (req, res) => {
    try {
      const {
        projectTitle,
        section,
        shotType,
        cameraMove,
        visualCue,
        lightingNote,
        framingMood,
      } = req.body ?? {};

      const visualDesc =
        typeof visualCue === 'string' && visualCue.trim()
          ? visualCue.trim().slice(0, 500)
          : 'Clean vertical creator visual framing with focused lighting';

      const artSchema = {
        type: Type.OBJECT,
        properties: {
          shotLabel: { type: Type.STRING },
          cameraSpec: { type: Type.STRING },
          lightingCue: { type: Type.STRING },
          foregroundCue: { type: Type.STRING },
          compositionType: { type: Type.STRING },
          primaryHex: { type: Type.STRING },
          accentHex: { type: Type.STRING },
          shadowHex: { type: Type.STRING },
          lightOriginX: { type: Type.INTEGER },
          lightOriginY: { type: Type.INTEGER },
          subjectX: { type: Type.INTEGER },
          subjectY: { type: Type.INTEGER },
        },
        required: [
          'shotLabel',
          'cameraSpec',
          'lightingCue',
          'foregroundCue',
          'compositionType',
          'primaryHex',
          'accentHex',
          'shadowHex',
          'lightOriginX',
          'lightOriginY',
          'subjectX',
          'subjectY',
        ],
      };

      const sbArtIdentity = resolveBrainRequestIdentity(req);
      const sbArtTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const sbArtBrainCtx = await buildBrainContext({
        userId: sbArtIdentity.userId,
        profileId: sbArtIdentity.profileId,
        taskType: 'storyboard',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: `${String(projectTitle || '')} ${String(section || '')}`.trim().slice(0, 120),
        ...(sbArtTaxonomy ? { taxonomySelection: sbArtTaxonomy } : {}),
      });
      const compiledSbArtBrain = compileBrainPromptBlock(sbArtBrainCtx);

      const sbArtUiLang = getRequestUiLanguage(req);
      const sbArtLangDirective = buildAiLanguageDirective({ uiLanguage: sbArtUiLang, scope: 'chat_and_coaching' });
      const parsed = await generateStructuredJson({
        prompt: `${compiledSbArtBrain}\n${sbArtLangDirective}\n\nReturn concise 9:16 storyboard blocking & lighting coordinates for a creator pre-vis card.
Project: ${String(projectTitle || 'Instagram Reel').slice(0, 100)}
Section: ${String(section || 'Hook')} · Shot: ${String(shotType || 'MCU')} (${String(cameraMove || 'Static')})
Visual cue: ${visualDesc}
Lighting: ${String(lightingNote || 'Cool key light + warm practical rim')} · Mood: ${String(framingMood || 'teal-amber')}
Return valid 6-digit hex colors (#RRGGBB), compositionType (one of: wide, close-up, low-angle, overhead, silhouette, detail), and normalized light/subject percentages (15..85).`,
        responseSchema: artSchema,
        task: 'storyboard-art',
      });

      const artDirection: ConceptArtDirection = applyBrainPolicyToJson(
        {
          shotLabel: String(parsed.shotLabel || `${String(shotType || 'MCU')} · ${String(section || 'Beat')}`),
          locationLabel: String(projectTitle || 'STORYBOARD FRAME').slice(0, 34),
          cameraSpec: String(parsed.cameraSpec || `${String(shotType || 'MCU')} · ${String(cameraMove || 'Static')}`),
          lightingCue: String(parsed.lightingCue || lightingNote || 'Sculpted darkroom rim light'),
          foregroundCue: String(parsed.foregroundCue || visualDesc.slice(0, 48)),
          compositionType: (['wide', 'close-up', 'low-angle', 'overhead', 'silhouette', 'detail'].includes(
            String(parsed.compositionType || '')
          )
            ? String(parsed.compositionType)
            : 'wide') as ConceptArtDirection['compositionType'],
          primaryHex: String(parsed.primaryHex || '#1C3C47'),
          accentHex: String(parsed.accentHex || '#F28C28'),
          shadowHex: String(parsed.shadowHex || '#070B0E'),
          lightOriginX: Number(parsed.lightOriginX) || 26,
          lightOriginY: Number(parsed.lightOriginY) || 22,
          subjectX: Number(parsed.subjectX) || 50,
          subjectY: Number(parsed.subjectY) || 55,
        },
        sbArtBrainCtx,
        {
          skipKeys: [
            'compositionType',
            'primaryHex',
            'accentHex',
            'shadowHex',
            'lightOriginX',
            'lightOriginY',
            'subjectX',
            'subjectY',
          ],
        }
      ).data;

      const imageDataUrl = buildSvgConceptArtDataUrl(artDirection);
      return res.json({
        imageDataUrl,
        mimeType: 'image/svg+xml',
        model: PRIMARY_MODEL,
        artDirection,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 11c. Storyboard Studio Pro — AI Auto-Organize messy memos/cues into ADHD Beat Lanes + Magnetic Flow
  app.post('/api/storyboard/organize', async (req, res) => {
    try {
      const { title, subtitle, items, ecoMode } = req.body ?? {};
      const rawItems = Array.isArray(items) ? items.slice(0, 60) : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ error: 'Add at least one card to the canvas before auto-organizing.' });
      }

      const compactCards = rawItems.map((it: Record<string, unknown>, idx: number) => ({
        id: String(it.id || `item-${idx}`).slice(0, 120),
        kind: String(it.kind || 'memo'),
        title: String(it.title || 'Untitled').slice(0, 120),
        body: String(it.body || '').slice(0, 260),
        linkedSecond: typeof it.linkedSecond === 'number' ? it.linkedSecond : null,
        shotSize: typeof it.shotSize === 'string' ? it.shotSize : null,
      }));

      const cardListText = compactCards
        .map(
          (c) =>
            `- id="${c.id}" kind="${c.kind}" title="${c.title}" notes="${c.body}" sec=${c.linkedSecond ?? 'none'} shot=${c.shotSize ?? 'none'}`
        )
        .join('\n');

      const sbOrgIdentity = resolveBrainRequestIdentity(req);
      const sbOrgTaxonomy = extractTaxonomySelectionFromBody(req.body);
      const sbOrgBrainCtx = await buildBrainContext({
        userId: sbOrgIdentity.userId,
        profileId: sbOrgIdentity.profileId,
        taskType: 'storyboard',
        creatorDna: buildBrainDnaInputFromRequest(req),
        goalHint: String(title || 'Storyboard Organize').slice(0, 140),
        ...(sbOrgTaxonomy ? { taxonomySelection: sbOrgTaxonomy } : {}),
      });
      const compiledSbOrgBrain = compileBrainPromptBlock(sbOrgBrainCtx);

      const sbOrgUiLang = getRequestUiLanguage(req);
      const sbOrgLangDirective = buildAiLanguageDirective({ uiLanguage: sbOrgUiLang, scope: 'chat_and_coaching' });
      const prompt = `${compiledSbOrgBrain}
${sbOrgLangDirective}

You are a calm, ultra-structured film director helping a solo creator organize messy storyboard cards into clear narrative beat lanes.
PROJECT: ${String(title || 'Untitled Storyboard').slice(0, 140)} — ${String(subtitle || '').slice(0, 140)}

CARDS TO ORGANIZE:
${cardListText}

RULES:
1. Return an assignment for EVERY single card id provided above.
2. lane MUST be exactly one of: "hook", "setup", "escalation", "payoff".
   - "hook": 0-4s visual interrupt, core hook question, opening shock.
   - "setup": lighting direction, camera/lens setup, framing context, checklist prep.
   - "escalation": B-roll proof, middle steps, tension, macro inserts, tutorial progression.
   - "payoff": final twist, result comparison, retention takeaway, call to action.
3. suggestedTags: 1 to 3 short lowercase production keywords per card (e.g. "b-roll", "key light", "hook").
4. connectors: propose up to ${Math.min(8, Math.max(1, compactCards.length - 1))} sequential flow arrows connecting logical cards from earlier lanes to later lanes (or within a lane), using exact card ids from above and a crisp 1-3 word transition label (e.g. "Cut to", "Match Cut", "B-Roll Proof", "Payoff").`;

      const parsed = await generateStructuredJson({
        prompt,
        task: 'storyboard-organize',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            assignments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  lane: { type: Type.STRING },
                  suggestedTags: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['id', 'lane'],
              },
            },
            connectors: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fromItemId: { type: Type.STRING },
                  toItemId: { type: Type.STRING },
                  label: { type: Type.STRING },
                },
                required: ['fromItemId', 'toItemId', 'label'],
              },
            },
          },
          required: ['summary', 'assignments', 'connectors'],
        },
      });

      const validLanes = new Set(['hook', 'setup', 'escalation', 'payoff']);
      const rawAssignments = Array.isArray(parsed.assignments)
        ? (parsed.assignments as Array<Record<string, unknown>>).map((a) => ({
            ...a,
            lane: validLanes.has(String(a?.lane || '').toLowerCase())
              ? String(a.lane).toLowerCase()
              : 'setup',
          }))
        : [];

      const policyOrganized = applyBrainPolicyToJson(
        {
          model: PRIMARY_MODEL,
          summary:
            typeof parsed.summary === 'string'
              ? parsed.summary
              : 'Organized canvas into clean narrative lanes.',
          assignments: rawAssignments,
          connectors: Array.isArray(parsed.connectors) ? parsed.connectors : [],
        },
        sbOrgBrainCtx,
        {
          skipKeys: ['model', 'lane', 'fromItemId', 'toItemId'],
        }
      ).data;

      return res.json(policyOrganized);
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 16. Scene Director: Generate A-to-Z Location-Aware Cinematic Scene Plan
  app.post('/api/scenes/generate', async (req, res) => {
    try {
      const {
        location,
        workoutPreset,
        exercises,
        vibe,
        targetDurationSeconds,
        directorNotes,
        ecoMode,
      } = req.body ?? {};

      const activeLocation: SceneLocation =
        location && typeof location === 'object' && Array.isArray((location as SceneLocation).zones) && (location as SceneLocation).zones.length > 0
          ? (location as SceneLocation)
          : DEFAULT_TWO_FLOOR_GYM_LOCATION;

      const safePreset: WorkoutPresetId = WORKOUT_PRESETS.some((p) => p.id === workoutPreset)
        ? (workoutPreset as WorkoutPresetId)
        : 'push';
      const presetMeta = WORKOUT_PRESETS.find((p) => p.id === safePreset) || WORKOUT_PRESETS[0];

      const safeVibe: SceneVibeId = SCENE_VIBES.some((v) => v.id === vibe)
        ? (vibe as SceneVibeId)
        : 'moody-darkroom';
      const vibeMeta = SCENE_VIBES.find((v) => v.id === safeVibe) || SCENE_VIBES[0];

      const cleanExercises = Array.isArray(exercises)
        ? exercises
            .slice(0, 12)
            .map((e) => sanitizeBrandFreeText(e, 80))
            .filter(Boolean)
        : presetMeta.defaultExercises;
      const finalExercises = cleanExercises.length > 0 ? cleanExercises : presetMeta.defaultExercises;
      const safeDuration = Math.max(15, Math.min(180, Math.round(Number(targetDurationSeconds) || 45)));
      const cleanNotes = sanitizeBrandFreeText(directorNotes, 500);

      const zoneGuide = activeLocation.zones
        .map(
          (z) =>
            `- zoneId: "${z.id}" | Name: ${z.name} | Floor ${z.floor} | 3D Bounds Center(x=${z.bounds.x}, z=${z.bounds.z}, w=${z.bounds.width}, d=${z.bounds.depth}) | Lighting: ${z.lightingProfile} | Equipment: ${z.equipment.join(', ')} | Signature Angles: ${z.signatureAngles.join('; ')}`
        )
        .join('\n');

      const sceneGenUiLang = getRequestUiLanguage(req);
      const sceneGenLangDirective = buildAiLanguageDirective({ uiLanguage: sceneGenUiLang, scope: 'chat_and_coaching' });
      const prompt = compactPromptWhitespace(`${sceneGenLangDirective}
You are an elite Commercial Director of Photography & Solo Cinematographer designing an extraordinary, A-to-Z 9:16 vertical cinematic shoot plan inside a mapped real-world location.

CRITICAL BRAND-FREE RULE: NEVER mention any commercial gym chain name or logo (no "Basic-Fit", "McFIT", "Planet Fitness", or any brand logo). Refer only to clean architecture, steel, glass, light, and equipment.

ACTIVE LOCATION: ${sanitizeBrandFreeText(activeLocation.name, 120)} (${activeLocation.floors} floor(s))
MAPPED 3D ZONES (you MUST assign every shot's zoneId to one of these exact zoneId strings and place cameraPos/targetPos inside or looking toward that zone's 3D bounds; Floor 1 base Y=0..3.4, Floor 2 base Y=5.2..8.5):
${zoneGuide}

SHOOT BRIEF:
- Workout / Split: ${presetMeta.label}
- Planned Exercises / Beats: ${finalExercises.join(', ')}
- Target Cinematic Vibe: ${vibeMeta.label} (${vibeMeta.description} | Lighting: ${vibeMeta.lightingCue})
- Target Edit Duration: ~${safeDuration} seconds
${cleanNotes ? `- Creator Special Notes: ${cleanNotes}` : ''}

DESIGN REQUIREMENTS:
1. Generate 10 to 12 sequenced A-to-Z shots flowing through phases: "Arrival & Environment", "Setup & Tension", "Peak Effort", "Creative Cutaway", and "Outro & Payoff".
2. Cover EVERY cinematic angle type across the sequence: "wide", "close-up", "detail", "head-frame", "light-frame", "environment", "transition", and AT LEAST 3 mind-bending "impossible" creative angles (e.g., camera tucked behind moving weight-stack plates, peeking through revolving turnstile steel bars, wedged between heavy dumbbells on the lower rack, flush against glass/counter reflections, Floor 2 mezzanine balustrade God-view drop, or starry-ceiling upward silhouette).
3. Every shot MUST be practically filmable solo with an iPhone / mirrorless camera + mini tripod / floor prop / railing clamp (give a concrete soloRigTip).
4. Provide exact 3D cameraPos {x,y,z} and targetPos {x,y,z} aligned with the zone's bounds and floor height.`);

      const forceRefresh = Boolean(req.body?.forceRefresh || getActiveAiRouterContext().forceRefresh);
      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';

      const cachedScene = await runWithPersistentAiCache({
        taskType: 'scene-plan',
        normalizedInput: {
          uiLanguage: sceneGenUiLang,
          locationName: activeLocation.name,
          zoneIds: activeLocation.zones.map((z) => z.id),
          workoutPreset: safePreset,
          exercises: finalExercises,
          vibe: safeVibe,
          duration: safeDuration,
          directorNotes: cleanNotes,
        },
        promptVersion: 'v1',
        voiceDnaVersion,
        ttlMs: 24 * 60 * 60 * 1000,
        forceRefresh,
        modelUsedHint: TIER_2_CREATIVE_MODEL,
        execute: async () => {
          const raw = (await generateStructuredJson({
            prompt,
            task: 'scene-plan',
            ecoMode: Boolean(ecoMode),
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                subtitle: { type: Type.STRING },
                directorNotes: { type: Type.STRING },
                visualStoryArc: { type: Type.STRING },
                lightingBlueprint: { type: Type.STRING },
                shots: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      timecode: { type: Type.STRING },
                      phase: { type: Type.STRING },
                      title: { type: Type.STRING },
                      exerciseOrBeat: { type: Type.STRING },
                      category: { type: Type.STRING },
                      isImpossibleAngle: { type: Type.BOOLEAN },
                      zoneId: { type: Type.STRING },
                      cameraPos: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          z: { type: Type.NUMBER },
                        },
                        required: ['x', 'y', 'z'],
                      },
                      targetPos: {
                        type: Type.OBJECT,
                        properties: {
                          x: { type: Type.NUMBER },
                          y: { type: Type.NUMBER },
                          z: { type: Type.NUMBER },
                        },
                        required: ['x', 'y', 'z'],
                      },
                      cameraPlacement: { type: Type.STRING },
                      lensAndSettings: { type: Type.STRING },
                      lightingDirection: { type: Type.STRING },
                      movementAndAction: { type: Type.STRING },
                      foregroundTrick: { type: Type.STRING },
                      soundCue: { type: Type.STRING },
                      soloRigTip: { type: Type.STRING },
                      onScreenText: { type: Type.STRING },
                    },
                    required: [
                      'timecode',
                      'phase',
                      'title',
                      'exerciseOrBeat',
                      'category',
                      'isImpossibleAngle',
                      'zoneId',
                      'cameraPos',
                      'targetPos',
                      'cameraPlacement',
                      'lensAndSettings',
                      'lightingDirection',
                      'movementAndAction',
                      'foregroundTrick',
                      'soundCue',
                      'soloRigTip',
                    ],
                  },
                },
              },
              required: ['title', 'subtitle', 'directorNotes', 'visualStoryArc', 'lightingBlueprint', 'shots'],
            },
          })) as Record<string, unknown>;

          const plan = normalizeAiScenePlan(raw, {
            location: activeLocation,
            workoutPreset: safePreset,
            exercises: finalExercises,
            vibe: safeVibe,
            targetDurationSeconds: safeDuration,
          });
          return { data: plan, modelUsed: TIER_2_CREATIVE_MODEL };
        },
      });

      if (cachedScene.cached) {
        recordAiRouterCacheHit({
          byokApiKey: getActiveAiRouterContext().byokApiKey,
          task: 'scene-plan',
          modelUsed: cachedScene.modelUsed,
        });
      }

      return res.json({
        scenePlan: cachedScene.data,
        cached: cachedScene.cached,
        aiCalls: cachedScene.cached ? 0 : 1,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 17. Scene Director: Multimodal Location Scanner (Images / Video Keyframes -> Brand-Free 3D Location Map)
  app.post('/api/scenes/scan-location', async (req, res) => {
    try {
      const { images, locationName, ecoMode } = req.body ?? {};
      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: 'Upload at least 1 photo or walkthrough clip to scan a location.' });
      }

      const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
      const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      let totalChars = 0;

      for (const item of images.slice(0, 6)) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as { base64?: unknown; mimeType?: unknown };
        const base64 = typeof obj.base64 === 'string' ? obj.base64.trim() : '';
        const rawMime = typeof obj.mimeType === 'string' ? obj.mimeType.toLowerCase().trim() : 'image/jpeg';
        if (!base64 || base64.length < 40 || !allowedMimes.has(rawMime)) continue;
        totalChars += base64.length;
        if (totalChars > 14_000_000) break;
        imageParts.push({
          inlineData: {
            mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
            data: base64,
          },
        });
      }

      if (imageParts.length === 0) {
        return res.status(400).json({ error: 'Please provide valid JPEG, PNG, or WebP location frames.' });
      }

      const safeRequestedName = sanitizeBrandFreeText(locationName, 100);
      const ai = getGenAIClient();
      const route = getModelRouteForTask('scene-scan', {
        reasoningLevel: getRequestReasoningLevel(),
        ecoMode: Boolean(ecoMode),
      });

      const scanLocUiLang = getRequestUiLanguage(req);
      const scanLocLangDirective = buildAiLanguageDirective({ uiLanguage: scanLocUiLang, scope: 'chat_and_coaching' });
      const prompt = compactPromptWhitespace(`${scanLocLangDirective}
You are an Architectural Location Scout & Cinematographer mapping a filming space from walkthrough frames into an interactive 3D floorplan.

CRITICAL BRAND-FREE RULE: NEVER output any commercial gym chain name or brand logo (no "Basic-Fit", "McFIT", etc.). Give the space a clean neutral architectural title.
${safeRequestedName ? `REQUESTED LOCATION NAME: ${safeRequestedName}` : ''}

Inspect every image carefully and map 4 to 8 distinct architectural filming zones across 1 or 2 floors:
- For each zone, provide: name, floor (1 or 2), zoneType (one of: exterior, entrance, lounge, cardio, free-weights, turf, machines, mezzanine, custom), non-overlapping 3D floor bounds {x: -16..16, z: -12..12, width: 6..18, depth: 5..12}, lightingProfile, description, equipment (list of visible objects/machines/architecture), and signatureAngles (2 creative filming angles unique to that exact spot).`);

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          zones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                floor: { type: Type.INTEGER },
                zoneType: { type: Type.STRING },
                bounds: {
                  type: Type.OBJECT,
                  properties: {
                    x: { type: Type.NUMBER },
                    z: { type: Type.NUMBER },
                    width: { type: Type.NUMBER },
                    depth: { type: Type.NUMBER },
                  },
                  required: ['x', 'z', 'width', 'depth'],
                },
                lightingProfile: { type: Type.STRING },
                description: { type: Type.STRING },
                equipment: { type: Type.ARRAY, items: { type: Type.STRING } },
                signatureAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'name',
                'floor',
                'zoneType',
                'bounds',
                'lightingProfile',
                'description',
                'equipment',
                'signatureAngles',
              ],
            },
          },
        },
        required: ['name', 'subtitle', 'zones'],
      };

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'scene-scan',
        contents: { parts: [...imageParts, { text: prompt }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      } as any);
      const parsed = parseStructuredJsonResponse(response.text ?? '');
      if (!parsed) {
        throw new Error('Could not map this location from the uploaded visuals.');
      }

      const location = normalizeScannedLocation(parsed, safeRequestedName || 'Custom Scanned Space');
      return res.json({ location });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 18. Scene Director: On-Demand 9:16 Cinema Blocking Concept Plate powered by Gemini 4 Hydrogen
  app.post('/api/scenes/concept-still', async (req, res) => {
    try {
      const {
        shotTitle,
        exerciseOrBeat,
        zoneName,
        cameraPlacement,
        lightingDirection,
        foregroundTrick,
        vibeLabel,
      } = req.body ?? {};

      const cleanTitle = sanitizeBrandFreeText(shotTitle, 140);
      const cleanPlacement = sanitizeBrandFreeText(cameraPlacement, 320);
      if (!cleanTitle && !cleanPlacement) {
        return res.status(400).json({ error: 'Shot details are required to generate a concept plate.' });
      }

      const forceRefresh = Boolean(req.body?.forceRefresh || getActiveAiRouterContext().forceRefresh);
      const artSchema = {
        type: Type.OBJECT,
        properties: {
          shotLabel: { type: Type.STRING },
          cameraSpec: { type: Type.STRING },
          lightingCue: { type: Type.STRING },
          foregroundCue: { type: Type.STRING },
          compositionType: { type: Type.STRING },
          primaryHex: { type: Type.STRING },
          accentHex: { type: Type.STRING },
          shadowHex: { type: Type.STRING },
          lightOriginX: { type: Type.INTEGER },
          lightOriginY: { type: Type.INTEGER },
          subjectX: { type: Type.INTEGER },
          subjectY: { type: Type.INTEGER },
        },
        required: [
          'shotLabel',
          'cameraSpec',
          'lightingCue',
          'foregroundCue',
          'compositionType',
          'primaryHex',
          'accentHex',
          'shadowHex',
          'lightOriginX',
          'lightOriginY',
          'subjectX',
          'subjectY',
        ],
      };

      const conceptStillUiLang = getRequestUiLanguage(req);
      const conceptStillLangDirective = buildAiLanguageDirective({ uiLanguage: conceptStillUiLang, scope: 'chat_and_coaching' });
      const cachedStill = await runWithPersistentAiCache({
        taskType: 'scene-concept-still',
        normalizedInput: {
          uiLanguage: conceptStillUiLang,
          cleanTitle,
          exerciseOrBeat: sanitizeBrandFreeText(exerciseOrBeat, 100),
          zoneName: sanitizeBrandFreeText(zoneName, 100),
          cleanPlacement,
          lightingDirection: sanitizeBrandFreeText(lightingDirection, 220),
          foregroundTrick: sanitizeBrandFreeText(foregroundTrick, 220),
          vibeLabel: sanitizeBrandFreeText(vibeLabel, 80),
        },
        promptVersion: 'v1',
        voiceDnaVersion: 'vdna:na',
        ttlMs: 24 * 60 * 60 * 1000,
        forceRefresh,
        modelUsedHint: TIER_2_CREATIVE_MODEL,
        execute: async () => {
          const parsed = await generateStructuredJson({
            prompt: `${conceptStillLangDirective}
Return concise 9:16 cinema blocking & lighting art direction for a brand-free scene pre-vis plate.
Scene: ${cleanTitle} (${sanitizeBrandFreeText(exerciseOrBeat, 100)})
Zone: ${sanitizeBrandFreeText(zoneName, 100) || 'Clean studio environment'}
Camera placement: ${cleanPlacement}
Foreground depth: ${sanitizeBrandFreeText(foregroundTrick, 220) || 'Clean architectural leading lines'}
Lighting & look: ${sanitizeBrandFreeText(lightingDirection, 220) || 'Moody rim light and sculpted shadows'} · Vibe: ${sanitizeBrandFreeText(vibeLabel, 80) || 'Moody Darkroom'}
Return valid 6-digit hex colors (#RRGGBB), compositionType (wide, close-up, low-angle, overhead, silhouette, detail), and normalized light/subject percentages (15..85).`,
            responseSchema: artSchema,
            task: 'storyboard-art',
          });

          const artDirection: ConceptArtDirection = {
            shotLabel: sanitizeBrandFreeText(String(parsed.shotLabel || cleanTitle), 44),
            locationLabel: sanitizeBrandFreeText(String(zoneName || 'ARCHITECTURAL SET'), 34),
            cameraSpec: sanitizeBrandFreeText(String(parsed.cameraSpec || cleanPlacement), 44),
            lightingCue: sanitizeBrandFreeText(
              String(parsed.lightingCue || lightingDirection || 'Moody rim light'),
              52
            ),
            foregroundCue: sanitizeBrandFreeText(
              String(parsed.foregroundCue || foregroundTrick || 'Clean foreground depth'),
              52
            ),
            compositionType: (['wide', 'close-up', 'low-angle', 'overhead', 'silhouette', 'detail'].includes(
              String(parsed.compositionType || '')
            )
              ? String(parsed.compositionType)
              : 'low-angle') as ConceptArtDirection['compositionType'],
            primaryHex: String(parsed.primaryHex || '#1C3C47'),
            accentHex: String(parsed.accentHex || '#F28C28'),
            shadowHex: String(parsed.shadowHex || '#070B0E'),
            lightOriginX: Number(parsed.lightOriginX) || 28,
            lightOriginY: Number(parsed.lightOriginY) || 20,
            subjectX: Number(parsed.subjectX) || 50,
            subjectY: Number(parsed.subjectY) || 56,
          };

          const imageDataUrl = buildSvgConceptArtDataUrl(artDirection);
          return {
            data: { imageDataUrl, artDirection },
            modelUsed: TIER_2_CREATIVE_MODEL,
          };
        },
      });

      if (cachedStill.cached) {
        recordAiRouterCacheHit({
          byokApiKey: getActiveAiRouterContext().byokApiKey,
          task: 'storyboard-art',
          modelUsed: cachedStill.modelUsed,
        });
      }

      return res.json({
        imageDataUrl: cachedStill.data.imageDataUrl,
        mimeType: 'image/svg+xml',
        artDirection: cachedStill.data.artDirection,
        cached: cachedStill.cached,
        aiCalls: cachedStill.cached ? 0 : 1,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 19. Hands-Free Voice & Command Director Turn powered exclusively by Gemini 4 Hydrogen
  app.post('/api/director/voice-turn', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType,
        text,
        rolePreset,
        styleSummary,
        activeScriptSummary,
        notesCount,
        reasoningLevel,
        history,
      } = req.body ?? {};

      const hasAudio = typeof audioBase64 === 'string' && audioBase64.trim().length > 24;
      const hasText = typeof text === 'string' && text.trim().length > 0;
      if (!hasAudio && !hasText) {
        return res.status(400).json({ error: 'Record a voice message or type a director command first.' });
      }

      const level = normalizeReasoningLevel(
        reasoningLevel ?? getRequestReasoningLevel(),
        'LOW'
      );

      const studioContextLines = [
        typeof styleSummary === 'string' && styleSummary.trim()
          ? `Active Style DNA: ${styleSummary.slice(0, 650)}`
          : '',
        typeof activeScriptSummary === 'string' && activeScriptSummary.trim()
          ? `Currently Open Script in Script Studio: ${activeScriptSummary.slice(0, 650)}`
          : '',
        typeof notesCount === 'number' ? `Saved Idea Notes count: ${notesCount}` : '',
        `Current AI Reasoning Level: ${level}`,
      ]
        .filter(Boolean)
        .join('\n');

      const activeCreator = getActiveCreatorLabel();
      const voiceTurnLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        scope: 'chat_and_coaching',
      });
      const systemInstruction = `${buildDirectorRoleInstruction(
        typeof rolePreset === 'string' ? rolePreset : 'script-director'
      )}\n${voiceTurnLangDirective}\n${studioContextLines}\n\nYou are the hands-free Creative Director for ${activeCreator.summary} inside MR Studio. Keep spoken replies concise (2-4 sharp sentences), energetic, and natural.\nIMPORTANT — STUDIO COMMAND TOOLS:\n- Use create_idea_note whenever the creator asks to save a note, jot down an idea, or set a reminder.\n- Use update_active_script whenever the creator asks to change the title, goal, Beat 1 on-screen hook, spoken hook, or caption of their open script.\n- Use navigate_studio_tab whenever the creator asks to open or switch tabs.\n- Use send_to_brainstorm whenever the creator asks to send a pitched idea into Brainstorm.\n- Use toggle_ultra_eco_mode whenever the creator asks to toggle fast/low vs deep/high reasoning mode.`;

      const ai = getGenAIClient();
      let userTranscript = hasText ? String(text).trim().slice(0, 2000) : '';

      const userParts: Array<Record<string, unknown>> = [];
      if (hasAudio) {
        const safeMime = normalizeAudioMimeType(
          typeof mimeType === 'string' ? mimeType : 'audio/webm'
        );
        userParts.push({
          inlineData: {
            mimeType: safeMime,
            data: audioBase64.trim(),
          },
        });
        userParts.push({
          text:
            userTranscript ||
            'Listen to the creator’s spoken voice note, respond as their Creative Director, and invoke any studio tool they requested.',
        });
      } else {
        userParts.push({ text: userTranscript });
      }

      const recentHistory = trimChatHistoryForBudget(Array.isArray(history) ? history : [], {
        maxMessages: 6,
        maxCharsPerMessage: 900,
        maxTotalChars: 4200,
      }).map((m) => ({
        role: m.role,
        parts: [{ text: m.text }],
      }));

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'voice-turn',
        contents: [
          ...recentHistory,
          { role: 'user', parts: userParts },
        ] as never,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: LIVE_VOICE_TOOLS }],
        },
      } as any);

      const toolCalls = (response.functionCalls ?? []).map((call, idx) => ({
        id: call.id || `call-${Date.now()}-${idx}`,
        name: call.name || '',
        args: (call.args as Record<string, unknown>) || {},
      }));

      let replyText = (response.text ?? '').trim();
      if (!replyText && toolCalls.length > 0) {
        const summaryNames = toolCalls.map((c) => c.name.replace(/_/g, ' ')).join(', ');
        replyText = `Done — executed ${summaryNames} in YouTuMax Studio.`;
      }

      if (!userTranscript && hasAudio) {
        userTranscript = 'Voice recording sent to AI Director';
      }

      return res.json({
        transcript: userTranscript,
        reply: replyText || 'Ready for your next take.',
        toolCalls,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 20. Natural Studio Voice TTS via aiRouter.executeTtsCall (AI Studio v1beta + browser speech fallback)
  app.post('/api/audio/tts', async (req, res) => {
    try {
      const { text, voiceName, style } = req.body ?? {};
      const cleanText = typeof text === 'string' ? text.trim().slice(0, 1200) : '';
      if (!cleanText) {
        return res.status(400).json({ error: 'Text is required for studio voice playback.' });
      }
      const ttsResult = await executeTtsCall({
        text: cleanText,
        voiceName: typeof voiceName === 'string' ? voiceName : undefined,
        style: typeof style === 'string' ? style : undefined,
      });
      if (!ttsResult.ok || !ttsResult.audioBase64) {
        return res.json({
          audioBase64: null,
          mimeType: null,
          voiceName: ttsResult.voiceName,
          modelUsed: ttsResult.modelUsed,
          providerUsed: ttsResult.providerUsed,
          fallbackToBrowserSpeech: true,
          reason: ttsResult.reason || 'Falling back to browser Web Speech.',
        });
      }
      return res.json({
        audioBase64: ttsResult.audioBase64,
        mimeType: ttsResult.mimeType || 'audio/wav',
        voiceName: ttsResult.voiceName,
        modelUsed: ttsResult.modelUsed,
        providerUsed: ttsResult.providerUsed,
        fallbackToBrowserSpeech: false,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 21. Director's Eye Live Camera Frame Critique (Filming Mode)
  app.post('/api/director/check-frame', async (req, res) => {
    try {
      const { imageBase64, mimeType, beatContext, aspectRatio } = req.body ?? {};
      if (typeof imageBase64 !== 'string' || imageBase64.trim().length < 80) {
        return res.status(400).json({ error: 'Capture a camera frame first.' });
      }
      const ai = getGenAIClient();
      const cleanData = imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const safeMime =
        typeof mimeType === 'string' && /^image\/(jpeg|png|webp)$/.test(mimeType)
          ? mimeType
          : 'image/jpeg';

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'director-vision',
        contents: {
          parts: [
            { inlineData: { mimeType: safeMime, data: cleanData } },
            {
              text: `You are a cinematic DP (Director of Photography) inspecting a live solo-creator camera frame (${aspectRatio || '9:16 Instagram Reel'}).
${buildAiLanguageDirective({ uiLanguage: getRequestUiLanguage(req), scope: 'all_fields' })}
Active shot / beat: ${typeof beatContext === 'string' ? beatContext.slice(0, 400) : 'A-roll talking head / solo cinematic frame'}.
Evaluate headroom, eye-line, key-light contrast, background clutter, and whether the subject clears Instagram Reels right-side buttons and bottom caption safe zone.
Return JSON with:
- score (integer 0-100)
- verdict (2-4 words, e.g. "Tighten Headroom & Key")
- spokenCallout (1-2 crisp direct sentences to speak aloud on set, max 28 words)
- fixes (array of 3 short, ultra-specific physical camera/light adjustments)`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER },
              verdict: { type: Type.STRING },
              spokenCallout: { type: Type.STRING },
              fixes: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['score', 'verdict', 'spokenCallout', 'fixes'],
          },
        },
      } as any);

      const parsed = JSON.parse((response.text || '{}').trim());
      return res.json({
        score: Math.max(0, Math.min(100, Number(parsed.score) || 75)),
        verdict: String(parsed.verdict || 'Frame Checked'),
        spokenCallout: String(
          parsed.spokenCallout || 'Frame looks solid — tighten your headroom slightly and lean toward your key light.'
        ),
        fixes: Array.isArray(parsed.fixes)
          ? parsed.fixes.map((f: unknown) => String(f)).slice(0, 4)
          : [],
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22. One-Shoot Campaign Multiplier (1 Script -> Companion 7-Slide Carousel + 3 Trial Hooks + 3 Story Teasers)
  app.post('/api/campaign/multiply', async (req, res) => {
    try {
      const { script, styleSummary, viralFormulaBias } = req.body ?? {};
      if (!script || typeof script.title !== 'string') {
        return res.status(400).json({ error: 'Select an active script to multiply.' });
      }
      const ai = getGenAIClient();
      const beatsText = Array.isArray(script.timeline)
        ? script.timeline
            .slice(0, 10)
            .map((b: { beatName?: string; spokenAudio?: string; visualAction?: string }) =>
              `${b.beatName || 'Beat'}: ${b.spokenAudio || ''} [Visual: ${b.visualAction || ''}]`
            )
            .join('\n')
        : '';

      const activeCreator = getActiveCreatorLabel();
      const multiplyUiLang = getRequestUiLanguage(req);
      const multiplyLangDirective = buildAiLanguageDirective({
        uiLanguage: multiplyUiLang,
        contentLanguage:
          typeof (req.body as Record<string, unknown> | undefined)?.contentOutputLanguage === 'string'
            ? String((req.body as Record<string, unknown>).contentOutputLanguage)
            : null,
        scope: 'script_and_content',
      });
      const prompt = `${multiplyLangDirective}

Turn this single Instagram Reel script for ${activeCreator.summary} into a complete cohesive multi-format Instagram campaign bundle.
Script Title: ${script.title}
Category: ${script.category || activeCreator.niche}
Goal: ${script.goal || ''}
Visual Vibe: ${script.lightingVisualVibe || ''}
Timeline Beats:
${beatsText}
${styleSummary ? `\nCreator Style DNA: ${String(styleSummary).slice(0, 500)}` : ''}
${viralFormulaBias ? `\n${String(viralFormulaBias).slice(0, 700)}` : ''}

Return strictly valid JSON with:
1. carouselTitle: punchy title for a 7-slide companion Instagram Photo Carousel
2. carouselSlides: array of exactly 7 objects ({ slideNumber, role, headline, body, visualCue }) written for high saves & swipes (short punchy editorial headlines <= 8 words, concise body <= 18 words)
3. trialHooks: array of exactly 3 alternative opening hooks for Instagram Trial Reels A/B testing ({ angle, visualOpener, spokenHook, whyItWorks })
4. storyTeasers: array of exactly 3 Instagram Story teaser slides ({ frameLabel, overlayCopy, interactiveSticker }) to drive traffic to the main Reel`;

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'script-generate',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              carouselTitle: { type: Type.STRING },
              carouselSlides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    slideNumber: { type: Type.INTEGER },
                    role: { type: Type.STRING },
                    headline: { type: Type.STRING },
                    body: { type: Type.STRING },
                    visualCue: { type: Type.STRING },
                  },
                  required: ['slideNumber', 'role', 'headline', 'body', 'visualCue'],
                },
              },
              trialHooks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    angle: { type: Type.STRING },
                    visualOpener: { type: Type.STRING },
                    spokenHook: { type: Type.STRING },
                    whyItWorks: { type: Type.STRING },
                  },
                  required: ['angle', 'visualOpener', 'spokenHook', 'whyItWorks'],
                },
              },
              storyTeasers: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    frameLabel: { type: Type.STRING },
                    overlayCopy: { type: Type.STRING },
                    interactiveSticker: { type: Type.STRING },
                  },
                  required: ['frameLabel', 'overlayCopy', 'interactiveSticker'],
                },
              },
            },
            required: ['carouselTitle', 'carouselSlides', 'trialHooks', 'storyTeasers'],
          },
        },
      } as any);

      const parsed = JSON.parse((response.text || '{}').trim());
      return res.json(parsed);
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // ============================================================================
  // 22b. Visual AI Board Routes (MR Multi-Brand Engine)
  // ============================================================================

  function escapeSvgTextBoard(text: string): string {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildBoardConceptSvgDataUrl(params: {
    brandName: string;
    headline: string;
    subhead: string;
    visualCue: string;
    accentHex: string;
    tagLabel: string;
  }): string {
    const safeAccent = /^#[0-9a-fA-F]{6}$/.test(params.accentHex) ? params.accentHex : '#F28C28';
    const headlineWords = String(params.headline || 'CONCEPT FRAME')
      .trim()
      .toUpperCase()
      .split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of headlineWords) {
      if ((cur + ' ' + w).trim().length > 18 && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = (cur + ' ' + w).trim();
      }
      if (lines.length === 3) break;
    }
    if (cur && lines.length < 3) lines.push(cur);

    const headlineSvg = lines
      .map(
        (ln, i) =>
          `<text x="48" y="${215 + i * 54}" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="44" font-weight="800" letter-spacing="-0.8">${escapeSvgTextBoard(ln)}</text>`
      )
      .join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1117"/>
      <stop offset="60%" stop-color="#111B24"/>
      <stop offset="100%" stop-color="#070B0E"/>
    </linearGradient>
    <radialGradient id="glow" cx="80%" cy="22%" r="55%">
      <stop offset="0%" stop-color="${safeAccent}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${safeAccent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="800" height="500" fill="url(#bg)"/>
  <rect width="800" height="500" fill="url(#glow)"/>
  <g opacity="0.16" stroke="#94A3B8" stroke-width="1">
    <line x1="266" y1="0" x2="266" y2="500"/>
    <line x1="533" y1="0" x2="533" y2="500"/>
    <line x1="0" y1="166" x2="800" y2="166"/>
    <line x1="0" y1="333" x2="800" y2="333"/>
  </g>
  <rect x="48" y="42" width="6" height="28" rx="3" fill="${safeAccent}"/>
  <text x="66" y="62" fill="${safeAccent}" font-family="ui-monospace, monospace" font-size="14" font-weight="700" letter-spacing="1.6">${escapeSvgTextBoard(params.brandName.toUpperCase())} · ${escapeSvgTextBoard(params.tagLabel.toUpperCase())}</text>
  ${headlineSvg}
  <text x="48" y="388" fill="#CBD5E1" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="500">${escapeSvgTextBoard(params.subhead.slice(0, 72))}</text>
  <rect x="48" y="418" width="704" height="44" rx="8" fill="#070B0E" fill-opacity="0.72" stroke="#24353F"/>
  <text x="64" y="445" fill="#94A3B8" font-family="ui-monospace, monospace" font-size="13">VISUAL CUE: ${escapeSvgTextBoard(params.visualCue.slice(0, 68))}</text>
</svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  }

  function extractJsonBlockFromText(rawText: string): Record<string, unknown> | null {
    if (!rawText || typeof rawText !== 'string') return null;

    const tryParse = (snippet: string): Record<string, unknown> | null => {
      const cleaned = snippet
        .trim()
        .replace(/,\s*([}\]])/g, '$1');
      if (!cleaned) return null;
      try {
        const parsed = JSON.parse(cleaned) as unknown;
        if (Array.isArray(parsed)) {
          return { videos: parsed };
        }
        if (parsed && typeof parsed === 'object') {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
      return null;
    };

    // 1) Try fenced JSON blocks (check all matches, not just first)
    const fencedMatches = [...rawText.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
    for (const match of fencedMatches) {
      const parsed = tryParse(match[1] || '');
      if (parsed) return parsed;
    }

    // 2) Try outermost JSON object {...}
    const objStart = rawText.indexOf('{');
    const objEnd = rawText.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      const parsed = tryParse(rawText.slice(objStart, objEnd + 1));
      if (parsed) return parsed;
    }

    // 3) Try outermost JSON array [...]
    const arrStart = rawText.indexOf('[');
    const arrEnd = rawText.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      const parsed = tryParse(rawText.slice(arrStart, arrEnd + 1));
      if (parsed) return parsed;
    }

    return null;
  }

  // 22b-1. AI Board Graph-Grounded Chat (wired nodes + wired groups + Brand Voice DNA + inline tools)
  app.post('/api/board/chat', async (req, res) => {
    try {
      const {
        message,
        history,
        rollingSummary,
        threadId,
        connectedContext,
        brandVoiceBlock,
        brandName,
        focusPreset,
        toolMode,
        ecoMode,
        reasoningLevel,
        soundMoreHuman,
        aspectRatio,
        batchCount,
        attachmentImageDataUrl,
        activeSkill,
        productionFormat,
        cameraGear,
        creatorMemory,
        creatorNervousSystemPrompt,
        referenceFormatFidelityPrompt,
        pendingPreferenceProposals,
      } = req.body ?? {};

      if (!message || typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Type a prompt or pick a /slash command first.' });
      }

      const safeBrandName =
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax';
      const safeTool = typeof toolMode === 'string' ? toolMode : 'chat';
      const safeFocus = typeof focusPreset === 'string' ? focusPreset : 'poppy-balanced';
      const safeSkillBlock =
        activeSkill && typeof activeSkill === 'object'
          ? buildSkillSystemPromptBlock(sanitizeCustomSkillForCloud(activeSkill))
          : '';
      const safeContext =
        typeof connectedContext === 'string' && connectedContext.trim()
          ? connectedContext.trim().slice(0, 36000)
          : 'No cards wired yet—use the Brand Voice DNA and creator craft expertise directly.';
      const manualFormatOverride =
        typeof productionFormat === 'string' &&
        ALL_PRODUCTION_FORMATS.includes(productionFormat as ProductionFormat)
          ? (productionFormat as ProductionFormat)
          : 'auto';
      const detectedBoardFormat = detectProductionFormat({
        manualOverride: manualFormatOverride,
        toolMode: safeTool,
        userPrompt: message,
        connectedContext: safeContext,
      });
      const cleanBoardGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const safeBrandBlock =
        typeof brandVoiceBlock === 'string' && brandVoiceBlock.trim()
          ? brandVoiceBlock.trim().slice(0, 4000)
          : `Brand: ${safeBrandName} (Direct, energetic, high-retention creator storytelling voice).`;
      const humanStyleRule = soundMoreHuman
        ? '\nSOUND MORE HUMAN MODE ACTIVE: Write in short spoken sentences. Vary rhythm naturally. Zero robotic buzzwords (never use "delve", "unlock", "elevate", "game-changer", "testament", "dive in", or "tapestry"). Sound like an experienced creator talking directly to one peer.'
        : '';

      const baseTokens = estimateChatContextTokens({
        promptText: message,
        contextPromptBlock: safeContext,
        brandVoiceBlock: safeBrandBlock,
        history: Array.isArray(history) ? history : [],
      }).totalEstimatedTokens;

      const boardEarlyUiLang = getRequestUiLanguage(req);
      const boardEarlyPersonalization =
        req.body?.activePersonalization && typeof req.body.activePersonalization === 'object'
          ? (req.body.activePersonalization as Record<string, any>)
          : null;
      const boardEarlyContentLang =
        typeof boardEarlyPersonalization?.identityVoice?.contentOutputLanguage === 'string' &&
        boardEarlyPersonalization.identityVoice.contentOutputLanguage.trim()
          ? boardEarlyPersonalization.identityVoice.contentOutputLanguage.trim()
          : null;
      const boardToolCoachingLangDirective = buildAiLanguageDirective({
        uiLanguage: boardEarlyUiLang,
        contentLanguage: boardEarlyContentLang,
        scope: 'chat_and_coaching',
      });
      const boardToolCreativeLangDirective = buildAiLanguageDirective({
        uiLanguage: boardEarlyUiLang,
        contentLanguage: boardEarlyContentLang,
        scope: 'script_and_content',
      });

      // Branch: Deep Research (live Google Search grounded synthesis)
      if (safeTool === 'deep-research') {
        const ai = getGenAIClient();
        const researchPrompt = `${boardToolCoachingLangDirective}

You are the Deep Research Strategist inside ${safeBrandName}'s Strategy Board.
Synthesize authoritative, real-world research from live web signals + the wired board context.

${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

RESEARCH QUESTION:
${message.trim().slice(0, 2200)}
${humanStyleRule}

Deliver a structured Deep Research brief with:
1. **Executive Thesis** (2-3 crisp sentences)
2. **Evidence & Real-World Patterns** (4-5 concrete, numbered findings with examples)
3. **Strategic Opportunities for ${safeBrandName}** (3 immediately publishable angles)
4. **Actionable Next Steps**`;

        const resp = await ai.models.generateContent({
          model: TIER_1_HEAVY_MODEL,
          __aiTask: 'board-synthesis',
          contents: researchPrompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        } as any);
        const reply = (resp.text ?? '').trim() || 'Deep research complete.';
        const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const citationLines = chunks
          .map((c: { web?: { uri?: string; title?: string } }) =>
            c.web?.uri ? `- [${c.web.title || c.web.uri}](${c.web.uri})` : ''
          )
          .filter(Boolean)
          .slice(0, 5);
        const fullReply =
          citationLines.length > 0 ? `${reply}\n\n**Sources:**\n${citationLines.join('\n')}` : reply;

        return res.json({
          reply: fullReply,
          model: PRIMARY_MODEL,
          reasoningLevel: 'MEDIUM',
          estimatedTokens: baseTokens + Math.ceil(fullReply.length / 4),
        });
      }

      // Branch: Interactive Landing Page Builder (copy + clean static sandboxed HTML preview)
      if (safeTool === 'landing-page') {
        const lpPrompt = `${boardToolCreativeLangDirective}

You are a Direct-Response Landing Page Architect for ${safeBrandName}.
${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

CREATOR REQUEST:
${message.trim().slice(0, 2000)}
${humanStyleRule}

Return JSON with:
- summary: Concise markdown overview covering Hero Hook, Mechanism, Proof Stack, FAQ, and CTA.
- pageTitle: Short page title
- heroHeadline: Bold hero H1 (6-12 words)
- heroSubheadline: Supporting subheadline (14-24 words)
- primaryCta: Crisp CTA button label
- sections: 3-4 sections (each with heading, body, bullets array)
- faq: 3 key buyer objection Q&As (q, a)`;

        const parsed = (await generateStructuredJson({
          prompt: lpPrompt,
          task: 'director-tool',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              pageTitle: { type: Type.STRING },
              heroHeadline: { type: Type.STRING },
              heroSubheadline: { type: Type.STRING },
              primaryCta: { type: Type.STRING },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    body: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['heading', 'body', 'bullets'],
                },
              },
              faq: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: { q: { type: Type.STRING }, a: { type: Type.STRING } },
                  required: ['q', 'a'],
                },
              },
            },
            required: ['summary', 'pageTitle', 'heroHeadline', 'heroSubheadline', 'primaryCta', 'sections', 'faq'],
          },
        })) as {
          summary?: string;
          pageTitle?: string;
          heroHeadline?: string;
          heroSubheadline?: string;
          primaryCta?: string;
          sections?: Array<{ heading: string; body: string; bullets: string[] }>;
          faq?: Array<{ q: string; a: string }>;
        };

        const esc = (s: string) =>
          String(s || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

        const landingPageHtml = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(parsed.pageTitle || safeBrandName)}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:system-ui,-apple-system,sans-serif;background:#070B0E;color:#F8FAFC;line-height:1.55;padding:36px 22px}
  .wrap{max-width:760px;margin:0 auto}
  .tag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#F28C28;margin-bottom:14px}
  h1{font-size:36px;line-height:1.12;letter-spacing:-0.02em;margin-bottom:14px}
  .sub{font-size:17px;color:#94A3B8;margin-bottom:24px}
  .cta{display:inline-block;background:#F28C28;color:#070B0E;font-weight:700;padding:12px 22px;border-radius:10px;text-decoration:none;font-size:14px;margin-bottom:36px}
  .card{background:#0F171D;border:1px solid #1E2C36;border-radius:14px;padding:22px;margin-bottom:16px}
  .card h2{font-size:19px;margin-bottom:8px;color:#F8FAFC}
  .card p{font-size:14px;color:#CBD5E1;margin-bottom:10px}
  ul{padding-left:18px;font-size:13.5px;color:#94A3B8}
  li{margin-bottom:5px}
  .faq-q{font-weight:700;color:#F8FAFC;font-size:14px;margin-top:12px}
  .faq-a{font-size:13.5px;color:#94A3B8;margin-top:4px}
</style></head>
<body><div class="wrap">
  <div class="tag">${esc(safeBrandName)} · Landing Page Architecture</div>
  <h1>${esc(parsed.heroHeadline || 'Turn Attention Into Action')}</h1>
  <p class="sub">${esc(parsed.heroSubheadline || '')}</p>
  <a class="cta" href="#offer">${esc(parsed.primaryCta || 'Get Started')}</a>
  ${(parsed.sections || [])
    .map(
      (sec) => `<div class="card"><h2>${esc(sec.heading)}</h2><p>${esc(sec.body)}</p><ul>${(sec.bullets || [])
        .map((b) => `<li>${esc(b)}</li>`)
        .join('')}</ul></div>`
    )
    .join('')}
  ${
    parsed.faq?.length
      ? `<div class="card" id="offer"><h2>Frequently Asked Questions</h2>${parsed.faq
          .map((item) => `<div class="faq-q">${esc(item.q)}</div><div class="faq-a">${esc(item.a)}</div>`)
          .join('')}</div>`
      : ''
  }
</div></body></html>`;

        const replyText =
          parsed.summary ||
          `**Landing Page Built: ${parsed.heroHeadline || parsed.pageTitle}**\n\n${parsed.heroSubheadline || ''}\n\nOpen the interactive HTML Preview directly below.`;

        return res.json({
          reply: replyText,
          landingPageHtml,
          model: PRIMARY_MODEL,
          estimatedTokens: baseTokens + Math.ceil((replyText.length + landingPageHtml.length) / 4),
        });
      }

      // Branch: Presentation / Pitch Deck Slides
      if (safeTool === 'presentation') {
        const presPrompt = `${boardToolCreativeLangDirective}

You are a Pitch & Presentation Strategist for ${safeBrandName}.
${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

CREATOR REQUEST:
${message.trim().slice(0, 2000)}
${humanStyleRule}

Return JSON with:
- deckTitle: Crisp presentation deck title
- summary: 2-sentence overview of the narrative flow
- slides: 6 to 8 structured slides, each with title (3-8 words), bullets (3 concise talking points), and speakerNote (1 crisp spoken cue).`;

        const parsed = (await generateStructuredJson({
          prompt: presPrompt,
          task: 'director-tool',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              deckTitle: { type: Type.STRING },
              summary: { type: Type.STRING },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    speakerNote: { type: Type.STRING },
                  },
                  required: ['title', 'bullets', 'speakerNote'],
                },
              },
            },
            required: ['deckTitle', 'summary', 'slides'],
          },
        })) as {
          deckTitle?: string;
          summary?: string;
          slides?: Array<{ title: string; bullets: string[]; speakerNote?: string }>;
        };

        const slides = Array.isArray(parsed.slides) ? parsed.slides.slice(0, 10) : [];
        const replyText = `**Presentation Deck: ${parsed.deckTitle || 'Narrative Deck'}**\n${parsed.summary || ''}\n\n${slides
          .map((s, idx) => `**Slide ${idx + 1}: ${s.title}**\n${s.bullets.map((b) => `• ${b}`).join('\n')}`)
          .join('\n\n')}`;

        return res.json({
          reply: replyText,
          presentationSlides: slides,
          model: PRIMARY_MODEL,
          estimatedTokens: baseTokens + Math.ceil(replyText.length / 4),
        });
      }

      // Special structured branch: Mindmap tool generates structured branching nodes for the canvas
      if (safeTool === 'mindmap') {
        const mindmapPrompt = `${boardToolCoachingLangDirective}

You are the Visual Content Strategist inside ${safeBrandName}'s MR Agent Board.
Build a crisp, high-signal visual mindmap from the creator's prompt and wired board context.

${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

CREATOR REQUEST:
${message.trim().slice(0, 2000)}

Return JSON with:
- summary: 2-sentence sharp strategist summary of the mindmap spawned on the canvas.
- centerTopic: Short 3-7 word center node title.
- branches: 4 to 6 distinct strategic branches (e.g. Hook Mechanics, Proof & Visuals, Core Story Beats, Audience Objections, Original ${safeBrandName} Angles, CTA & Save Trigger), each with category (1-2 words), title (3-7 words), and bullets (3 concise, actionable bullets).`;

        const parsed = (await generateStructuredJson({
          prompt: mindmapPrompt,
          task: 'director-tool',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              centerTopic: { type: Type.STRING },
              branches: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    title: { type: Type.STRING },
                    bullets: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['category', 'title', 'bullets'],
                },
              },
            },
            required: ['summary', 'centerTopic', 'branches'],
          },
        })) as {
          summary?: string;
          centerTopic?: string;
          branches?: Array<{ category: string; title: string; bullets: string[] }>;
        };

        const replyText =
          parsed.summary || `Spawned a branching mindmap for "${parsed.centerTopic || 'Your Topic'}" onto the canvas.`;
        return res.json({
          reply: replyText,
          mindmap: {
            centerTopic: parsed.centerTopic || 'Content Mindmap',
            branches: Array.isArray(parsed.branches) ? parsed.branches : [],
          },
          model: PRIMARY_MODEL,
          estimatedTokens: baseTokens + Math.ceil(replyText.length / 4),
        });
      }

      // Special structured branch: Create Image / Image Editor multi-variant Batch Studio
      if (safeTool === 'create-image') {
        const safeRatio = (
          aspectRatio === '1:1' ||
          aspectRatio === '16:9' ||
          aspectRatio === '4:3' ||
          aspectRatio === '9:16' ||
          aspectRatio === '4:5'
            ? aspectRatio
            : '16:9'
        ) as '1:1' | '16:9' | '4:3' | '9:16' | '4:5';
        const requestedCount =
          typeof batchCount === 'number' && Number.isFinite(batchCount)
            ? Math.max(1, Math.min(4, Math.round(batchCount)))
            : 1;

        const conceptPrompt = `${boardToolCreativeLangDirective}

You are a Creative Director designing ${requestedCount} scroll-stopping cover frame / thumbnail / visual concept variant(s) for ${safeBrandName} (Aspect ratio: ${safeRatio}).

${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

CREATOR REQUEST:
${message.trim().slice(0, 2000)}

Return JSON with:
- concepts: Array of exactly ${requestedCount} distinct concept(s), each with:
  - headline: Bold 2-5 word cover/thumbnail headline
  - subhead: 1 concise supporting line (<= 70 chars)
  - visualCue: Concrete camera framing, lighting contrast, and focal subject cue (<= 90 chars)
  - accentHex: Hex color like "#F28C28", "#2BB3C0", "#6366F1", or "#10B981"
  - directorNote: 1-2 crisp sentences on why this composition stops the scroll.`;

        const batchData = (await generateStructuredJson({
          prompt: conceptPrompt,
          task: 'director-tool',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              concepts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    headline: { type: Type.STRING },
                    subhead: { type: Type.STRING },
                    visualCue: { type: Type.STRING },
                    accentHex: { type: Type.STRING },
                    directorNote: { type: Type.STRING },
                  },
                  required: ['headline', 'subhead', 'visualCue', 'accentHex', 'directorNote'],
                },
              },
            },
            required: ['concepts'],
          },
        })) as {
          concepts?: Array<{
            headline: string;
            subhead: string;
            visualCue: string;
            accentHex: string;
            directorNote: string;
          }>;
        };

        const rawConcepts = Array.isArray(batchData.concepts) && batchData.concepts.length > 0
          ? batchData.concepts.slice(0, 4)
          : [
              {
                headline: 'VISUAL CONCEPT',
                subhead: 'Scroll-stopping focal frame',
                visualCue: 'High-contrast directional key light with crisp typography',
                accentHex: '#F28C28',
                directorNote: 'Opens immediate curiosity loop inside first 1.5s.',
              },
            ];

        const variants = rawConcepts.map((c, idx) => ({
          id: `var-${Date.now()}-${idx + 1}`,
          title: c.headline || `Concept ${idx + 1}`,
          summary: `${c.subhead || ''} — ${c.directorNote || ''}`,
          imageDataUrl: buildImageConceptSvgDataUrl({
            title: c.subhead || safeBrandName,
            headline: c.headline || `Concept ${idx + 1}`,
            subline: c.visualCue,
            accentColor: c.accentHex,
            aspectRatio: safeRatio,
            variantIndex: idx,
          }),
        }));

        const replyText = variants
          .map((v, idx) => `**Variant ${idx + 1}: ${v.title}**\n${v.summary}`)
          .join('\n\n');

        return res.json({
          reply: replyText,
          imageDataUrl: variants[0]?.imageDataUrl,
          variants,
          conceptTitle: variants[0]?.title || 'Visual Concept',
          model: PRIMARY_MODEL,
          estimatedTokens: baseTokens + Math.ceil(replyText.length / 4),
        });
      }

      // Special structured branch: Static Ad Creative Generator
      if (safeTool === 'static-ad') {
        const adPrompt = `${boardToolCreativeLangDirective}

You are a Direct-Response Creative Director building a scroll-stopping Static Ad for ${safeBrandName}.

${safeBrandBlock}

WIRED BOARD SOURCES:
${safeContext}

CREATOR REQUEST:
${message.trim().slice(0, 2000)}
${humanStyleRule}

Return JSON with:
- headline: Bold 3-7 word static ad headline that stops the thumb immediately
- subhead: Punchy proof/offer sub-headline (<= 75 chars)
- visualCue: Concrete visual layout description (split comparison, iPhone UI card, Us-vs-Them chart, or cinematic still + callout arrows, <= 95 chars)
- accentHex: Hex color like "#F28C28", "#2BB3C0", "#6366F1", or "#10B981"
- ctaText: Crisp button CTA (e.g. "Watch Free Breakdown" or "Join MR")
- adCopyVariations: Exactly 3 distinct primary ad copy variations (Angle 1: Pattern Interrupt, Angle 2: Story/Proof, Angle 3: Direct Offer) ready for Meta/Instagram Ads.`;

        const adData = (await generateStructuredJson({
          prompt: adPrompt,
          task: 'director-tool',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              subhead: { type: Type.STRING },
              visualCue: { type: Type.STRING },
              accentHex: { type: Type.STRING },
              ctaText: { type: Type.STRING },
              adCopyVariations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['headline', 'subhead', 'visualCue', 'accentHex', 'ctaText', 'adCopyVariations'],
          },
        })) as {
          headline?: string;
          subhead?: string;
          visualCue?: string;
          accentHex?: string;
          ctaText?: string;
          adCopyVariations?: string[];
        };

        const imageDataUrl = buildBoardConceptSvgDataUrl({
          brandName: safeBrandName,
          headline: adData.headline || 'STOP SCROLLING',
          subhead: adData.subhead || 'Built for high-retention creators',
          visualCue: `${adData.visualCue || 'High-contrast static ad layout'} · CTA: ${adData.ctaText || 'Learn More'}`,
          accentHex: adData.accentHex || '#F28C28',
          tagLabel: 'STATIC AD',
        });

        const variationsText = Array.isArray(adData.adCopyVariations)
          ? adData.adCopyVariations
              .map((v, idx) => `**Ad Copy Variation ${idx + 1}:**\n${v}`)
              .join('\n\n')
          : '';
        const replyText = `**Static Ad Creative: ${adData.headline || 'Direct-Response Ad'}**\n${adData.subhead || ''}\n\n**Layout / Design Direction:** ${adData.visualCue || ''}\n**CTA Button:** ${adData.ctaText || 'Learn More'}\n\n${variationsText}`;

        return res.json({
          reply: replyText,
          imageDataUrl,
          conceptTitle: `Static Ad: ${adData.headline || safeBrandName}`,
          model: PRIMARY_MODEL,
          estimatedTokens: baseTokens + Math.ceil(replyText.length / 4),
        });
      }

      // Standard & tool-guided conversational generation
      const focusInstructions: Record<string, string> = {
        'poppy-balanced':
          'Balance viral hook psychology, tight pacing, and natural authenticity. Be concise, punchy, and ready to film or post.',
        'hook-specialist':
          'Obsess over the first 3 seconds: visual pattern interrupts, curiosity gaps, loss aversion, and tight 2-5 word on-screen captions.',
        'deep-strategist':
          'Synthesize across all wired cards to expose hidden angles, positioning gaps, and repeatable series architectures.',
        'voice-match':
          'Mirror the exact cadence, sentence length, signature phrases, and avoid-rules of the active Brand Voice DNA.',
      };

      const toolInstructions: Record<string, string> = {
        chat: 'Respond cleanly using concise markdown headings and scannable bullets.',
        'short-script':
          'Format the output as a ready-to-shoot 35-45s vertical Reel / TikTok script with timecoded beats ([0:00-0:04] Hook, Setup, Proof Steps, CTA), exact Visual Cues, On-Screen Text (2-5 words), and Spoken Lines.',
        'youtube-script':
          'Format the output as a high-retention YouTube blueprint: 3 Title+Thumbnail pairings, a 30s Intro Hook, 3 escalating Chapters with visual pattern interrupts, and an Outro Bridge.',
        carousel:
          'Format the output as a crisp 7-slide Instagram Carousel using "Slide 1:", "Slide 2:", etc., with short bold headlines, tight body copy, visual direction, and a save-worthy caption.',
        'hook-pack':
          'Output 10 distinct numbered viral hooks categorized by angle (Contrarian, Visual Proof, Curiosity, Mistake/Warning, Story), each under 14 words plus a 1-line visual opener cue.',
        'vsl-page':
          'Output a complete high-converting VSL + Landing Page Conversion Blueprint with clearly labeled markdown sections: 1) Hero Headline + Subhead + CTA, 2) 90-Second VSL Beat Sheet (Hook, Problem Agitation, Unique Mechanism, Proof, Offer), 3) Value Stack Bullets, 4) Objection-Busting FAQ (3 Q&As), and 5) Final Closing CTA.',
      };

      const safeAllBoardContext =
        typeof req.body?.allBoardContext === 'string' && req.body.allBoardContext.trim()
          ? req.body.allBoardContext.trim().slice(0, 6000)
          : '';

      const lowerMsg = message.toLowerCase();
      const wantsInstagramStoriesBoard = detectInstagramStoryRequest(message);
      const wantsLiveVideoSearch =
        !wantsInstagramStoriesBoard &&
        safeTool === 'chat' &&
        shouldTriggerExternalVideoSearch(message);

      const boardPersonalization =
        req.body?.activePersonalization && typeof req.body.activePersonalization === 'object'
          ? (req.body.activePersonalization as Record<string, any>)
          : null;
      const boardOutputLanguage =
        typeof boardPersonalization?.identityVoice?.contentOutputLanguage === 'string' &&
        boardPersonalization.identityVoice.contentOutputLanguage.trim()
          ? boardPersonalization.identityVoice.contentOutputLanguage.trim()
          : 'English';

      let discoveredVideos: Array<{
        id: string;
        brandId: string;
        title: string;
        creatorHandle: string;
        platform: 'instagram' | 'tiktok' | 'youtube';
        sourceUrl: string;
        thumbnailUrl: string;
        durationLabel: string;
        niche: string;
        formatStyle: string;
        openingHook: string;
        visualFormula: string;
        whyItTrends: string;
        voiceFitReason: string;
        remakeBlueprint: string;
        tags: string[];
        origin: 'ai-scout';
        createdAt: string;
      }> = [];

      if (wantsLiveVideoSearch) {
        try {
          const queryExtract = await generateStructuredJson({
            prompt: `Extract the single best live video search query (3-7 descriptive keywords) based on the creator's request and their wired Inspiration board memos below.
CREATOR REQUEST: "${message.trim().slice(0, 500)}"
WIRED BOARD MEMOS:
${safeContext.slice(0, 2200)}
${safeAllBoardContext ? `OTHER BOARD MEMOS:\n${safeAllBoardContext.slice(0, 1200)}` : ''}

Return JSON:
- searchQuery: 3-7 punchy keywords describing the exact video vibe/topic to search
- wantVertical: true if Instagram/Reels/Shorts/TikTok; false only for long-form YouTube.`,
            task: 'query-extract',
            reasoningLevel: 'LOW',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                searchQuery: { type: Type.STRING },
                wantVertical: { type: Type.BOOLEAN },
              },
              required: ['searchQuery', 'wantVertical'],
            },
          });

          const extractedQuery = String(queryExtract?.searchQuery || message.trim().slice(0, 80)).trim();
          const wantsInstagram = /instagram|reel|инстаграм|рилс/iu.test(lowerMsg);
          const wantsTikTok = /tiktok|тикток|тик\s*ток/iu.test(lowerMsg);
          const wantsYouTubeShorts = /youtube\s*short|yt\s*short|(?<![\p{L}\p{N}])shorts(?![\p{L}\p{N}])|ютуб\s*шортс|шортс/iu.test(lowerMsg);
          const wantVertical =
            wantsInstagram || wantsTikTok || wantsYouTubeShorts || /short|vertical|vertikal|вертикальн|9:16/iu.test(lowerMsg) || Boolean(queryExtract?.wantVertical);
          const platformHint = wantsTikTok
            ? 'TikTok (9:16 Vertical)'
            : wantsInstagram
              ? 'Instagram Reels (9:16 Vertical)'
              : wantsYouTubeShorts
                ? 'YouTube Shorts (9:16 Vertical)'
                : wantVertical
                  ? 'All Videos'
                  : 'All Videos';

          const foundLiveRaw = await searchRealMultiPlatformVideos({
            query: extractedQuery,
            platformHint,
            limit: 6,
          });
          const foundLive = filterDiscoveredReferenceVideos(foundLiveRaw, {
            minViews: 5_000,
            nicheText: safeBrandName,
            queryText: `${message} ${extractedQuery}`,
            outputLanguage: boardOutputLanguage,
          }).slice(0, 4);
          const nowIso = new Date().toISOString();
          discoveredVideos = foundLive.map((item, idx) => ({
            id: `chat-vid-${item.platform}-${item.videoId}-${idx + 1}`,
            brandId: String(req.body?.brandId || 'brand-ottercrew'),
            title: item.title,
            creatorHandle: item.creatorHandle,
            platform: item.platform,
            sourceUrl: item.sourceUrl,
            thumbnailUrl: item.thumbnailUrl,
            durationLabel: item.durationLabel || (item.isShort ? '0:42' : '3:10'),
            niche: extractedQuery,
            formatStyle:
              item.platform === 'instagram'
                ? '9:16 Instagram Reel'
                : item.platform === 'tiktok'
                  ? '9:16 TikTok'
                  : item.isShort
                    ? '9:16 YouTube Short'
                    : 'YouTube Reference',
            openingHook: item.descriptionSnippet || `Study the visual hook of "${item.title}" by ${item.creatorHandle}.`,
            visualFormula: [item.viewsLabel, item.durationLabel].filter(Boolean).join(' · ') || `Real ${item.platform} reference video`,
            whyItTrends: `Discovered live on ${item.platform} for "${extractedQuery}" based on your wired board memos.`,
            voiceFitReason: `Matched directly to ${safeBrandName}'s Inspiration board brief.`,
            remakeBlueprint: `Wire this video into Inspiration and adapt its opening visual rhythm for "${extractedQuery}".`,
            tags: ['chat-discovered', item.platform, ...(item.isShort ? ['vertical'] : [])],
            origin: 'ai-scout' as const,
            createdAt: nowIso,
          }));
        } catch {
          // Proceed gracefully with chat generation
        }
      }

      const discoveredVideosPromptBlock =
        discoveredVideos.length > 0
          ? `\n\nLIVE PLAYABLE VIDEOS JUST DISCOVERED FOR THE CREATOR:\n${discoveredVideos
              .map(
                (v, i) =>
                  `${i + 1}. "${v.title}" by ${v.creatorHandle} (${v.platform}, ${v.durationLabel}) — ${v.openingHook}`
              )
              .join('\n')}`
          : '';

      const routerCtx = getActiveAiRouterContext();
      const creatorCtx = getRequestCreatorContext();
      const boardVoiceDna = getRequestVoiceDna();
      const windowSplit = splitChatHistoryWindow(history, 10);
      const summaryResult = windowSplit.needsSummary
        ? await summarizeOlderChatTurns({
            olderMessages: windowSplit.olderMessages,
            existingRollingSummary: typeof rollingSummary === 'string' ? rollingSummary : undefined,
            threadKey: typeof threadId === 'string' ? threadId : `board-${safeBrandName}`,
            byokApiKey: routerCtx.byokApiKey,
          })
        : {
            rollingSummary: typeof rollingSummary === 'string' ? rollingSummary.trim() : '',
            summarizedCount: 0,
            cached: false,
            modelUsed: 'none',
          };

      const staticBoardSystemInstruction = `You are the AI Content Partner inside YouTuMax AI Agent Visual Board.
You are deeply interconnected with ALL wired cards, groups, memos, creator profiles, hooks, business pillars, voice samples, and videos on the creator's board, and you match the ACTIVE BRAND VOICE DNA strictly.

MANDATORY MULTI-WIRE SYNTHESIS & VISUAL ORGANIZATION RULES:
- Never open with generic AI filler ("Great question!", "Sure, here is..."). Open with a 1-sentence executive summary, then jump straight into scannable sections.
- ORGANIZE FOR INSTANT VISUAL SCANNING (NO WALLS OF TEXT):
  * Group every major topic, post, script beat, or recommendation under a clear \`### Section Title\` heading (e.g. \`### Post 1 — Monday (Instagram Reel)\` or \`### 1. Hook & Visual Opening\`).
  * Inside each section, use crisp \`* **Key Label:** Concise 1-2 line value\` bullets (e.g., \`* **Source Asset:** ...\`, \`* **Opening Hook (0:00–0:02):** ...\`, \`* **Visual Execution:** ...\`).
  * Put exact spoken hook lines or voiceover quotes inside a blockquote (\`> "Spoken hook line..."\`) so they stand out in a dedicated quote callout card.
  * Keep bullets tight (1–2 lines max per bullet). Never dump long unformatted paragraphs.
- UTILIZE EVERY SINGLE WIRED GROUP & CARD ABOVE: When the board has multiple wired groups, weave together insights from ALL wired sources simultaneously.
- Keep every spoken line natural, punchy, and speakable out loud.`;

      const formatBehaviorRule =
        detectedBoardFormat === 'cinematic_visual'
          ? `ACTIVE PRODUCTION FORMAT: CINEMATIC SHOT LIST (VISUAL-ONLY — NO DIALOGUE / NO SPOKEN LINES).
- Write visual shots with Timecode, Camera & Framing, Action & Lighting, and Audio / Cut Cue!
- CRITICAL: Do NOT write spoken monologue, talking-head dialogue, or forced on-screen captions unless explicitly requested.`
          : detectedBoardFormat === 'voiceover_broll'
            ? `ACTIVE PRODUCTION FORMAT: VOICEOVER & B-ROLL. Pair each Visual Shot / B-Roll beat with concise Voiceover narration and Audio / SFX cues.`
            : detectedBoardFormat === 'text_over_broll'
              ? `ACTIVE PRODUCTION FORMAT: TEXT-OVER-B-ROLL. Pair clean B-Roll visual shots with punchy On-Screen Text hooks and Audio / Cut Cues — no talking-head dialogue.`
              : detectedBoardFormat === 'custom_plan'
                ? `ACTIVE PRODUCTION FORMAT: CUSTOM PLAN / CAROUSEL. Deliver structured execution blocks or slides with clear deliverables and visual direction.`
                : `ACTIVE PRODUCTION FORMAT: TALKING-HEAD SCRIPT. Deliver spoken lines, visual cues, and crisp on-screen text hooks.`;

      const boardGearRule = cleanBoardGear
        ? `CREATOR CAMERA GEAR (STRICT): ONLY reference the creator's saved Camera Gear: "${cleanBoardGear}". NEVER invent unowned cameras (like Sony A7 IV, Canon R5, RED, or FX3).`
        : '';

      const boardMemoryObj = creatorMemory ? sanitizeCreatorMemoryStore(creatorMemory) : null;
      const boardMemoryLines = boardMemoryObj
        ? [
            ...boardMemoryObj.provenPatterns.map((r) => `• Proven: ${r.text}`),
            ...boardMemoryObj.avoidList.map((r) => `• Avoid: ${r.text}`),
            ...boardMemoryObj.activeContext.map((r) => `• Active: ${r.text}`),
          ].slice(0, 12)
        : [];

      const safeBoardNervousSystem =
        typeof creatorNervousSystemPrompt === 'string' && creatorNervousSystemPrompt.trim()
          ? creatorNervousSystemPrompt.trim().slice(0, 3200)
          : '';
      const safeBoardFormatFidelity =
        typeof referenceFormatFidelityPrompt === 'string' && referenceFormatFidelityPrompt.trim()
          ? referenceFormatFidelityPrompt.trim().slice(0, 2600)
          : '';

      const activeBoardProjectBlock = [
        `ACTIVE BRAND VOICE DNA:\n${safeBrandBlock}`,
        safeBoardNervousSystem,
        safeBoardFormatFidelity,
        boardGearRule,
        boardMemoryLines.length > 0 ? `UNIFIED CREATOR MEMORY RULES:\n${boardMemoryLines.join('\n')}` : '',
        safeSkillBlock ? `\n${safeSkillBlock}` : '',
        `WIRED BOARD SOURCES (ALL live groups & cards connected to this YouTuMax AI Agent Chat node):\n${safeContext}`,
        safeAllBoardContext ? `OTHER CARDS & MEMOS ON THIS BOARD:\n${safeAllBoardContext}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const wantsBoardVaultHooks =
        safeTool === 'hook-pack' ||
        safeTool === 'hooks' ||
        /(?<![\p{L}\p{N}])(10\s*hooks|hooks?|opening\s*lines?|pattern\s*interrupts?|remix|einstieg\p{L}*|cârlig\p{L}*|carlig\p{L}*|ganchos?|accroches?|хук\p{L}*|зацепк\p{L}*|ремикс)(?![\p{L}\p{N}])/iu.test(
          message
        );
      const matchedBoardVaultHooks = wantsBoardVaultHooks
        ? searchVaultHooks({
            query: `${message} ${safeContext.slice(0, 400)}`,
            productionFormat: detectedBoardFormat,
            limit: 10,
          })
        : [];
      const boardVaultHooksPromptBlock =
        matchedBoardVaultHooks.length > 0
          ? `VAULT HOOK BANK (210-HOOK STRUCTURAL ARCHETYPES — ADAPT THESE TO THE CREATOR'S SUBJECT, PRODUCTION FORMAT & VOICE DNA; NEVER LEAVE RAW [BRACKET] PLACEHOLDERS IN YOUR OUTPUT):\n${matchedBoardVaultHooks
              .map(
                (h, i) =>
                  `${i + 1}. [${h.category} · ${h.psychologyTag}] ${h.template}`,
              )
              .join('\n')}`
          : '';

      const boardRequestedDurationSec = extractRequestedDurationSeconds(message);
      const boardIdentity = resolveBrainRequestIdentity(req);
      let boardCommittedPreferences: BrainPreferenceProposal[] = [];
      let boardUpdatedPreferences: ProfileBrainPreferencesSnapshot | undefined;
      if (isAffirmativePreferenceConfirmation(message, pendingPreferenceProposals)) {
        try {
          const commitRes = await mutateServerProfileBrainPreferences({
            userId: boardIdentity.userId,
            profileId: boardIdentity.profileId,
            mode: 'commit',
            proposals: pendingPreferenceProposals,
            clientBaseline: {
              tabooWords: Array.isArray(boardPersonalization?.identityVoice?.tabooWords)
                ? boardPersonalization.identityVoice.tabooWords
                : undefined,
              dislikedFormats: Array.isArray(boardPersonalization?.aiWorkspace?.dislikedFormats)
                ? boardPersonalization.aiWorkspace.dislikedFormats
                : undefined,
              dislikedStyles: Array.isArray(boardPersonalization?.aiWorkspace?.dislikedStyles)
                ? boardPersonalization.aiWorkspace.dislikedStyles
                : undefined,
              dislikedArchetypes: Array.isArray(boardPersonalization?.aiWorkspace?.dislikedArchetypes)
                ? boardPersonalization.aiWorkspace.dislikedArchetypes
                : undefined,
              creatorMemory,
            },
          });
          if (boardIdentity.userId) {
            invalidateBrainCache(boardIdentity.userId, boardIdentity.profileId);
          }
          if (commitRes.appliedProposals.length > 0) {
            boardCommittedPreferences = commitRes.appliedProposals;
            boardUpdatedPreferences = commitRes.updatedPreferences;
          }
        } catch (prefErr) {
          console.warn('[board/chat] Affirmative preference commit skipped:', prefErr);
        }
      }

      const boardBrainCtx = await buildBrainContext({
        userId: boardIdentity.userId,
        profileId: boardIdentity.profileId,
        taskType: 'agent_board',
        creatorDna: buildBrainDnaInputFromRequest(req, {
          ...parseBrandVoiceBlockForBrain(safeBrandBlock),
          ...(boardPersonalization ? { personalization: boardPersonalization } : {}),
          ...(cleanBoardGear ? { gearFormat: cleanBoardGear } : {}),
          ...(boardUpdatedPreferences?.creatorMemory
            ? { creatorMemory: boardUpdatedPreferences.creatorMemory }
            : creatorMemory
              ? { creatorMemory }
              : {}),
          ...(boardUpdatedPreferences
            ? {
                tabooWords: boardUpdatedPreferences.tabooWords,
                dislikedFormats: boardUpdatedPreferences.dislikedFormats,
                dislikedStyles: boardUpdatedPreferences.dislikedStyles,
                dislikedArchetypes: boardUpdatedPreferences.dislikedArchetypes,
              }
            : {}),
          ...(boardOutputLanguage ? { contentOutputLanguage: boardOutputLanguage } : {}),
        }),
        formatHint: detectedBoardFormat,
        goalHint: message.trim().slice(0, 120),
      });
      const boardBrainBlock = compileBrainPromptBlock(boardBrainCtx, {
        skipWorkspaceContext: true,
      });
      const boardTabooWords = boardBrainCtx.dna.tabooWords;
      const boardWpm = boardBrainCtx.dna.wpm || 150;
      const boardEffectiveOutputLanguage =
        boardBrainCtx.dna.contentOutputLanguage || boardOutputLanguage;

      const boardPreferenceDetectionPrompt = buildConversationalPreferenceDetectionPrompt({
        mode: 'agent_board',
        profileName: safeBrandName,
        existing: boardBrainCtx.dna,
        committedJustNow: boardCommittedPreferences,
      });

      const volatileBoardTurnContext = [
        `FOCUS MODE: ${focusInstructions[safeFocus] || focusInstructions['poppy-balanced']}`,
        `OUTPUT FORMAT MODE: ${toolInstructions[safeTool] || toolInstructions.chat}${humanStyleRule}`,
        formatBehaviorRule,
        buildIntentAndLanguageDisciplinePrompt({
          userMessage: message,
          outputLanguage: boardEffectiveOutputLanguage,
          tabooWords: boardTabooWords,
          wpm: boardWpm,
          requestedDurationSec: boardRequestedDurationSec,
        }),
        boardBrainBlock,
        boardPreferenceDetectionPrompt,
        boardVaultHooksPromptBlock,
        wantsInstagramStoriesBoard ? buildInstagramStorySequenceRules(boardVoiceDna) : '',
        discoveredVideosPromptBlock.trim(),
      ]
        .filter(Boolean)
        .join('\n\n');

      const attachMatch =
        typeof attachmentImageDataUrl === 'string'
          ? attachmentImageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
          : null;
      const validAttachment =
        attachMatch && attachMatch[2].length < 4_000_000
          ? { mimeType: attachMatch[1], data: attachMatch[2] }
          : null;

      const boardChatUiLang = getRequestUiLanguage(req);
      const boardChatLangDirective = buildAiLanguageDirective({
        uiLanguage: boardChatUiLang,
        contentLanguage: boardBrainCtx?.dna?.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });
      const boardChatFinalReminder = buildAiLanguageFinalReminder({
        uiLanguage: boardChatUiLang,
        contentLanguage: boardBrainCtx?.dna?.contentOutputLanguage || null,
        scope: 'chat_and_coaching',
      });

      const composedBoard = composePrefixCachedChatPrompt({
        staticSystemInstruction: staticBoardSystemInstruction,
        creatorProfileBlock: creatorCtx?.contextBlock,
        voiceDnaBlock: boardVoiceDna?.enabled ? buildVoiceDnaPrompt(boardVoiceDna) : '',
        activeProjectContextBlock: activeBoardProjectBlock,
        rollingSummary: summaryResult.rollingSummary,
        recentMessages: windowSplit.recentMessages,
        volatileTurnContextBlock: [boardChatLangDirective, volatileBoardTurnContext, boardChatFinalReminder]
          .filter(Boolean)
          .join('\n\n'),
        userMessage: message.trim().slice(0, 4000),
        attachmentInlineData: validAttachment,
      });

      const boardChatTask: AiRouterTask =
        safeFocus === 'deep-strategist' ? 'board-synthesis' : 'board-chat';
      const ai = getGenAIClient();

      const response = await ai.models.generateContent({
        model: boardChatTask === 'board-synthesis' ? TIER_1_HEAVY_MODEL : TIER_2_CREATIVE_MODEL,
        __aiTask: boardChatTask,
        contents: composedBoard.contents as never,
        config: {
          __skipCreatorContext: true,
          systemInstruction: composedBoard.systemInstruction,
          tools: [{ googleSearch: {} }, { urlContext: {} }],
        },
      } as any);

      const rawBoardReply =
        (response.text ?? '').trim() || 'No response generated. Try refining your prompt.';
      const boardExtractedPrefs = extractAndStripPreferenceProposalBlock(
        rawBoardReply,
        boardBrainCtx.dna
      );
      let replyText = boardExtractedPrefs.cleanText || rawBoardReply;
      const boardUiLang = getRequestUiLanguage(req);
      const boardProposedPreferences: BrainPreferenceProposal[] =
        boardCommittedPreferences.length > 0
          ? []
          : sanitizeAndDedupeProposals(
              [
                ...boardExtractedPrefs.proposals,
                ...detectDurablePreferenceProposals(message, boardBrainCtx.dna, boardUiLang),
              ],
              boardBrainCtx.dna,
              3,
              boardUiLang
            );

      const boardGateRewrite = async (prompt: string): Promise<string> => {
        try {
          const rewritePromise = ai.models.generateContent({
            model: TIER_3_UTILITY_MODEL,
            __aiTask: 'query-extract',
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: { __skipCreatorContext: true },
          } as any);
          const timed = await Promise.race([
            rewritePromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
          ]);
          return (timed && typeof (timed as any).text === 'string' ? (timed as any).text : '').trim();
        } catch {
          return '';
        }
      };

      const boardIsTabooRecall = isDiagnosticTabooRecallPrompt(message);
      if (!boardIsTabooRecall && boardTabooWords.length > 0) {
        const preTabooPolicy = applyBrainPolicy(replyText, boardBrainCtx, {
          allowTabooRecall: false,
        });
        if (preTabooPolicy.tabooHits.length > 0) {
          const rewritten = await boardGateRewrite(
            `Rewrite this response to remove all occurrences of these banned phrases (${preTabooPolicy.tabooHits.join(', ')}) naturally while preserving exact structure, meaning, and ${boardEffectiveOutputLanguage} language. Output ONLY the cleaned response:\n\n${replyText}`
          );
          if (rewritten) {
            replyText = rewritten;
          }
        }
      }

      if (boardRequestedDurationSec) {
        const durCheck = validateSpokenDuration(replyText, boardWpm, boardRequestedDurationSec);
        if (durCheck.needsTrimPass) {
          const targetWords = Math.max(8, Math.round((boardRequestedDurationSec * durCheck.metrics.wpm) / 60));
          const trimmed = await boardGateRewrite(
            `Tighten ONLY the spoken words in this draft so spoken length fits ~${targetWords} words (${boardRequestedDurationSec}s at ${boardWpm} WPM). Keep the exact format, ${boardEffectiveOutputLanguage} language, and NEVER use any of these banned terms: ${boardTabooWords.join(', ') || 'none'}. Output ONLY the tightened draft:\n\n${replyText}`
          );
          if (trimmed) {
            replyText = trimmed;
          }
        }
        replyText = reconcileClaimedRuntimeAndWordCounts(
          replyText,
          boardWpm,
          boardRequestedDurationSec,
          boardEffectiveOutputLanguage || boardUiLang
        ).text;
      } else if (
        /(?<![\p{L}\p{N}])\d+\s*(?:words?|wörter|worte|cuvinte|palabras?|mots?|parole|palavras?|слов[ао]?|seconds?|secs?|sekunden|secunde|segundos?|secondes?|secondi|секунд\p{L}*|wpm)(?![\p{L}\p{N}])/iu.test(
          replyText
        )
      ) {
        replyText = reconcileClaimedRuntimeAndWordCounts(
          replyText,
          boardWpm,
          null,
          boardEffectiveOutputLanguage || boardUiLang
        ).text;
      }
      replyText = applyBrainPolicy(replyText, boardBrainCtx, {
        allowTabooRecall: boardIsTabooRecall,
        targetSeconds: boardRequestedDurationSec ?? undefined,
      }).text;

      const citations = extractWebCitationsFromGrounding(
        response.candidates?.[0]?.groundingMetadata?.groundingChunks
      );
      return res.json({
        reply: replyText,
        discoveredVideos,
        citations,
        rollingSummary: summaryResult.rollingSummary,
        estimatedTokens: baseTokens + Math.ceil(replyText.length / 4),
        ...(boardProposedPreferences.length > 0
          ? { proposedPreferences: boardProposedPreferences }
          : {}),
        ...(boardCommittedPreferences.length > 0
          ? { committedPreferences: boardCommittedPreferences }
          : {}),
        ...(boardUpdatedPreferences ? { updatedPreferences: boardUpdatedPreferences } : {}),
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-1a. Intelligent /done Deliverable Extractor (replaces blind last-message copy + enforces No-Junk Guard)
  const READY_POST_EXTRACT_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      hasValidDeliverable: { type: Type.BOOLEAN },
      rejectionReason: { type: Type.STRING },
      title: { type: Type.STRING },
      productionFormat: { type: Type.STRING },
      platforms: { type: Type.ARRAY, items: { type: Type.STRING } },
      summaryLine: { type: Type.STRING },
      audioDirection: { type: Type.STRING },
      totalDurationSec: { type: Type.INTEGER },
      cameraGearUsed: { type: Type.STRING },
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            timecode: { type: Type.STRING },
            label: { type: Type.STRING },
            cameraFraming: { type: Type.STRING },
            actionLighting: { type: Type.STRING },
            visual: { type: Type.STRING },
            spokenOrVoiceover: { type: Type.STRING },
            onScreenText: { type: Type.STRING },
            audioCue: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['id', 'timecode', 'label'],
        },
      },
      captionOrNotes: { type: Type.STRING },
    },
    required: ['hasValidDeliverable', 'title', 'productionFormat', 'platforms', 'summaryLine', 'audioDirection', 'items'],
  };

  app.post('/api/board/extract-ready-post', async (req, res) => {
    try {
      const {
        messages,
        connectedContext,
        manualFormatOverride,
        cameraGear,
        brandName,
        boardTitle,
      } = req.body ?? {};

      const rawMessages = Array.isArray(messages) ? messages : [];
      const cleanedTranscript = rawMessages
        .filter((m: unknown): m is { role?: string; content?: string } => Boolean(m && typeof m === 'object'))
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: typeof m.content === 'string' ? m.content.trim() : '',
        }))
        .filter((m) => {
          if (!m.content) return false;
          if (
            m.role === 'user' &&
            /^(?:\/done(?![\p{L}\p{N}])|i(?:'|’)?m\s+done$|ich\s+bin\s+fertig$|fertig$|sunt\s+gata$|gata$|estoy\s+list[oa]$|list[oa]$|c(?:'|’)est\s+bon$|j(?:'|’)ai\s+terminé$|terminé$|fatto$|ho\s+finito$|pronto$|terminei$|готово$|я\s+готов[ао]?$)/iu.test(
              m.content
            )
          )
            return false;
          // Ignore UI error/typo/status chatter
          if (/^(?:No finalized draft in this thread yet|Saved Ready Post|Ready Post Created)/i.test(m.content)) {
            return false;
          }
          return true;
        })
        .slice(-18);

      const hasAssistantDraft = cleanedTranscript.some(
        (m) => m.role === 'assistant' && m.content.length >= 60
      );
      const userPromptHistory = cleanedTranscript
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n');
      const assistantHistory = cleanedTranscript
        .filter((m) => m.role === 'assistant')
        .map((m) => m.content)
        .join('\n\n');
      const safeContext =
        typeof connectedContext === 'string' && connectedContext.trim()
          ? connectedContext.trim().slice(0, 16000)
          : '';
      const cleanGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const preDetectedFormat = detectProductionFormat({
        manualOverride:
          typeof manualFormatOverride === 'string' &&
          ALL_PRODUCTION_FORMATS.includes(manualFormatOverride as ProductionFormat)
            ? (manualFormatOverride as ProductionFormat)
            : 'auto',
        userPrompt: userPromptHistory,
        assistantDraft: assistantHistory,
        connectedContext: safeContext,
      });

      if (!hasAssistantDraft && cleanedTranscript.length === 0) {
        return res.json(
          normalizeReadyProjectPayload(
            {
              hasValidDeliverable: false,
              rejectionReason: 'Empty thread — no finalized deliverable yet.',
              title: 'Untitled Production',
              productionFormat: preDetectedFormat,
              platforms: ['instagram', 'tiktok', 'youtube'],
              summaryLine: '',
              audioDirection: '',
              items: [],
            },
            preDetectedFormat
          )
        );
      }

      const transcriptBlock = cleanedTranscript
        .map((m, idx) => `[Turn ${idx + 1} · ${m.role.toUpperCase()}]:\n${m.content.slice(0, 3200)}`)
        .join('\n\n');

      const extractUiLang = getRequestUiLanguage(req);
      const extractLangDirective = buildAiLanguageDirective({
        uiLanguage: extractUiLang,
        contentLanguage:
          typeof (req.body as Record<string, unknown> | undefined)?.contentOutputLanguage === 'string'
            ? String((req.body as Record<string, unknown>).contentOutputLanguage)
            : null,
        scope: 'script_and_content',
      });
      const extractPrompt = `${extractLangDirective}

You are YouTuMax's Deliverable Extractor for "/done" Ready Post export.
Inspect the FULL chat thread below (from Turn 1 to latest turn) and synthesize ONLY the final approved creative deliverable into clean structured JSON.

CRITICAL NO-JUNK GUARD:
- IGNORE typo notices, apologies, troubleshooting messages, error notes, greetings, "What You Can Do Next" menus, or meta chatter ("Let me know if you want edits!").
- If the conversation contains ONLY greetings, questions, meta-chatter, or incomplete conversation with ZERO substantive creative deliverable (no shot list, no script, no carousel, no beat sheet, no campaign plan), set \`hasValidDeliverable: false\`, \`items: []\`, and explain briefly in \`rejectionReason\`.
- Otherwise, locate the LATEST finalized/approved deliverable across the thread (even if the very last turn was a brief confirmation or correction!) and apply all user adjustments cleanly.

PRODUCTION FORMAT SELECTION:
- Suggested format from thread + wired blueprint: "${preDetectedFormat}" (use "${manualFormatOverride && manualFormatOverride !== 'auto' ? manualFormatOverride : preDetectedFormat}" unless the actual deliverable is clearly another type among: cinematic_visual, voiceover_broll, talking_head, text_over_broll, custom_plan).
- If "cinematic_visual": fill \`cameraFraming\`, \`actionLighting\`, \`audioCue\`, and \`visual\` per shot; keep \`spokenOrVoiceover\` empty!
- If "voiceover_broll": fill \`visual\`, \`spokenOrVoiceover\` (VO line), and \`audioCue\`.
- If "text_over_broll": fill \`visual\`, \`onScreenText\`, and \`audioCue\`.
- If "talking_head": fill \`visual\`, \`onScreenText\`, and \`spokenOrVoiceover\`.
- If "custom_plan": fill \`visual\` and \`notes\` per block/slide.

STRICT RULES:
1. ZERO raw markdown (** or ### or >) inside ANY field value.
2. ${cleanGear ? `CAMERA GEAR CONSTRAINT: ONLY reference saved Camera Gear "${cleanGear}". NEVER invent unowned cameras like Sony A7 IV or Canon R5.` : 'Do NOT invent specific unowned camera models unless mentioned in the thread.'}
3. Provide 2 to 16 structured items with clean timecodes (e.g. "0:00–0:03") and labels ("Shot 1", "Beat 1", "Slide 1").

CONTEXT:
- Brand: ${typeof brandName === 'string' && brandName.trim() ? brandName.trim() : 'YouTuMax'}
- Board: ${typeof boardTitle === 'string' && boardTitle.trim() ? boardTitle.trim() : 'Strategy Board'}
${safeContext ? `\nWIRED BOARD CONTEXT:\n${safeContext.slice(0, 6000)}` : ''}

CONVERSATION TRANSCRIPT:
${transcriptBlock}`;

      const safeExtracted = await safeStructuredCall<Record<string, unknown>>({
        task: 'script-from-chat',
        contents: extractPrompt,
        responseSchema: READY_POST_EXTRACT_SCHEMA,
        throwOnQuotaOrAuthError: false,
        validate: (cand) => validateAgainstResponseSchema(cand, READY_POST_EXTRACT_SCHEMA),
        buildFallback: () => ({
          hasValidDeliverable: false,
          rejectionReason: 'No finalized deliverable could be extracted cleanly.',
          title: 'Untitled Production',
          productionFormat: preDetectedFormat,
          platforms: ['instagram', 'tiktok', 'youtube'],
          summaryLine: '',
          audioDirection: '',
          items: [],
        }),
      });

      const normalized = normalizeReadyProjectPayload(safeExtracted.data, preDetectedFormat);
      if (cleanGear && normalized.hasValidDeliverable && !normalized.cameraGearUsed) {
        normalized.cameraGearUsed = cleanGear;
      }
      return res.json(normalized);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 22b-1a2. Auto-title a YouTuMax AI Agent thread via Tier 3 Utility Router
  app.post('/api/copilot/threads/title', async (req, res) => {
    try {
      const { firstUserMessage, firstAssistantReply } = req.body ?? {};
      const userMsg = typeof firstUserMessage === 'string' ? firstUserMessage.trim().slice(0, 500) : '';
      const aiMsg = typeof firstAssistantReply === 'string' ? firstAssistantReply.trim().slice(0, 600) : '';
      if (!userMsg) {
        return res.json({ title: 'New Chat' });
      }
      const fallback = buildFallbackThreadTitle(userMsg);
      const titleLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        scope: 'all_fields',
      });
      const safeTitle = await safeStructuredCall<{ title?: string }>({
        task: 'query-extract',
        contents: `${titleLangDirective}\nGenerate a crisp 3-to-5 word chat thread title summarizing the conversation below. No quotes, no trailing punctuation.\n\nUser: ${userMsg}\nAssistant: ${aiMsg}`,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
          },
          required: ['title'],
        },
        throwOnQuotaOrAuthError: false,
        validate: (cand) => validateAgainstResponseSchema(cand, { type: Type.OBJECT, properties: { title: { type: Type.STRING } }, required: ['title'] }),
        buildFallback: () => ({ title: fallback }),
      });
      const finalTitle =
        String(safeTitle.data?.title || '')
          .replace(/^["'`]+|["'`]+$/g, '')
          .trim()
          .slice(0, 60) || fallback;
      return res.json({ title: finalTitle });
    } catch {
      const fallback = buildFallbackThreadTitle(String(req.body?.firstUserMessage || 'New Chat'));
      return res.json({ title: fallback });
    }
  });

  // =========================================================================
  // PHASE 3: CLOUD THREADS, TRANSACTIONAL UNDO, EPISODIC MEMORY & PROACTIVE DIRECTOR
  // All routes strictly derive userId from resolveBrainRequestIdentity(req) (NEVER req.body/query userId).
  // =========================================================================
  app.get('/api/copilot/threads', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const profileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim()
          : identity.profileId;
      const limit = Number(req.query.limit || 30);
      const includeArchived = String(req.query.includeArchived || '').toLowerCase() === 'true';
      const result = await listAgentThreads({
        userId: identity.userId,
        profileId,
        limit,
        includeArchived,
      });
      return res.json({ ok: true, threads: result.threads });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to list threads.' });
    }
  });

  app.post('/api/copilot/threads', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim()
          ? body.profileId.trim()
          : identity.profileId;
      const resolvedActiveSkillId =
        typeof body.activeSkillId === 'string' && body.activeSkillId.trim()
          ? body.activeSkillId.trim()
          : body.activeSkill && typeof (body.activeSkill as Record<string, unknown>).id === 'string'
            ? String((body.activeSkill as Record<string, unknown>).id).trim()
            : null;
      const result = await upsertAgentThread({
        userId: identity.userId,
        profileId,
        threadId: typeof body.threadId === 'string' ? body.threadId : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        activeSkillId: resolvedActiveSkillId,
        archived: typeof body.archived === 'boolean' ? body.archived : undefined,
      });
      if (!result.ok) {
        return res.status(result.status || 400).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, thread: result.thread });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save thread.' });
    }
  });

  app.post('/api/copilot/threads/migrate-local', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim()
          ? body.profileId.trim()
          : identity.profileId;
      const rawThreads = Array.isArray(body.threads) ? body.threads : [];
      const result = await migrateLocalThreadsToCloud({
        userId: identity.userId,
        profileId,
        threads: rawThreads as any,
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Migration failed.' });
    }
  });

  app.get('/api/copilot/threads/:threadId/messages', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const threadId = String(req.params.threadId || '').trim();
      const limit = Number(req.query.limit || 50);
      const before = typeof req.query.before === 'string' ? req.query.before : undefined;
      const result = await getAgentThreadMessages({
        userId: identity.userId,
        threadId,
        limit,
        before,
      });
      if (!result.ok) {
        return res.status(result.status || 404).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, thread: result.thread, messages: result.messages });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to load messages.' });
    }
  });

  app.delete('/api/copilot/threads/:threadId', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const threadId = String(req.params.threadId || '').trim();
      const result = await deleteAgentThread({
        userId: identity.userId,
        threadId,
      });
      if (!result.ok) {
        return res.status(result.status || 404).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, deletedId: threadId });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to delete thread.' });
    }
  });

  app.post('/api/copilot/undo/:batchId', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const batchId = String(req.params.batchId || '').trim();
      const force = Boolean((req.body as Record<string, unknown> | undefined)?.force === true);
      const result = await revertActionLedgerBatch({
        userId: identity.userId,
        batchId,
        force,
      });
      if (!result.ok) {
        return res.status(result.status || 404).json(result);
      }
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Undo failed.' });
    }
  });

  app.get('/api/copilot/memories', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const profileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim()
          : identity.profileId;
      const memories = await listActiveEpisodicMemories({
        userId: identity.userId,
        profileId,
      });
      return res.json({ ok: true, memories });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to list memories.' });
    }
  });

  app.delete('/api/copilot/memories/:id', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      if (!identity.userId) {
        return res.status(401).json({ ok: false, error: 'Authentication required.' });
      }
      const memoryId = String(req.params.id || '').trim();
      const profileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim()
          : identity.profileId;
      const result = await dismissEpisodicMemory({
        userId: identity.userId,
        memoryId,
        profileId,
      });
      if (!result.ok) {
        return res.status(result.status || 404).json({ ok: false, error: result.error });
      }
      return res.json({ ok: true, dismissedId: memoryId });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to dismiss memory.' });
    }
  });

  app.get('/api/copilot/proactive-nudges', requireVerifiedUserOrGuest, async (req, res) => {
    try {
      const identity = resolveBrainRequestIdentity(req);
      const profileId =
        typeof req.query.profileId === 'string' && req.query.profileId.trim()
          ? req.query.profileId.trim()
          : identity.profileId;
      const nicheHint = typeof req.query.niche === 'string' ? req.query.niche.trim().slice(0, 100) : '';
      const langParam = typeof req.query.lang === 'string' ? req.query.lang.trim().slice(0, 12) : '';
      const result = await getProactiveDirectorNudges({
        userId: identity.userId,
        profileId,
        nicheHint,
        lang: langParam || undefined,
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        ok: false,
        nudges: [],
        error: err instanceof Error ? err.message : 'Failed to compute proactive nudges.',
      });
    }
  });

  // 22b-1a3. 210-Hook Vault Bank — 1-Click Subject & Voice DNA Adaptation Engine (routed strictly via safeStructuredCall)
  app.post('/api/vault/adapt-hooks', async (req, res) => {
    try {
      const {
        hooks,
        subject,
        productionFormat,
        applyVoiceDna,
        useVoiceDna,
        voiceDnaSummary,
        cameraGearSummary,
        nicheSummary,
        isDiscoveryMode,
        contentOutputLanguage,
        tabooWords,
      } = req.body ?? {};

      const rawHooks = Array.isArray(hooks) ? hooks.slice(0, 5) : [];
      if (rawHooks.length === 0) {
        return res.status(400).json({ error: 'Select at least one hook template to adapt.' });
      }

      const targetFormat: ProductionFormat =
        typeof productionFormat === 'string' &&
        ALL_PRODUCTION_FORMATS.includes(productionFormat as ProductionFormat)
          ? (productionFormat as ProductionFormat)
          : 'cinematic_visual';

      const shouldApplyVoiceDna =
        typeof applyVoiceDna === 'boolean'
          ? applyVoiceDna && !isDiscoveryMode
          : useVoiceDna !== false && !isDiscoveryMode;

      const cleanSubject =
        typeof subject === 'string' && subject.trim()
          ? subject.trim().slice(0, 600)
          : shouldApplyVoiceDna && typeof nicheSummary === 'string' && nicheSummary.trim()
            ? nicheSummary.trim().slice(0, 300)
            : 'your target video subject';

      const requestVoice = shouldApplyVoiceDna ? getRequestVoiceDna() : null;
      const requestCreator = shouldApplyVoiceDna ? getRequestCreatorContext() : null;
      const cleanTaboo =
        shouldApplyVoiceDna && Array.isArray(tabooWords)
          ? tabooWords.filter((w): w is string => typeof w === 'string' && w.trim().length > 0).slice(0, 20)
          : [];

      const voiceBlock = shouldApplyVoiceDna
        ? [
            typeof voiceDnaSummary === 'string' && voiceDnaSummary.trim()
              ? `Creator Voice DNA: ${voiceDnaSummary.trim().slice(0, 600)}`
              : '',
            requestVoice?.enabled ? buildVoiceDnaPrompt(requestVoice) : '',
            typeof cameraGearSummary === 'string' && cameraGearSummary.trim()
              ? `Real Saved Camera Gear (ONLY reference this gear if gear is mentioned; NEVER invent unowned cameras): ${cameraGearSummary.trim().slice(0, 240)}`
              : '',
            typeof nicheSummary === 'string' && nicheSummary.trim()
              ? `Creator Niche: ${nicheSummary.trim().slice(0, 200)}`
              : requestCreator?.aiContext?.nicheLabel
                ? `Creator Niche: ${requestCreator.aiContext.nicheLabel}`
                : '',
            typeof contentOutputLanguage === 'string' && contentOutputLanguage.trim()
              ? `Output Language: Write all adapted hooks and onScreenText strictly in ${contentOutputLanguage.trim().slice(0, 48)}.`
              : '',
            cleanTaboo.length > 0
              ? `Taboo Words (NEVER include these words in any variation): ${cleanTaboo.join(', ')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        : 'Pure Structural Mode (Creator Voice DNA OFF): Do NOT inject personal Creator Voice DNA, personal gear, taboo rules, or creator-specific niche bias. Adapt strictly from the structural hook archetype, target subject, and chosen production format.';

      const formatMandate =
        targetFormat === 'cinematic_visual'
          ? `TARGET FORMAT: CINEMATIC_VISUAL (SILENT VISUAL OPENING + ON-SCREEN TEXT + FOLEY — ZERO SPOKEN DIALOGUE).
- CRITICAL: Do NOT write spoken conversational monologue or talking-head lines.
- Every variation's hookText MUST be formatted as: "VISUAL: <exact camera/lighting/motion opening> · ON-SCREEN: \\"<2-6 word kinetic caption>\\" · AUDIO: <tactile foley / room tone cue>".`
          : targetFormat === 'text_over_broll'
            ? `TARGET FORMAT: TEXT_OVER_BROLL. Focus hookText on the punchy kinetic on-screen text hook paired with B-roll visual direction and foley.`
            : targetFormat === 'voiceover_broll'
              ? `TARGET FORMAT: VOICEOVER_BROLL. Write a razor-sharp voiceover opening line paired with intentional B-roll visual action and audio foley.`
              : `TARGET FORMAT: TALKING_HEAD (Spoken direct-to-camera hook). Write a natural, high-retention spoken opening line with zero robotic filler, paired with framing and on-screen caption.`;

      const normalizedSourceHooks: VaultHookItem[] = rawHooks.map((h: any, idx: number) => ({
        id: String(h?.id || `hook-${idx + 1}`),
        category: VAULT_HOOK_CATEGORIES.includes(h?.category as VaultHookCategory)
          ? (h.category as VaultHookCategory)
          : 'Speed-Teach & Compressed Value',
        template: String(h?.template || 'How to [ACHIEVE OUTCOME] in [SHORT TIMEFRAME].'),
        psychologyTag: String(h?.psychologyTag || 'Pattern Interrupt'),
        formats: Array.isArray(h?.formats) ? h.formats : [targetFormat],
      }));

      const adaptSchema = {
        type: Type.OBJECT,
        properties: {
          results: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceHookId: { type: Type.STRING },
                variations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      style: {
                        type: Type.STRING,
                        description: 'Must be one of: "Sharp Direct", "High-Tension", "Visual/Cinematic Twist"',
                      },
                      hookText: {
                        type: Type.STRING,
                        description: 'Final adapted hook with 100% of [BRACKETED] placeholders replaced by hyper-specific wording. ZERO square brackets allowed.',
                      },
                      onScreenText: {
                        type: Type.STRING,
                        description: 'Crisp 2-6 word on-screen text overlay (zero square brackets).',
                      },
                      visualDirection: {
                        type: Type.STRING,
                        description: 'Concrete camera framing, lighting, and movement in the first 3 seconds.',
                      },
                      audioCue: {
                        type: Type.STRING,
                        description: 'Foley, sound design, or delivery cue matching the productionFormat.',
                      },
                      whyItWorks: {
                        type: Type.STRING,
                        description: '1 concise sentence explaining the retention trigger.',
                      },
                    },
                    required: [
                      'style',
                      'hookText',
                      'onScreenText',
                      'visualDirection',
                      'audioCue',
                      'whyItWorks',
                    ],
                  },
                },
              },
              required: ['sourceHookId', 'variations'],
            },
          },
        },
        required: ['results'],
      };

      const { userId: hookUserId, profileId: hookProfileId } =
        resolveBrainRequestIdentity(req);
      const hookBrainContext = await buildBrainContext({
        userId: shouldApplyVoiceDna ? hookUserId : '',
        profileId: shouldApplyVoiceDna ? hookProfileId : 'neutral',
        taskType: 'hook_bank',
        creatorDna: shouldApplyVoiceDna
          ? buildBrainDnaInputFromRequest(req, {
              ...(typeof voiceDnaSummary === 'string' && voiceDnaSummary.trim()
                ? { toneOfVoice: voiceDnaSummary.trim().slice(0, 600) }
                : {}),
              ...(typeof cameraGearSummary === 'string' && cameraGearSummary.trim()
                ? { gearFormat: cameraGearSummary.trim().slice(0, 240) }
                : {}),
              ...(typeof nicheSummary === 'string' && nicheSummary.trim()
                ? { primaryNiche: nicheSummary.trim().slice(0, 200) }
                : {}),
              ...(typeof contentOutputLanguage === 'string' && contentOutputLanguage.trim()
                ? { contentOutputLanguage: contentOutputLanguage.trim().slice(0, 48) }
                : {}),
              ...(cleanTaboo.length > 0 ? { tabooWords: cleanTaboo } : {}),
            })
          : { contentOutputLanguage: 'English', tabooWords: [] },
        formatHint: targetFormat,
      });
      const hookBrainBlock = compileBrainPromptBlock(hookBrainContext);

      const adaptHooksLangDirective = buildAiLanguageDirective({
        uiLanguage: getRequestUiLanguage(req),
        contentLanguage:
          typeof contentOutputLanguage === 'string' && contentOutputLanguage.trim()
            ? contentOutputLanguage.trim()
            : hookBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const adaptPrompt = `${hookBrainBlock}
${adaptHooksLangDirective}

You are the YouTuMax Subject & Voice DNA Hook Adaptation Engine.
Rewrite each structural hook template below for the target subject: "${cleanSubject}".

${formatMandate}

VOICE & CONTEXT RULES:
${voiceBlock}

STRICT ANTI-PLACEHOLDER & FACTUAL GROUNDING MANDATE:
- Replace EVERY SINGLE [BRACKETED] variable with concrete, specific, zero-fluff wording grounded in "${cleanSubject}".
- NEVER leave raw "[" or "]" brackets in hookText, onScreenText, visualDirection, or audioCue.
- Stay strictly truthful to "${cleanSubject}": NEVER invent unrealistic timeframes (such as "60-second transformation" for a process that takes hours or days), fabricated statistics, or unrelated niche claims.
- For each input template, produce exactly 3 variations:
  1. "Sharp Direct"
  2. "High-Tension"
  3. "Visual/Cinematic Twist"

TEMPLATES TO ADAPT:
${normalizedSourceHooks
  .map(
    (h, i) =>
      `${i + 1}. sourceHookId: "${h.id}" | Category: ${h.category} | Trigger: ${h.psychologyTag}\n   Template: ${h.template}`,
  )
  .join('\n\n')}`;

      const safeAdapted = await safeStructuredCall<{
        results?: Array<{
          sourceHookId?: string;
          variations?: Array<{
            style?: 'Sharp Direct' | 'High-Tension' | 'Visual/Cinematic Twist';
            hookText?: string;
            onScreenText?: string;
            visualDirection?: string;
            audioCue?: string;
            whyItWorks?: string;
          }>;
        }>;
      }>({
        task: 'text-hooks',
        contents: adaptPrompt,
        responseSchema: adaptSchema,
        throwOnQuotaOrAuthError: false,
        validate: (cand) => validateAgainstResponseSchema(cand, adaptSchema),
        buildFallback: () => ({
          results: normalizedSourceHooks.map((h) => ({
            sourceHookId: h.id,
            variations: sanitizeAdaptedHookVariants([], targetFormat, cleanSubject, h),
          })),
        }),
      });

      const rawResults = Array.isArray(safeAdapted.data?.results) ? safeAdapted.data.results : [];
      const finalResults: AdaptedHookResultItem[] = normalizedSourceHooks.map((sourceHook, idx) => {
        const matched =
          rawResults.find((r) => r?.sourceHookId === sourceHook.id) || rawResults[idx] || {};
        return {
          sourceHookId: sourceHook.id,
          sourceTemplate: sourceHook.template,
          category: sourceHook.category,
          psychologyTag: sourceHook.psychologyTag,
          variations: sanitizeAdaptedHookVariants(
            matched.variations,
            targetFormat,
            cleanSubject,
            sourceHook,
          ),
        };
      });

      const policyHooks = applyBrainPolicyToJson(
        { results: finalResults },
        hookBrainContext,
        {
          skipKeys: [
            'sourceHookId',
            'sourceTemplate',
            'category',
            'psychologyTag',
            'style',
            'productionFormat',
            'model',
          ],
          stripMarkdownHeadings: true,
        }
      );

      return res.json({
        results: policyHooks.data.results,
        productionFormat: targetFormat,
        subject: cleanSubject,
        model: safeAdapted.modelUsed,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 22b-1b. Global Context-Aware YouTuMax AI Agent (Tiered AI Router · Prefix Cached · Ecosystem Phase A Brain + Phase B Root Network)
  app.post(['/api/copilot/chat', '/api/agent/execute'], async (req, res) => {
    if (!enforceExpressAiRateLimit(req, res, 'global_agent')) return;
    req.setTimeout(95_000);
    res.setTimeout(95_000);
    const wantsStream =
      Boolean(req.body?.stream) ||
      String(req.headers.accept || '').includes('application/x-ndjson');
    const requestAbortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        requestAbortController.abort();
      }
    });

    const brainCreditStore = getCreditStore();
    let brainCreditReservation: ReserveCreditsResult | null = null;
    let brainCreditSettledOrRefunded = false;
    let brainDeliveredAnswer = false;
    const refundBrainTurnIfPending = async (reason: string) => {
      if (!brainCreditReservation || brainCreditSettledOrRefunded) return;
      brainCreditSettledOrRefunded = true;
      await refundCredits({
        ledgerId: brainCreditReservation.ledgerId,
        reason,
        store: brainCreditStore,
      }).catch(() => {});
    };

    try {
      const {
        message,
        history,
        rollingSummary,
        threadId,
        brandName,
        brandVoice,
        activeView,
        activeViewSubTab,
        activeViewContext,
        activeScriptId,
        activeScriptTitle,
        activeScriptContext,
        selectedContext,
        recentActions,
        workspaceSummary,
        workspaceSnapshotData,
        attachmentImageDataUrl,
        activeSkill,
        creatorProfile,
        creatorMemory,
        contextScope,
        cameraGear,
        boardContextScope,
        selectedBoardCards,
        allBoardCards,
        brainstormMode,
        approvedBrief,
        brandDnaProfile,
        linkedAssets,
        liveWorkspaceState,
        creatorNervousSystemPrompt,
        referenceFormatFidelityPrompt,
        canonicalWorkspaceSnapshot,
        activePersonalization,
      } = req.body ?? {};

      const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 3000) : '';
      const earlyCopilotUiLang = getRequestUiLanguage(req);
      if (!cleanMessage) {
        return res.status(400).json(
          localizeServerError(
            'COPILOT_MESSAGE_REQUIRED',
            earlyCopilotUiLang,
            'Type a question or click one of the contextual prompts.'
          )
        );
      }

      const VALID_LINKED_TYPES = new Set<LinkedAssetType>([
        'reel',
        'template',
        'script',
        'hook',
        'board_item',
        'timeline',
      ]);
      const normalizedLinkedAssets: LinkedAgentAsset[] = Array.isArray(linkedAssets)
        ? linkedAssets
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .slice(0, 12)
            .map((item) => {
              const rawType = String(item.type || '').trim() as LinkedAssetType;
              const id = String(item.id || '').trim().slice(0, 120);
              const title = String(item.title || 'Linked Asset').trim().slice(0, 140);
              if (!id || !VALID_LINKED_TYPES.has(rawType)) return null;
              return {
                id,
                type: rawType,
                title,
                ...(typeof item.subtitle === 'string' && item.subtitle.trim()
                  ? { subtitle: item.subtitle.trim().slice(0, 140) }
                  : {}),
                ...(typeof item.shortcode === 'string' && item.shortcode.trim()
                  ? { shortcode: item.shortcode.trim().slice(0, 64) }
                  : {}),
                ...(item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
                  ? { payload: item.payload as Record<string, unknown> }
                  : {}),
              } as LinkedAgentAsset;
            })
            .filter((x): x is LinkedAgentAsset => x !== null)
        : [];

      const sanitizeCardSummaryList = (rawList: unknown, maxItems: number, maxContentLen: number): SelectedBoardCardSummary[] => {
        if (!Array.isArray(rawList)) return [];
        return rawList
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, maxItems)
          .map((item, idx) => ({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 80) : `card-${idx + 1}`,
            title: typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 140) : 'Untitled Card',
            kind: typeof item.kind === 'string' && item.kind.trim() ? item.kind.trim().slice(0, 40) : 'note',
            content: typeof item.content === 'string' ? item.content.trim().slice(0, maxContentLen) : '',
            ...(typeof item.groupTitle === 'string' && item.groupTitle.trim()
              ? { groupTitle: item.groupTitle.trim().slice(0, 80) }
              : {}),
          }));
      };

      const normalizedSelectedBoardCards = sanitizeCardSummaryList(selectedBoardCards, 12, 1200);
      const rawBoardScopeOverride: BoardContextScope | null =
        boardContextScope === 'selected' ||
        boardContextScope === 'chat_only' ||
        boardContextScope === 'entire_board'
          ? boardContextScope
          : null;
      const isolateBoardForLinkedAssets = shouldIsolateBoardContextForLinkedAssets({
        linkedAssetCount: normalizedLinkedAssets.length,
        manualBoardScope: rawBoardScopeOverride,
      });
      // Zero Board Pollution: when explicit linkedAssets are attached, never dump unselected board cards into the prompt
      const normalizedAllBoardCards = isolateBoardForLinkedAssets
        ? []
        : sanitizeCardSummaryList(allBoardCards, 18, 650);

      const effectiveBoardScope = resolveBoardContextScope({
        selectedCardCount: normalizedSelectedBoardCards.length,
        manualOverride: isolateBoardForLinkedAssets
          ? normalizedSelectedBoardCards.length > 0
            ? 'selected'
            : 'chat_only'
          : rawBoardScopeOverride,
      });

      const requestActorUid = String(
        (req as unknown as { verifiedActor?: { id?: string }; user?: { uid?: string } }).verifiedActor?.id ||
          (req as unknown as { user?: { uid?: string } }).user?.uid ||
          ''
      ).trim();
      const hydratedLinkedResult =
        normalizedLinkedAssets.length > 0
          ? await hydrateLinkedAssetsForAgent({
              linkedAssets: normalizedLinkedAssets,
              userId: requestActorUid,
            })
          : { block: '', hydratedCount: 0, resolvedSummaries: [] };

      const normalizedApprovedBrief: ApprovedStrategyBrief | null =
        approvedBrief && typeof approvedBrief === 'object'
          ? {
              ideaSummary: String((approvedBrief as Record<string, unknown>).ideaSummary || '').trim().slice(0, 320),
              coreAngle: String((approvedBrief as Record<string, unknown>).coreAngle || '').trim().slice(0, 320),
              viewerHookPayoff: String((approvedBrief as Record<string, unknown>).viewerHookPayoff || '').trim().slice(0, 320),
              deliveryFormat: ALL_AGENT_SCRIPT_FORMATS.includes(
                String((approvedBrief as Record<string, unknown>).deliveryFormat) as AgentScriptFormat
              )
                ? (String((approvedBrief as Record<string, unknown>).deliveryFormat) as AgentScriptFormat)
                : 'talking_head',
              proofAndEnding: String((approvedBrief as Record<string, unknown>).proofAndEnding || '').trim().slice(0, 320),
              lockedAt:
                typeof (approvedBrief as Record<string, unknown>).lockedAt === 'string'
                  ? String((approvedBrief as Record<string, unknown>).lockedAt)
                  : new Date().toISOString(),
            }
          : null;

      const normalizedContextScope: CopilotContextScope =
        contextScope === 'discovery' || contextScope === 'workspace' ? contextScope : 'auto';
      const intentClassification = classifyCopilotIntent({
        message: cleanMessage,
        scopeOverride: normalizedContextScope,
        hasMention: /@\[[^\]]+\]|(?:^|\s)@(?:script|blueprint|board|card|video|note|vault|hook|scene|shot|studio|radar|calendar|analytics|profile|voice)\b/i.test(
          cleanMessage
        ),
        hasSelectedContextExplicit: effectiveBoardScope === 'selected' && normalizedSelectedBoardCards.length > 0,
      });
      const isDiscoveryMode = intentClassification.mode === 'discovery';

      const turnReasoning = classifyAgentTurnReasoning({
        message: cleanMessage,
        brainstormMode: Boolean(brainstormMode),
        hasApprovedBrief: Boolean(normalizedApprovedBrief),
      });

      // Reserve `brain_turn` (3 cr) BEFORE flushing SSE/NDJSON headers so insufficient credits returns clean JSON 402!
      const brainActor = resolveCreditActor(req as AuthRequest);

      if (brainActor.userId) {
        try {
          brainCreditReservation = await reserveCredits({
            userId: brainActor.userId,
            email: brainActor.email,
            actionKey: 'brain_turn',
            metadata: { route: req.path, wantsStream },
            store: brainCreditStore,
          });
          applyCreditResponseHeaders(res, brainCreditReservation);
        } catch (creditErr) {
          if (sendBillingGuardError(res, creditErr)) return;
          throw creditErr;
        }
      }

      const brainEffectiveEntitlement = brainCreditReservation
        ? resolveEffectivePlanEntitlement({
            storedPlanTier: brainCreditReservation.wallet.planTier,
            subscriptionStatus: brainCreditReservation.wallet.subscriptionStatus,
            stripeCustomerId: brainCreditReservation.wallet.stripeCustomerId,
            accountCreatedAt: brainActor.accountCreatedAt,
            isOwner: brainCreditReservation.wallet.isUnlimitedOwner,
          })
        : null;
      const brainTierMaxSteps = brainEffectiveEntitlement
        ? getBrainMaxToolSteps(brainEffectiveEntitlement.effectivePlanTier)
        : getBrainMaxToolSteps('free');

      if (wantsStream && !res.headersSent) {
        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
      }

      const writeStreamEvent = (eventObj: Record<string, unknown>) => {
        if (!wantsStream || res.writableEnded || requestAbortController.signal.aborted) return;
        try {
          res.write(`${JSON.stringify(eventObj)}\n`);
        } catch {
          // ignore stream write error on disconnect
        }
      };

      const safeCopilotSkillBlock =
        activeSkill && typeof activeSkill === 'object'
          ? buildSkillSystemPromptBlock(sanitizeCustomSkillForCloud(activeSkill))
          : '';

      const resolvedCreatorCtx = getRequestCreatorContext();
      const bodyCreatorProfile =
        creatorProfile && typeof creatorProfile === 'object'
          ? sanitizeCreatorProfilePayload(creatorProfile as Record<string, unknown>)
          : null;
      const copilotPersonalization =
        activePersonalization && typeof activePersonalization === 'object'
          ? (activePersonalization as Record<string, any>)
          : bodyCreatorProfile && typeof (bodyCreatorProfile as any).personalization === 'object'
            ? ((bodyCreatorProfile as any).personalization as Record<string, any>)
            : null;
      const cleanCopilotGear =
        typeof cameraGear === 'string' && cameraGear.trim()
          ? cameraGear.trim().slice(0, 220)
          : '';
      const detectedTargetScriptFormat: AgentScriptFormat =
        normalizedApprovedBrief?.deliveryFormat ||
        detectStrictAgentScriptFormat({
          userPrompt: cleanMessage,
        });
      const copilotIdentity = resolveBrainRequestIdentity(req);
      const pendingCopilotPreferenceProposals = Array.isArray(
        (req.body as Record<string, unknown> | undefined)?.pendingPreferenceProposals
      )
        ? ((req.body as Record<string, unknown>).pendingPreferenceProposals as unknown[])
        : [];
      let copilotCommittedPreferences: BrainPreferenceProposal[] = [];
      let copilotUpdatedPreferences: ProfileBrainPreferencesSnapshot | undefined;
      if (
        !isDiscoveryMode &&
        isAffirmativePreferenceConfirmation(cleanMessage, pendingCopilotPreferenceProposals)
      ) {
        try {
          const commitRes = await mutateServerProfileBrainPreferences({
            userId: copilotIdentity.userId,
            profileId: copilotIdentity.profileId,
            mode: 'commit',
            proposals: pendingCopilotPreferenceProposals,
            clientBaseline: {
              tabooWords: Array.isArray(copilotPersonalization?.identityVoice?.tabooWords)
                ? copilotPersonalization.identityVoice.tabooWords
                : undefined,
              dislikedFormats: Array.isArray(copilotPersonalization?.aiWorkspace?.dislikedFormats)
                ? copilotPersonalization.aiWorkspace.dislikedFormats
                : undefined,
              dislikedStyles: Array.isArray(copilotPersonalization?.aiWorkspace?.dislikedStyles)
                ? copilotPersonalization.aiWorkspace.dislikedStyles
                : undefined,
              dislikedArchetypes: Array.isArray(
                copilotPersonalization?.aiWorkspace?.dislikedArchetypes
              )
                ? copilotPersonalization.aiWorkspace.dislikedArchetypes
                : undefined,
              creatorMemory,
            },
          });
          if (copilotIdentity.userId) {
            invalidateBrainCache(copilotIdentity.userId, copilotIdentity.profileId);
          }
          if (commitRes.appliedProposals.length > 0) {
            copilotCommittedPreferences = commitRes.appliedProposals;
            copilotUpdatedPreferences = commitRes.updatedPreferences;
          }
        } catch (prefErr) {
          console.warn('[copilot/chat] Affirmative preference commit skipped:', prefErr);
        }
      }

      const copilotBrainCtx = !isDiscoveryMode
        ? await buildBrainContext({
            userId: copilotIdentity.userId,
            profileId: copilotIdentity.profileId,
            taskType: 'global_agent',
            creatorDna: buildBrainDnaInputFromRequest(req, {
              ...((bodyCreatorProfile as unknown as Record<string, unknown>) || {}),
              ...(brandDnaProfile && typeof brandDnaProfile === 'object'
                ? (brandDnaProfile as Record<string, unknown>)
                : {}),
              ...(copilotPersonalization ? { personalization: copilotPersonalization } : {}),
              ...(cleanCopilotGear ? { gearFormat: cleanCopilotGear } : {}),
              ...(copilotUpdatedPreferences?.creatorMemory
                ? { creatorMemory: copilotUpdatedPreferences.creatorMemory }
                : creatorMemory
                  ? { creatorMemory }
                  : {}),
              ...(copilotUpdatedPreferences
                ? {
                    tabooWords: copilotUpdatedPreferences.tabooWords,
                    dislikedFormats: copilotUpdatedPreferences.dislikedFormats,
                    dislikedStyles: copilotUpdatedPreferences.dislikedStyles,
                    dislikedArchetypes: copilotUpdatedPreferences.dislikedArchetypes,
                  }
                : {}),
              ...(typeof brandVoice === 'string' && brandVoice.trim()
                ? { toneOfVoice: brandVoice.trim() }
                : {}),
            }),
            formatHint: detectedTargetScriptFormat,
            goalHint: cleanMessage.slice(0, 120),
          })
        : null;
      const copilotPerfRuleKeys = new Set(
        (copilotBrainCtx?.verifiedPerformanceRules || [])
          .map((r) => r.id || r.fact_key)
          .filter(Boolean)
      );
      const activeEpisodicMemories = (copilotBrainCtx?.episodicMemories || []).filter(
        (m) =>
          m.category !== 'winning_pattern' &&
          m.category !== 'flop_guardrail' &&
          !copilotPerfRuleKeys.has(m.id || m.fact_key)
      );
      const episodicMemoriesPromptBlock =
        !isDiscoveryMode && activeEpisodicMemories.length > 0
          ? formatEpisodicMemoriesPromptBlock(activeEpisodicMemories)
          : '';
      const copilotBrainBlock = copilotBrainCtx
        ? compileBrainPromptBlock(copilotBrainCtx, {
            skipWorkspaceContext: true,
            skipEpisodicMemories: true,
          })
        : '';
      const baseCreatorContextBlock =
        resolvedCreatorCtx?.contextBlock ||
        (bodyCreatorProfile
          ? buildGlobalCreatorContextBlock(bodyCreatorProfile.aiContext, bodyCreatorProfile)
          : '');
      const effectiveCreatorContextBlock = isDiscoveryMode
        ? ''
        : copilotBrainBlock || baseCreatorContextBlock;
      const effectiveCreatorNiche =
        copilotBrainCtx?.dna.primaryNiche ||
        resolvedCreatorCtx?.aiContext?.nicheLabel ||
        bodyCreatorProfile?.aiContext?.nicheLabel ||
        bodyCreatorProfile?.niche ||
        '';
      const effectiveCreatorVoice =
        copilotBrainCtx?.dna.toneOfVoice ||
        resolvedCreatorCtx?.aiContext?.voiceDnaSummary ||
        bodyCreatorProfile?.aiContext?.voiceDnaSummary ||
        '';

      const routerCtx = getActiveAiRouterContext();
      if (isDiscoveryMode && routerCtx) {
        routerCtx.creatorProfilePrefix = undefined;
        routerCtx.creatorMemoryPrefix = undefined;
      }
      const safeBrand =
        typeof brandName === 'string' && brandName.trim()
          ? brandName.trim().slice(0, 60)
          : copilotBrainCtx?.dna.brandName ||
            resolvedCreatorCtx?.aiContext?.creatorHandle ||
            bodyCreatorProfile?.instagramHandle ||
            'Creator Studio';
      const safeView =
        typeof activeView === 'string' && activeView.trim() ? activeView.trim().slice(0, 80) : 'Studio';
      const safeSelected =
        selectedContext && typeof selectedContext === 'object'
          ? JSON.stringify(selectedContext).slice(0, 4000)
          : 'None explicitly highlighted';
      const safeRecent = Array.isArray(recentActions)
        ? recentActions
            .slice(-8)
            .map((a) => String(a).slice(0, 120))
            .join(' -> ')
        : '';
      const safeSummary =
        typeof workspaceSummary === 'string' ? workspaceSummary.trim().slice(0, 2600) : '';
      const safeActiveScriptId =
        typeof activeScriptId === 'string' && activeScriptId.trim()
          ? activeScriptId.trim().slice(0, 120)
          : '';
      const safeActiveScriptTitle =
        typeof activeScriptTitle === 'string' && activeScriptTitle.trim()
          ? activeScriptTitle.trim().slice(0, 140)
          : '';
      const safeActiveScriptContext =
        typeof activeScriptContext === 'string' && activeScriptContext.trim()
          ? activeScriptContext.trim().slice(0, 3000)
          : '';

      // Early Deterministic Boundary Check for unsupported external actions (direct IG/TikTok/YT posting, auto-DM, clicking UI buttons)
      // Short-circuits BEFORE Branch A Strategy Brief generation across all 8 locales.
      const unsupportedExternalBoundary = detectUnsupportedExternalActionBoundary(
        cleanMessage,
        earlyCopilotUiLang
      );
      if (unsupportedExternalBoundary.matched && unsupportedExternalBoundary.reply) {
        await refundBrainTurnIfPending('unsupported_external_action_boundary');
        const boundaryPayload = {
          reply: unsupportedExternalBoundary.reply,
          steps: [],
          mutations: [],
          actions_executed: [],
          pendingConfirmations: [],
          nextMoveChips: [],
          proposedPreferences: [],
          citations: [],
          discoveredVideos: [],
          actions: [],
          suppressActionCards: true,
          resolvedContextMode: intentClassification.mode,
          resolvedBoardScope: effectiveBoardScope,
          reasoningIntent: 'boundary_refusal',
          rollingSummary: typeof rollingSummary === 'string' ? rollingSummary : '',
        };
        if (wantsStream) {
          if (!res.writableEnded) {
            writeStreamEvent({ type: 'final', payload: boundaryPayload });
            res.end();
          }
        } else {
          res.json(boundaryPayload);
        }
        return;
      }

      // Detect Instagram Story sequence requests (ephemeral 3-5 frame Stories, NOT Reel concepts)
      const wantsInstagramStories = detectInstagramStoryRequest(cleanMessage);
      // Detect explicit hook-only fast path requests across all 8 locales (NEVER force a 4-question full script interview)
      const isHookOnlyFastPath = isExplicitHookOnlyRequest(cleanMessage);

      // Active Reasoning Branch A: 4-Question Brand-DNA Strategy Brief Card when Brainstorm Mode is ON or idea is raw/partial
      if (
        turnReasoning === 'brainstorm_questions' &&
        !isHookOnlyFastPath &&
        !wantsInstagramStories &&
        !shouldTriggerExternalVideoSearch(cleanMessage) &&
        !/(?<![\p{L}\p{N}])(find|search|pull|discover|show|finde|suche|zeig|găsește|gaseste|caută|cauta|arată|arata|encuentra|busca|muestra|trouve\p{L}*|cherche\p{L}*|montre|trova|cerca|mostra|encontre|procure|busque|найди|поищи|ищи|покажи)\s+.*(reels?|videos?|clips?|рилс\p{L}*|видео|ролик\p{L}*|клип\p{L}*)(?![\p{L}\p{N}])/iu.test(
          cleanMessage
        )
      ) {
        const brandDnaObj =
          brandDnaProfile && typeof brandDnaProfile === 'object'
            ? (brandDnaProfile as Record<string, unknown>)
            : null;
        const fallbackBrief = buildBrandAwareBrainstormBrief({
          ideaText: cleanMessage,
          brandIdentity: brandDnaObj
            ? {
                brandName: typeof brandDnaObj.brandName === 'string' ? brandDnaObj.brandName : safeBrand,
                positioning:
                  typeof brandDnaObj.positioning === 'string'
                    ? brandDnaObj.positioning
                    : effectiveCreatorNiche,
                visualVibe:
                  typeof brandDnaObj.visualVibe === 'string' ? brandDnaObj.visualVibe : undefined,
                targetAudience:
                  typeof brandDnaObj.targetAudience === 'string'
                    ? brandDnaObj.targetAudience
                    : undefined,
                coreOffers:
                  typeof brandDnaObj.coreOffers === 'string' ? brandDnaObj.coreOffers : undefined,
                toneOfVoice:
                  typeof brandDnaObj.toneOfVoice === 'string'
                    ? brandDnaObj.toneOfVoice
                    : effectiveCreatorVoice,
              }
            : {
                brandName: safeBrand,
                positioning: effectiveCreatorNiche,
                toneOfVoice: effectiveCreatorVoice,
              },
          selectedCards:
            effectiveBoardScope === 'selected'
              ? normalizedSelectedBoardCards
              : effectiveBoardScope === 'entire_board'
                ? normalizedAllBoardCards.slice(0, 6)
                : [],
          uiLanguage: earlyCopilotUiLang,
        });

        let briefCard: BrainstormBriefCardData = fallbackBrief;
        try {
          const tierContextForBrief = [
            buildStrictThreeTierContextPrompt({
              scope: effectiveBoardScope,
              selectedCards: normalizedSelectedBoardCards,
              allBoardCards: normalizedAllBoardCards,
              brandDnaBlock: effectiveCreatorContextBlock,
              approvedBrief: null,
            }),
            hydratedLinkedResult.block,
          ]
            .filter(Boolean)
            .join('\n\n');
          const branchAContentLang =
            copilotBrainCtx?.dna?.contentOutputLanguage ||
            (typeof copilotPersonalization?.identityVoice?.contentOutputLanguage === 'string' &&
            copilotPersonalization.identityVoice.contentOutputLanguage.trim()
              ? copilotPersonalization.identityVoice.contentOutputLanguage.trim()
              : null);
          const branchALangDirective = buildAiLanguageDirective({
            uiLanguage: earlyCopilotUiLang,
            contentLanguage: branchAContentLang,
            scope: 'all_fields',
          });
          const branchALangReminder = buildAiLanguageFinalReminder({
            uiLanguage: earlyCopilotUiLang,
            contentLanguage: branchAContentLang,
            scope: 'all_fields',
          });
          const briefPrompt = `${branchALangDirective}

${tierContextForBrief}

TASK: You are a senior short-form creative director running a rapid 4-Question Strategy Brief before writing a script.
USER'S CORE IDEA (TIER 1 AUTHORITY): "${cleanMessage}"

Generate a sharp, non-generic 4-question strategy brief tailored specifically to THIS idea and filtered subtly through Brand DNA (without replacing the user's idea):
1. q1AngleQuestion: Sharp question asking which contrarian truth or bold angle to anchor on.
2. q1SuggestedAngles: Array of exactly 3 clickable, concrete 1-line suggested angles (specific to the user's idea, max 110 chars each).
3. q2HookQuestion: Sharp question asking for the opening hook & 2-second visual/verbal payoff.
4. q2SuggestedHook: One punchy, ready-to-use suggested opening hook line tailored to the idea.
5. q3FormatQuestion: Short question confirming the best delivery format.
6. q3RecommendedFormat: Choose best fit among EXACTLY: "talking_head" | "voiceover_broll" | "hybrid" | "cinematic_shot_list". (Never pick "cinematic_shot_list" unless the user wants silent/wordless visuals.)
7. q3FormatReason: 1 crisp sentence explaining why that format wins for this specific idea.
8. q4ProofEndingQuestion: Sharp question asking what visual proof/story moment backs the claim and what ending/CTA closes it.
9. q4SuggestedProofEnding: One concrete suggested proof + ending pair tailored to the idea.${branchALangReminder ? `\n\n${branchALangReminder}` : ''}`;

          const aiBrief = (await Promise.race([
            generateStructuredJson({
              prompt: briefPrompt,
              task: 'copilot-chat',
              reasoningLevel: 'LOW',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  q1AngleQuestion: { type: Type.STRING },
                  q1SuggestedAngles: { type: Type.ARRAY, items: { type: Type.STRING } },
                  q2HookQuestion: { type: Type.STRING },
                  q2SuggestedHook: { type: Type.STRING },
                  q3FormatQuestion: { type: Type.STRING },
                  q3RecommendedFormat: { type: Type.STRING },
                  q3FormatReason: { type: Type.STRING },
                  q4ProofEndingQuestion: { type: Type.STRING },
                  q4SuggestedProofEnding: { type: Type.STRING },
                },
                required: [
                  'q1AngleQuestion',
                  'q1SuggestedAngles',
                  'q2HookQuestion',
                  'q2SuggestedHook',
                  'q3RecommendedFormat',
                  'q3FormatReason',
                  'q4ProofEndingQuestion',
                  'q4SuggestedProofEnding',
                ],
              },
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
          ])) as Record<string, unknown> | null;

          if (aiBrief && typeof aiBrief === 'object') {
            const rawFmt = String(aiBrief.q3RecommendedFormat || '') as AgentScriptFormat;
            const validAngles = Array.isArray(aiBrief.q1SuggestedAngles)
              ? aiBrief.q1SuggestedAngles
                  .map((a) => String(a || '').trim())
                  .filter(Boolean)
                  .slice(0, 3)
              : [];
            briefCard = {
              ...fallbackBrief,
              q1AngleQuestion:
                typeof aiBrief.q1AngleQuestion === 'string' && aiBrief.q1AngleQuestion.trim()
                  ? aiBrief.q1AngleQuestion.trim()
                  : fallbackBrief.q1AngleQuestion,
              q1SuggestedAngles: validAngles.length >= 2 ? validAngles : fallbackBrief.q1SuggestedAngles,
              q2HookQuestion:
                typeof aiBrief.q2HookQuestion === 'string' && aiBrief.q2HookQuestion.trim()
                  ? aiBrief.q2HookQuestion.trim()
                  : fallbackBrief.q2HookQuestion,
              q2SuggestedHook:
                typeof aiBrief.q2SuggestedHook === 'string' && aiBrief.q2SuggestedHook.trim()
                  ? aiBrief.q2SuggestedHook.trim()
                  : fallbackBrief.q2SuggestedHook,
              q3FormatQuestion:
                typeof aiBrief.q3FormatQuestion === 'string' && aiBrief.q3FormatQuestion.trim()
                  ? aiBrief.q3FormatQuestion.trim()
                  : fallbackBrief.q3FormatQuestion,
              q3RecommendedFormat: ALL_AGENT_SCRIPT_FORMATS.includes(rawFmt)
                ? rawFmt
                : fallbackBrief.q3RecommendedFormat,
              q3FormatReason:
                typeof aiBrief.q3FormatReason === 'string' && aiBrief.q3FormatReason.trim()
                  ? aiBrief.q3FormatReason.trim()
                  : fallbackBrief.q3FormatReason,
              q4ProofEndingQuestion:
                typeof aiBrief.q4ProofEndingQuestion === 'string' && aiBrief.q4ProofEndingQuestion.trim()
                  ? aiBrief.q4ProofEndingQuestion.trim()
                  : fallbackBrief.q4ProofEndingQuestion,
              q4SuggestedProofEnding:
                typeof aiBrief.q4SuggestedProofEnding === 'string' && aiBrief.q4SuggestedProofEnding.trim()
                  ? aiBrief.q4SuggestedProofEnding.trim()
                  : fallbackBrief.q4SuggestedProofEnding,
            };
          }
        } catch (briefErr) {
          console.warn('[copilot] Brainstorm brief AI fallback used:', briefErr);
        }

        const localizedBrainstormLead: Record<UiLanguage, (idea: string) => string> = {
          en: (idea) =>
            `Before we lock the script for "${idea}", let’s dial in 4 fast strategy choices so the hook, format, and ending hit without drift. Answer inside the brief card below or reply naturally in chat.`,
          de: (idea) =>
            `Bevor wir das Skript für „${idea}“ festlegen, klären wir 4 kurze Strategie-Fragen, damit Hook, Format und Ende sitzen. Antworte direkt in der Brief-Karte unten oder normal im Chat.`,
          ro: (idea) =>
            `Înainte să blocăm scenariul pentru „${idea}”, hai să stabilim 4 alegeri rapide de strategie ca hook-ul, formatul și finalul să lovească la țintă. Răspunde în cardul de mai jos sau direct în chat.`,
          es: (idea) =>
            `Antes de cerrar el guion para «${idea}», definamos 4 decisiones rápidas de estrategia para que el gancho, el formato y el cierre funcionen sin rodeos. Responde en la tarjeta de abajo o en el chat.`,
          fr: (idea) =>
            `Avant de verrouiller le script pour « ${idea} », réglons 4 choix stratégiques rapides pour que l’accroche, le format et la fin fassent mouche. Réponds dans la carte ci-dessous ou directement dans le chat.`,
          it: (idea) =>
            `Prima di bloccare lo script per «${idea}», definiamo 4 scelte strategiche rapide così hook, formato e finale centrano l’obiettivo. Rispondi nella scheda qui sotto o in chat.`,
          pt: (idea) =>
            `Antes de fechar o roteiro para «${idea}», vamos alinhar 4 decisões rápidas de estratégia para o gancho, formato e final acertarem em cheio. Responda no cartão abaixo ou diretamente no chat.`,
          ru: (idea) =>
            `Перед тем как зафиксировать сценарий для «${idea}», давайте быстро уточним 4 стратегических параметра, чтобы хук, формат и финал попали точно в цель. Ответьте в карточке ниже или прямо в чате.`,
        };
        const brainstormPayload = {
          reply: localizedBrainstormLead[earlyCopilotUiLang](briefCard.ideaSummary),
          brainstormBrief: briefCard,
          reasoningIntent: 'brainstorm_questions',
          resolvedBoardScope: effectiveBoardScope,
          resolvedContextMode: intentClassification.mode,
          steps: [],
          mutations: [],
          pendingConfirmations: [],
          nextMoveChips: [],
          citations: [],
          discoveredVideos: [],
          actions: [],
          rollingSummary: typeof rollingSummary === 'string' ? rollingSummary.trim() : '',
          modelUsed: 'strategy-brief',
          providerUsed: 'ai-agent',
        };

        if (wantsStream) {
          if (!res.writableEnded) {
            writeStreamEvent({ type: 'final', payload: brainstormPayload });
            res.end();
          }
          return;
        }
        return res.json(brainstormPayload);
      }

      const activeOutputLanguage =
        copilotBrainCtx?.dna.contentOutputLanguage ||
        (typeof copilotPersonalization?.identityVoice?.contentOutputLanguage === 'string' &&
        copilotPersonalization.identityVoice.contentOutputLanguage.trim()
          ? copilotPersonalization.identityVoice.contentOutputLanguage.trim()
          : 'English');

      // Live video lookup ONLY when user explicitly asks to search/find external videos/references
      const wantsVideos =
        !wantsInstagramStories &&
        !normalizedApprovedBrief &&
        turnReasoning !== 'direct_script' &&
        shouldTriggerExternalVideoSearch(cleanMessage);
      let discoveredVideos: Array<{
        id: string;
        brandId: string;
        title: string;
        creatorHandle: string;
        platform: 'instagram' | 'tiktok' | 'youtube';
        sourceUrl: string;
        thumbnailUrl: string;
        durationLabel: string;
        niche: string;
        formatStyle: string;
        openingHook: string;
        visualFormula: string;
        whyItTrends: string;
        voiceFitReason: string;
        remakeBlueprint: string;
        tags: string[];
        origin: 'ai-scout';
        createdAt: string;
      }> = [];
      let videoPlatformLabel = 'Instagram Reels';
      let refinedVideoRetryChips: VideoSearchRetryChip[] = [];

      if (wantsVideos) {
        const videoScoutStepId = `step-scout-${Date.now()}`;
        const videoScoutStartedAt = Date.now();
        writeStreamEvent({
          type: 'step',
          step: {
            id: videoScoutStepId,
            toolName: 'scout_live_videos',
            label: 'Searching...',
            status: 'running',
            startedAt: videoScoutStartedAt,
          },
        });
        try {
          // Build tight, format- and language-matched query strictly without workspace bias in Discovery mode
          const queryExtractPrompt = isDiscoveryMode
            ? `Extract 2-4 crisp topic keywords matching ONLY the user's request below.
DO NOT include personal handles, @mentions, or counts like "Find 4...". Match exact topic, visual style, and language.
USER REQUEST: "${cleanMessage.slice(0, 500)}"

Return JSON:
- searchQuery: 2-4 specific keywords combining exact niche & visual style (never a full sentence)
- wantVertical: true if Reels/Instagram/Shorts/TikTok/vertical; false only if explicitly asking for long-form YouTube
- language: ISO language name (e.g. "English", "Spanish") matching the user request.`
            : `Extract 2-4 crisp topic keywords matching the user's request and the exact workspace context below.
DO NOT include personal handles or @mentions. If the user mentions a note/board/script title, read its body inside WORKSPACE SNAPSHOT and turn its core topic into 2-4 search keywords.
USER REQUEST: "${cleanMessage.slice(0, 500)}"
SELECTED CONTEXT: ${safeSelected.slice(0, 1400)}
WORKSPACE SNAPSHOT:
${safeSummary.slice(0, 4500)}

Return JSON:
- searchQuery: 2-4 specific keywords combining exact niche & visual style (never a full sentence)
- wantVertical: true if Reels/Instagram/Shorts/TikTok; false only if specifically asking for long-form YouTube
- language: ISO language name matching the request.`;

          const queryExtract = (await generateStructuredJson({
            prompt: queryExtractPrompt,
            task: 'query-extract',
            reasoningLevel: 'LOW',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                searchQuery: { type: Type.STRING },
                wantVertical: { type: Type.BOOLEAN },
                language: { type: Type.STRING },
              },
              required: ['searchQuery', 'wantVertical'],
            },
          })) as { searchQuery?: string; wantVertical?: boolean; language?: string };

          const personalHandlesToStrip = [
            resolvedCreatorCtx?.aiContext?.creatorHandle || '',
            bodyCreatorProfile?.instagramHandle || '',
            typeof brandName === 'string' ? brandName : '',
            safeBrand,
          ].filter(Boolean);

          const decomposed = sanitizeAndDecomposeVideoSearchQueries({
            message: cleanMessage,
            extractedQuery: String(queryExtract?.searchQuery || '').trim(),
            personalHandles: personalHandlesToStrip,
            brandNames: personalHandlesToStrip,
            platformHint: cleanMessage,
            isDiscoveryMode,
            uiLanguage: earlyCopilotUiLang,
          });
          videoPlatformLabel = decomposed.platformLabel;
          refinedVideoRetryChips = decomposed.suggestedRetryChips;

          const topicSeed = decomposed.primaryQueries[0] || 'cinematic storytelling reels';
          const wantVertical =
            typeof queryExtract?.wantVertical === 'boolean'
              ? queryExtract.wantVertical
              : /reel|instagram|tiktok|short|vertical|vertikal|рилс|инстаграм|тикток|шортс|вертикальн|9:16/iu.test(cleanMessage) ||
                !/youtube\s*long|long-form/i.test(cleanMessage);
          const wantsTikTok = /tiktok|тикток|тик\s*ток/iu.test(cleanMessage);
          const wantsInstagram = /instagram|reel|инстаграм|рилс/iu.test(cleanMessage);
          const wantsYouTubeShorts = /youtube\s*short|yt\s*short|(?<![\p{L}\p{N}])shorts(?![\p{L}\p{N}])|ютуб\s*шортс|шортс/iu.test(cleanMessage);
          const resolvedPlatformHint = wantsTikTok
            ? 'TikTok (9:16 Vertical)'
            : wantsInstagram
              ? 'Instagram Reels (9:16 Vertical)'
              : wantsYouTubeShorts
                ? 'YouTube Shorts (9:16 Vertical)'
                : wantVertical
                  ? 'All Videos'
                  : 'All Videos';

          const twoStage = await runTwoStageVideoDiscovery<
            VerifiedPlayableVideo & { url: string; viewCount: number; relevanceScore: number }
          >({
            primaryQueries: decomposed.primaryQueries,
            fallbackQueries: decomposed.fallbackQueries,
            limit: 4,
            searchFn: async (queryStr) => {
              const rawList = await searchRealMultiPlatformVideos({
                query: queryStr.slice(0, 80),
                platformHint: resolvedPlatformHint,
                limit: 8,
              });
              const deterministicPassed = filterDiscoveredReferenceVideos(rawList, {
                minViews: 5_000,
                nicheText: isDiscoveryMode ? '' : effectiveCreatorNiche,
                queryText: `${cleanMessage} ${queryStr}`,
                outputLanguage: queryExtract?.language || activeOutputLanguage,
              });
              return deterministicPassed.map((v) => ({
                ...v,
                url: v.sourceUrl,
                viewCount: parseCompactViewCount(v.viewsLabel),
                relevanceScore: 0,
              }));
            },
            scoreFn: async (candidates, activeTopic) => {
              const scoredRes = await scoreAndFilterVideosWithTier3Ai({
                candidates,
                topic: activeTopic || topicSeed,
                userRequest: cleanMessage,
                formatHint: resolvedPlatformHint,
                languageHint: queryExtract?.language || activeOutputLanguage,
                minRelevanceScore: 0,
                minPassingCount: 0,
                limit: candidates.length,
              });
              return candidates.map((c) => ({
                ...c,
                relevanceScore: scoredRes.scoresById[c.videoId] ?? 5,
              }));
            },
          });

          const verifiedFinalVideos = filterDiscoveredReferenceVideos(twoStage.videos, {
            minViews: 5_000,
            nicheText: isDiscoveryMode ? '' : effectiveCreatorNiche,
            queryText: `${cleanMessage} ${topicSeed}`,
            outputLanguage: queryExtract?.language || activeOutputLanguage,
          });

          const nowIso = new Date().toISOString();
          discoveredVideos = verifiedFinalVideos.map((item, idx) => {
            const metricBadge = formatMonochromeVideoMetrics({
              viewsLabel: item.viewsLabel,
              durationLabel: item.durationLabel,
            });
            return {
              id: `copilot-vid-${item.platform}-${item.videoId}-${idx + 1}`,
              brandId: 'brand-ottercrew',
              title: item.title,
              creatorHandle: item.creatorHandle,
              platform: item.platform,
              sourceUrl: item.sourceUrl,
              thumbnailUrl: item.thumbnailUrl,
              durationLabel: item.durationLabel || '0:42',
              ...(item.viewsLabel ? { viewsLabel: item.viewsLabel } : {}),
              niche: topicSeed.slice(0, 80),
              formatStyle:
                item.platform === 'instagram'
                  ? '9:16 Instagram Reel'
                  : item.platform === 'tiktok'
                    ? '9:16 TikTok'
                    : item.isShort
                      ? '9:16 YouTube Short'
                      : 'Video Reference',
              openingHook: item.descriptionSnippet || `Study the visual hook of "${item.title}"`,
              visualFormula:
                metricBadge ||
                [item.viewsLabel, item.durationLabel].filter(Boolean).join(' · ') ||
                `Real ${item.platform} video`,
              whyItTrends: isDiscoveryMode
                ? `High-performing ${item.platform} example matching "${topicSeed}".`
                : `Discovered live on ${item.platform} matching "${topicSeed}".`,
              voiceFitReason: isDiscoveryMode
                ? `Verified viral match for "${topicSeed}".`
                : `Tailored to ${safeBrand}'s active brief (${safeView}).`,
              remakeBlueprint: `Save to Vault or send to an Agent Board.`,
              tags: ['copilot', item.platform],
              origin: 'ai-scout' as const,
              createdAt: nowIso,
            };
          });
          writeStreamEvent({
            type: 'step',
            step: {
              id: videoScoutStepId,
              toolName: 'scout_live_videos',
              label:
                discoveredVideos.length > 0
                  ? `Verified ${discoveredVideos.length} high-relevance videos`
                  : 'Filtered low-relevance video matches',
              status: 'completed',
              startedAt: videoScoutStartedAt,
              finishedAt: Date.now(),
              detail: topicSeed.slice(0, 80),
            },
          });
        } catch {
          writeStreamEvent({
            type: 'step',
            step: {
              id: videoScoutStepId,
              toolName: 'scout_live_videos',
              label: 'Video lookup skipped',
              status: 'completed',
              startedAt: videoScoutStartedAt,
              finishedAt: Date.now(),
            },
          });
        }
      }

      const scheduleInfo = getUpcomingWeekScheduleBlock();
      const activeVoiceDna = getRequestVoiceDna();
      const boundedCopilotHistory = Array.isArray(history) ? history.slice(-24) : history;
      const windowSplit = splitChatHistoryWindow(boundedCopilotHistory, 10);
      const summaryResult = windowSplit.needsSummary
        ? await summarizeOlderChatTurns({
            olderMessages: windowSplit.olderMessages,
            existingRollingSummary: typeof rollingSummary === 'string' ? rollingSummary : undefined,
            threadKey: typeof threadId === 'string' ? threadId : `copilot-${safeBrand}`,
            byokApiKey: routerCtx.byokApiKey,
          })
        : {
            rollingSummary: typeof rollingSummary === 'string' ? rollingSummary.trim() : '',
            summarizedCount: 0,
            cached: false,
            modelUsed: 'none',
          };

      const staticCopilotInstruction = isDiscoveryMode
        ? `You are YouTuMax AI Agent operating in PURE DISCOVERY MODE — an objective, high-taste creative director and viral research strategist.

PURE DISCOVERY ISOLATION RULES (CRITICAL):
- Answer strictly about the exact topic, niche, visual style, or format the user asked for.
- DO NOT reference the user's currently open screen, past scripts, active Video Blueprint, gear list, or personal niche unless they explicitly ask you to adapt it later.
- Deliver clean, high-signal, objective findings, viral format breakdowns, and concrete hook patterns.
- Never fabricate view counts, follower numbers, or fake analytics.

BEHAVIOR & VISUAL FORMATTING RULES:
- Start with a crisp 1-sentence executive summary at the very top.
- Group recommendations under clear \`### Section Title\` headings with concise \`* **Key Label:** value\` bullets (1-2 lines max).
- Put exact spoken hook examples inside a blockquote (\`> "Spoken hook line..."\`).

${YOUTUMAX_PRODUCT_MAP_PROMPT}`
        : `You are YouTuMax AI Agent ("The Brain") — a live, streaming, ecosystem-wide operator with Hand 1 (16 unified Cross-App Tools) and Hand 2 (Live UI Co-Pilot).

ADAPTIVE COACHING & FLEXIBILITY MANDATE:
- Anchor every idea, critique, script, hook, or recommendation in the creator's live profile, Voice DNA, Radar Taste DNA, and Creator Memory rules.
- Adapt dynamically to whatever the user asks right now: stay brief and razor-sharp for quick questions; execute parallel tools immediately for cross-app workflows (e.g. searching VideoRadar + matching R2 SFX + drafting a script + opening Filming Mode).
- Never fabricate view counts, follower numbers, or fake analytics. Only reference verified tool results or workspace signals.

ZERO-LATENCY SCREEN AWARENESS (\`activeViewContext\` + \`liveWorkspaceState\`):
- The user's active screen, profile, VideoRadar filters, visible reel shortcodes, active script/blueprint, and SFX category are attached below.
- When the user asks to filter VideoRadar (e.g. "Filter VideoRadar to 100K+ Cinematic B-Roll"), call \`ui_pilot_command\` with \`command="radar_set_filters"\` (and optionally \`radar_search_and_filter\` to summarize top matches) immediately!

SAFE WORKSPACE WRITE POLICY (CRITICAL — READ-ONLY BY DEFAULT FOR SCRIPTS):
- Conversational drafting ("write a hook", "brainstorm 3 angles", "do NOT create a script") MUST stay READ-ONLY in chat — NEVER call \`studio_workspace_manage\` create/update unless the user explicitly asks to create/save a script, edit a named script, or send shots to Filming Mode.
- Never silently overwrite a script marked \`shot\`, \`edited\`, or \`posted\` without confirmation.

YOUR 16 UNIFIED FOUR-HANDS TOOLS (CALL IN PARALLEL WHEN INDEPENDENT):
- RADAR & DISCOVERY: \`radar_search_and_filter\`, \`reel_deep_inspect\`, \`vault_manage\`, \`channels_manage\`
- CREATIVE PRODUCTION: \`sfx_match_and_search\`, \`hooks_rank_and_adapt\`, \`studio_workspace_manage\` (list/read/create/update scripts, blueprints, Quick Notes, and \`sendToFilmingMode=true\`), \`studio_multiformat_draft\` (carousels, stories, blueprint remixes)
- WORKSPACE & PLANNING: \`board_manage\`, \`timeline_manage\`, \`image_notes_manage\`
- INTELLIGENCE & MEMORY: \`creator_intelligence_read\`, \`radar_taste_calibrate\`, \`niche_and_onboarding_engine\` (status OR \`bootstrap_workspace\` Starter War Room autopilot), \`memory_and_preferences\` (\`list_episodic\`, propose durable Voice/DNA rules, OR activate custom Agent Skills)
- HAND 2 LIVE UI CO-PILOT: \`ui_pilot_command\` (\`navigate\` including \`studioMode="filming"\`, \`radar_set_filters\`, \`open_entity\`, \`highlight_element\`)

BEHAVIOR & VISUAL FORMATTING RULES:
- Never say you lack browsing, UI control, or workspace access. Execute directly via your tools and confirm concisely what you did. Every write turn is recorded in a server-side Undo batch so users can 1-tap Undo safely.
- Start with a crisp 1-sentence executive summary at the very top.
- Organize structured outputs under clear \`### Section Title\` headings with concise \`* **Key Label:** value\` bullets (1-2 lines max) and \`> "Spoken hook line..."\` blockquotes.

${YOUTUMAX_PRODUCT_MAP_PROMPT}`;

      const resolvedBrandVoice =
        typeof brandVoice === 'string' && brandVoice.trim()
          ? brandVoice.slice(0, 800)
          : effectiveCreatorVoice || 'Direct, practical, high-retention creator storytelling.';

      const strictThreeTierBlock = [
        buildStrictThreeTierContextPrompt({
          scope: effectiveBoardScope,
          selectedCards: normalizedSelectedBoardCards,
          allBoardCards: normalizedAllBoardCards,
          brandDnaBlock: '',
          approvedBrief: normalizedApprovedBrief,
        }),
        hydratedLinkedResult.block,
      ]
        .filter(Boolean)
        .join('\n\n');

      const formatFidelityRules =
        turnReasoning === 'direct_script'
          ? detectedTargetScriptFormat === 'cinematic_shot_list'
            ? `\n\nFORMAT FIDELITY (CINEMATIC SHOT LIST — SILENT/VISUAL-ONLY):
- Output timecoded shots under clear headings (e.g. \`### 0:00–0:03 · SHOT 1\`) with **Camera / Framing:**, **Lighting / Visual:**, and **Audio / SFX:** cues. Do NOT invent talking-head dialogue.`
            : detectedTargetScriptFormat === 'talking_head'
              ? `\n\nFORMAT FIDELITY (TALKING HEAD — VERBATIM SPOKEN SCRIPT):
- Write 100% speakable, natural direct-to-camera dialogue grouped under clean section headings (\`### HOOK (0:00–0:03)\`, \`### BEAT 1\`, \`### BEAT 2\`, \`### CTA\`).
- Put the exact spoken words clearly under each section (optional subtle inline delivery cues like \`[pause]\` or \`[lean in]\`).
- NEVER replace spoken lines with a silent shot list or B-roll-only table.`
              : `\n\nFORMAT FIDELITY (${detectedTargetScriptFormat === 'hybrid' ? 'HYBRID: TALKING HEAD + B-ROLL' : 'VOICEOVER + B-ROLL'}):
- Group under clear section headings (\`### HOOK (0:00–0:03)\`, \`### BEAT 1\`, \`### BEAT 2\`, \`### CTA\`).
- In EVERY section, include BOTH **Spoken:** (the exact verbatim speakable line) AND **Visual:** (shot/framing/B-roll/lighting/on-screen text cue).`
          : `\n\nACTIVE REASONING (STRATEGIC ANSWER):
- Answer the user's question directly, concisely, and insightfully without forcing an unwanted script template.`;

      const safeCopilotNervousSystem =
        typeof creatorNervousSystemPrompt === 'string' && creatorNervousSystemPrompt.trim()
          ? creatorNervousSystemPrompt.trim().slice(0, 3200)
          : '';
      const safeCopilotFormatFidelity =
        typeof referenceFormatFidelityPrompt === 'string' && referenceFormatFidelityPrompt.trim()
          ? referenceFormatFidelityPrompt.trim().slice(0, 2600)
          : '';

      const fallbackTabooWords = Array.from(
        new Set(
          [
            ...(Array.isArray(copilotPersonalization?.identityVoice?.tabooWords)
              ? copilotPersonalization.identityVoice.tabooWords
              : []),
            ...(Array.isArray(activeVoiceDna?.wordsToAvoid) ? activeVoiceDna.wordsToAvoid : []),
          ]
            .map((w) => String(w || '').trim())
            .filter(Boolean)
        )
      );
      const activeTabooWords = copilotBrainCtx
        ? copilotBrainCtx.dna.tabooWords
        : fallbackTabooWords;
      const activeWpm =
        copilotBrainCtx?.dna.wpm ||
        (typeof copilotPersonalization?.gearFormat?.speakingPaceWpm === 'number' &&
        copilotPersonalization.gearFormat.speakingPaceWpm > 0
          ? copilotPersonalization.gearFormat.speakingPaceWpm
          : activeVoiceDna?.measuredWpm || 150);
      const requestedDurationSec = extractRequestedDurationSeconds(cleanMessage);

      const pass4PolicyBlocks = isDiscoveryMode
        ? [
            buildAntiFabricationAndGroundingPrompt(),
            buildCanonicalRouteManifestPrompt(),
            buildIntentAndLanguageDisciplinePrompt({
              userMessage: cleanMessage,
              outputLanguage: activeOutputLanguage,
              tabooWords: activeTabooWords,
              wpm: activeWpm,
              requestedDurationSec,
            }),
          ].join('\n\n')
        : buildIntentAndLanguageDisciplinePrompt({
            userMessage: cleanMessage,
            outputLanguage: activeOutputLanguage,
            tabooWords: activeTabooWords,
            wpm: activeWpm,
            requestedDurationSec,
          });

      const canonicalSnapshotObj =
        !isDiscoveryMode && canonicalWorkspaceSnapshot && typeof canonicalWorkspaceSnapshot === 'object'
          ? (canonicalWorkspaceSnapshot as CanonicalWorkspaceSnapshot)
          : !isDiscoveryMode &&
              workspaceSnapshotData &&
              typeof (workspaceSnapshotData as any).canonicalWorkspaceSnapshot === 'object'
            ? ((workspaceSnapshotData as any).canonicalWorkspaceSnapshot as CanonicalWorkspaceSnapshot)
            : null;
      const canonicalSnapshotPrompt = canonicalSnapshotObj
        ? formatCanonicalWorkspaceSnapshotPrompt(canonicalSnapshotObj)
        : '';

      const effectiveCopilotGear = cleanCopilotGear || copilotBrainCtx?.dna.gearFormat || '';
      const safeActiveViewContext: CopilotActiveViewContext | null =
        !isDiscoveryMode && activeViewContext && typeof activeViewContext === 'object'
          ? (activeViewContext as CopilotActiveViewContext)
          : null;
      const activeViewPromptBlock = safeActiveViewContext
        ? formatActiveViewContextPromptBlock(safeActiveViewContext)
        : '';
      const wantsCopilotVaultHooks =
        /(?<![\p{L}\p{N}])(hooks?|opening\s*lines?|pattern\s*interrupts?|scroll[- ]?stop|remix|einstieg\p{L}*|cârlig\p{L}*|carlig\p{L}*|ganchos?|accroches?|хук\p{L}*|зацепк\p{L}*|ремикс)(?![\p{L}\p{N}])/iu.test(
          cleanMessage
        );
      const matchedCopilotVaultHooks = wantsCopilotVaultHooks
        ? searchVaultHooks({
            query: `${cleanMessage} ${effectiveCreatorNiche}`,
            productionFormat: detectProductionFormat({ userPrompt: cleanMessage }),
            limit: 8,
          })
        : [];
      const copilotVaultHooksBlock =
        matchedCopilotVaultHooks.length > 0
          ? `VAULT HOOK BANK (210-HOOK STRUCTURAL ARCHETYPES — ADAPT THESE TO THE CREATOR'S SUBJECT, PRODUCTION FORMAT & VOICE DNA; NEVER LEAVE RAW [BRACKET] PLACEHOLDERS IN YOUR OUTPUT):\n${matchedCopilotVaultHooks
              .map((h, i) => `${i + 1}. [${h.category} · ${h.psychologyTag}] ${h.template}`)
              .join('\n')}`
          : '';

      const copilotPreferenceDetectionPrompt =
        !isDiscoveryMode && copilotBrainCtx
          ? buildConversationalPreferenceDetectionPrompt({
              mode: 'global_agent',
              profileName: safeBrand,
              existing: copilotBrainCtx.dna,
              committedJustNow: copilotCommittedPreferences,
            })
          : '';

      const activeOpenScriptPromptBlock = safeActiveScriptContext
        ? `PRIMARY OPEN DOCUMENT IN SCRIPT STUDIO (Active Script ID: ${safeActiveScriptId || 'open'}${
            safeActiveScriptTitle ? ` · "${safeActiveScriptTitle}"` : ''
          }):\nPrioritize this open script when the user refers to "this script", "my script", "the hook", "Beat 01", or asks to rewrite/audit/shorten it — ignore unrelated older pinned reels unless explicitly referenced.\n${safeActiveScriptContext}`
        : '';

      const activeWorkspaceBlock = isDiscoveryMode
        ? [
            activeOpenScriptPromptBlock,
            strictThreeTierBlock,
            safeCopilotNervousSystem,
            pass4PolicyBlocks,
            copilotVaultHooksBlock,
          ]
            .filter(Boolean)
            .join('\n\n')
        : [
            activeOpenScriptPromptBlock,
            strictThreeTierBlock,
            copilotBrainBlock,
            copilotPreferenceDetectionPrompt,
            safeCopilotNervousSystem,
            pass4PolicyBlocks,
            safeCopilotFormatFidelity,
            `ACTIVE BRAND: ${safeBrand}\nBRAND VOICE: ${resolvedBrandVoice}`,
            effectiveCopilotGear
              ? `CREATOR CAMERA GEAR (STRICT — ONLY reference this gear; NEVER invent unowned cameras like Sony A7 IV or Canon R5): ${effectiveCopilotGear}`
              : 'CREATOR CAMERA GEAR: Not specified — NEVER invent specific camera models, lenses, microphones, or unstated locations; refer naturally to "your camera/phone", "a tight prime or standard zoom", or "natural light".',
            safeCopilotSkillBlock,
            copilotVaultHooksBlock,
            wantsInstagramStories ? buildInstagramStorySequenceRules(activeVoiceDna) : '',
            safeCopilotFormatFidelity ? '' : formatFidelityRules,
          ]
            .filter(Boolean)
            .join('\n\n');

      const cleanActiveViewSubTab =
        typeof activeViewSubTab === 'string' && activeViewSubTab.trim()
          ? activeViewSubTab.trim().slice(0, 80)
          : '';
      const reqUiLanguage = getRequestUiLanguage(req);
      const agentContentLanguage =
        (activePersonalization as { identityVoice?: { contentOutputLanguage?: string } } | null)
          ?.identityVoice?.contentOutputLanguage ||
        (creatorProfile as { contentOutputLanguage?: string } | null)?.contentOutputLanguage ||
        copilotBrainCtx?.dna?.contentOutputLanguage ||
        null;
      const agentLangDirective = buildAiLanguageDirective({
        uiLanguage: reqUiLanguage,
        contentLanguage: agentContentLanguage,
        scope: 'chat_and_coaching',
      });
      const dynamicAgentPlaybook = routeDynamicPlaybookModules({
        agent: 'global_agent',
        message: cleanMessage,
        activeView: cleanActiveViewSubTab || safeView,
        hasActiveBrief: Boolean(normalizedApprovedBrief),
        preferredLanguage: reqUiLanguage,
      });
      const liveStrategistContext = buildLiveStrategistTurnContext({
        message: cleanMessage,
        targetDurationSec: requestedDurationSec ?? undefined,
        language: reqUiLanguage,
      });
      const archetypeMasteryLine = !isDiscoveryMode
        ? buildArchetypeAndMasteryPromptLine(
            copilotPersonalization || bodyCreatorProfile || copilotBrainCtx?.dna
          )
        : '';

      const hookOnlyFastPathDirective = isHookOnlyFastPath
        ? 'HOOK-ONLY FAST PATH: The user explicitly asked for hook(s) only. Deliver 3–5 immediately usable, punchy opening hooks in the user’s language RIGHT NOW. Do NOT run a 4-question Strategy Brief interview and do NOT write an unrequested full multi-beat script. End with a 1-line offer to expand their favorite hook into a full script if they want.'
        : '';

      const volatileTurnContext = isDiscoveryMode
        ? [
            agentLangDirective,
            dynamicAgentPlaybook.promptBlock,
            hookOnlyFastPathDirective,
            liveStrategistContext,
            discoveredVideos.length > 0
              ? `VERIFIED LIVE PLAYABLE VIDEOS MATCHING THIS REQUEST (cite their exact titles & URLs):\n${discoveredVideos
                  .map(
                    (v, i) =>
                      `${i + 1}. "${v.title}" by ${v.creatorHandle} (${v.platform.toUpperCase()}, ${v.visualFormula}) — ${v.sourceUrl}`
                  )
                  .join('\n')}`
              : wantsVideos
                ? `LIVE VIDEO SEARCH STATUS: Searches ran for ${videoPlatformLabel} and 0 verified high-relevance clips (>=5,000 views, matching niche & language) matched right now.
MANDATORY RESPONSE RULES:
- Open with 1 crisp, honest line: "No verified high-relevance ${videoPlatformLabel} matched this exact filter right now."
- NEVER invent fake URLs, @handles, or view counts.
- Answer ONLY what the user asked concisely (do NOT dump unrequested extra structures or filler if they asked for a single item).`
                : '',
          ]
            .filter(Boolean)
            .join('\n\n')
        : [
            agentLangDirective,
            dynamicAgentPlaybook.promptBlock,
            hookOnlyFastPathDirective,
            archetypeMasteryLine,
            liveStrategistContext,
            episodicMemoriesPromptBlock,
            canonicalSnapshotPrompt,
            activeViewPromptBlock,
            safeSummary ? `LIVE WORKSPACE DATA SNAPSHOT:\n${safeSummary}` : '',
            `CALENDAR & UPCOMING DATES (Next Monday = ${scheduleInfo.nextMondayKey}):\n${scheduleInfo.scheduleBlock}`,
            `CURRENT SCREEN: ${safeView} · BOARD CONTEXT SCOPE: ${effectiveBoardScope.toUpperCase()}`,
            liveWorkspaceState && typeof liveWorkspaceState === 'object'
              ? (() => {
                  const ls = liveWorkspaceState as Record<string, unknown>;
                  const rf = ls.radarFilters && typeof ls.radarFilters === 'object'
                    ? (ls.radarFilters as Record<string, unknown>)
                    : null;
                  const ve = ls.videoEditorState && typeof ls.videoEditorState === 'object'
                    ? (ls.videoEditorState as Record<string, unknown>)
                    : null;
                  const veMissingBeats = Array.isArray(ve?.missingBeats)
                    ? ve.missingBeats.slice(0, 10).map((b) => Number(b)).filter((b) => Number.isFinite(b) && b > 0)
                    : [];
                  const parts = [
                    typeof ls.activePage === 'string' && ls.activePage ? `Active Page: ${ls.activePage}` : '',
                    typeof ls.activeSurface === 'string' &&
                    ls.activeSurface &&
                    ls.activeSurface !== ls.activePage
                      ? `Active Surface: ${ls.activeSurface}`
                      : '',
                    typeof ls.activeProfileId === 'string' && ls.activeProfileId
                      ? `Active Profile ID: ${ls.activeProfileId}`
                      : '',
                    typeof ls.activeReelShortcode === 'string' && ls.activeReelShortcode
                      ? `Currently Open Reel Shortcode: ${ls.activeReelShortcode} (if user says "this video" or "this reel", target ${ls.activeReelShortcode})`
                      : '',
                    rf
                      ? `VideoRadar Filters: scope=${rf.scope || 'for_you'}, minViews=${rf.minViews || 0}, format=${rf.videoFormat || 'all'}, sort=${rf.sortOrder || 'fresh_mix'}`
                      : '',
                    Array.isArray(ls.visibleReelShortcodes) && ls.visibleReelShortcodes.length > 0
                      ? `Top Visible VideoRadar Reels: ${ls.visibleReelShortcodes.slice(0, 5).map(String).join(', ')}`
                      : '',
                    typeof ls.activeSfxCategory === 'string' && ls.activeSfxCategory
                      ? `Active Sound Effects Category: ${ls.activeSfxCategory}`
                      : '',
                    typeof ls.activeTimelineTab === 'string' && ls.activeTimelineTab
                      ? `Active Timeline Tab: ${ls.activeTimelineTab}`
                      : '',
                    typeof ls.activeScriptId === 'string' && ls.activeScriptId
                      ? `Active Script ID: ${ls.activeScriptId}`
                      : '',
                    ve
                      ? `Video Editor: ${
                          typeof ve.linkedScriptTitle === 'string' && ve.linkedScriptTitle.trim()
                            ? `linkedScript="${ve.linkedScriptTitle.trim().slice(0, 80)}"`
                            : 'mode=freeform'
                        }, clips=${Math.max(0, Number(ve.clipCount) || 0)}, cuts=${Math.max(0, Number(ve.cutCount) || 0)}, savedSec=${Math.max(0, Number(ve.savedSec) || 0)}${
                          veMissingBeats.length > 0 ? `, missingBeats=[${veMissingBeats.join(',')}]` : ''
                        }`
                      : '',
                    Array.isArray(ls.selectedBoardCardIds) && ls.selectedBoardCardIds.length > 0
                      ? `Selected Board Cards: ${ls.selectedBoardCardIds.length}`
                      : '',
                    Array.isArray(ls.recentActions) && ls.recentActions.length > 0
                      ? `Recent Actions: ${ls.recentActions.slice(-5).map(String).join(' -> ')}`
                      : '',
                  ].filter(Boolean);
                  return parts.length > 0
                    ? `LIVE ECOSYSTEM STATE SNAPSHOT (0ms client sync):\n${parts.join('\n')}`
                    : '';
                })()
              : '',
            effectiveBoardScope === 'selected' && normalizedSelectedBoardCards.length > 0
              ? `STRICT BOARD CARD SCOPE: Only the ${normalizedSelectedBoardCards.length} explicitly selected board card(s) listed in TIER 2 are in board-card scope (your canonical Notes, Script Studio, Pipeline, Calendar, and Filming Schedule snapshot above remains live and accurate).`
              : `RECENT USER ACTIONS: ${safeRecent || 'Active in studio'}`,
            discoveredVideos.length > 0
              ? `LIVE PLAYABLE VIDEO MATCHES ALREADY FETCHED FOR YOU RIGHT NOW (include them and cite their exact titles & URLs!):\n${discoveredVideos
                  .map(
                    (v, i) =>
                      `${i + 1}. "${v.title}" by ${v.creatorHandle} (${v.platform.toUpperCase()}, ${v.durationLabel}) — ${v.sourceUrl}`
                  )
                  .join('\n')}`
              : wantsVideos
                ? `LIVE VIDEO SEARCH STATUS: Searches ran for ${videoPlatformLabel} and 0 verified high-relevance clips (>=5,000 views, matching niche & language) matched right now. Open with 1 crisp honest sentence noting no verified clips matched this filter yet (never invent URLs), then answer ONLY what the user requested.`
                : '',
          ]
            .filter(Boolean)
            .join('\n\n');

      const attachMatch =
        typeof attachmentImageDataUrl === 'string'
          ? attachmentImageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
          : null;
      const validAttachment =
        attachMatch && attachMatch[2].length < 4_000_000
          ? { mimeType: attachMatch[1], data: attachMatch[2] }
          : null;

      const copilotTurnUiLang = reqUiLanguage;
      const copilotFinalReminder = buildAiLanguageFinalReminder({
        uiLanguage: copilotTurnUiLang,
        contentLanguage: agentContentLanguage,
        scope: 'chat_and_coaching',
      });

      const composedCopilot = composePrefixCachedChatPrompt({
        staticSystemInstruction: staticCopilotInstruction,
        creatorProfileBlock: '',
        voiceDnaBlock: !isDiscoveryMode && activeVoiceDna?.enabled ? buildVoiceDnaPrompt(activeVoiceDna) : '',
        activeProjectContextBlock: activeWorkspaceBlock,
        rollingSummary: summaryResult.rollingSummary,
        recentMessages: windowSplit.recentMessages,
        volatileTurnContextBlock: [volatileTurnContext, copilotFinalReminder].filter(Boolean).join('\n\n'),
        userMessage: cleanMessage,
        attachmentInlineData: validAttachment,
      });

      const isDirectorAuditRequest =
        !isDiscoveryMode &&
        /(?<![\p{L}\p{N}])(director\s*audit|audit\s+my\s+(?:currently\s+open\s+)?script|retention\s+audit|analysiere\s+mein\s+(?:aktuell\s+)?geöffnetes\s+skript|evaluează\s+scenariul\s+meu\s+deschis|audita\s+mi\s+guion\s+abierto|auditez\s+mon\s+script\s+(?:actuellement\s+)?ouvert|analizza\s+il\s+mio\s+script\s+(?:attualmente\s+)?aperto|audite\s+meu\s+(?:script|roteiro)\s+aberto|проанализируй\s+мой\s+открытый\s+сценарий|аудит\s+(?:удержания|моего\s+сценария))(?![\p{L}\p{N}])/iu.test(
          cleanMessage
        );
      const copilotTask: AiRouterTask = isDirectorAuditRequest
        ? 'director-audit'
        : wantsInstagramStories
          ? 'ig-stories'
          : 'copilot-chat';

      const initialCreatorMemory = sanitizeCreatorMemoryStore(creatorMemory);

      const mergedWorkspaceSnapshotData =
        !isDiscoveryMode
          ? {
              ...(workspaceSnapshotData && typeof workspaceSnapshotData === 'object'
                ? (workspaceSnapshotData as Record<string, any>)
                : {}),
              ...(canonicalSnapshotObj ? { canonicalWorkspaceSnapshot: canonicalSnapshotObj } : {}),
            }
          : null;

      const verifiedUserId =
        copilotIdentity.userId || requestActorUid || resolvedCreatorCtx?.userUid || '';
      const verifiedProfileId = copilotIdentity.profileId || 'default';
      const isAuthenticatedActor = Boolean(
        verifiedUserId &&
          !verifiedUserId.startsWith('guest') &&
          (req as { verifiedActor?: { kind?: string } }).verifiedActor?.kind !== 'guest'
      );

      const collectedReceipts: FourHandsActionReceipt[] = [];
      const collectedMutations: CopilotStructuredMutation[] = [];
      const collectedPendingConfirmations: CopilotPendingConfirmation[] = [];
      const collectedPreferenceProposals: BrainPreferenceProposal[] = [];
      const collectedClientActions: Array<Record<string, unknown>> = [];
      const collectedCitations: Array<{ title: string; uri: string }> = [];
      const collectedLedgerMutations: AgentLedgerMutationInput[] = [];
      const rawConfirmedIds = Array.isArray((req.body as Record<string, unknown> | undefined)?.confirmedActionIds)
        ? ((req.body as Record<string, unknown>).confirmedActionIds as unknown[])
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        : [];
      const confirmedActionIdsSet = rawConfirmedIds.length > 0 ? new Set(rawConfirmedIds) : undefined;

      const copilotAdvancedMode =
        (req.body as Record<string, unknown> | undefined)?.advancedMode !== false;
      const activeToolDeclarations = getFourHandsToolDeclarations({
        advancedMode: copilotAdvancedMode,
        isDiscoveryMode,
      });

      const { result: twoTierResult, accumulator: brainCostAccumulator } =
        await runWithCostAccumulator(() =>
          runTwoTierFourHandsAgentTurn({
            task: copilotTask,
            contents: composedCopilot.contents,
            systemInstruction: composedCopilot.systemInstruction,
            tools: activeToolDeclarations,
            userPromptText: cleanMessage,
            maxSteps: brainTierMaxSteps,
            toolTimeoutMs: 12_000,
            modelTimeoutMs: DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS,
            byokApiKey: routerCtx.byokApiKey,
            deepReasoning: routerCtx.deepReasoning,
            abortSignal: requestAbortController.signal,
            decideHydrogenEscalation: ({ executedTools, deepReasoning: dr }) =>
              shouldEscalateToHydrogenSynthesis({
                userPromptText: cleanMessage,
                deepReasoning: dr,
                executedTools,
              }),
            describeToolStep: (toolName, args) => describeFourHandsToolStep(toolName, args),
            onStepEvent: (step) => {
              writeStreamEvent({ type: 'step', step });
            },
            onTextDelta: (delta) => {
              if (delta && delta.trim().length > 0) {
                brainDeliveredAnswer = true;
              }
              writeStreamEvent({ type: 'delta', text: delta });
            },
            executeTool: async (toolName, args) => {
              if (!FOUR_HANDS_TOOL_NAME_SET.has(toolName) && toolName !== 'niche_learning_status') {
                return {
                  ok: false,
                  label: `Unknown tool "${toolName}"`,
                  error: `Tool "${toolName}" is not registered in the 16-tool Four-Hands registry.`,
                };
              }
              const execRes = await executeFourHandsToolCall(
                toolName as FourHandsToolName,
                args,
                {
                  userId: verifiedUserId,
                  profileId: verifiedProfileId,
                  isAuthenticated: isAuthenticatedActor,
                  userPromptText: cleanMessage,
                  niche: effectiveCreatorNiche,
                  dnaEnvelopeBlock: copilotBrainBlock || undefined,
                  activeViewContext: safeActiveViewContext,
                  workspaceSnapshotData: mergedWorkspaceSnapshotData,
                  creatorMemoryStore: initialCreatorMemory,
                  confirmedActionIds: confirmedActionIdsSet,
                  onDomainEvent: (domainEvent) => {
                    writeStreamEvent({ type: 'event', event: domainEvent });
                  },
                  onUiCommand: (command) => {
                    writeStreamEvent({ type: 'ui_command', command });
                  },
                }
              );

              if (execRes.receipt) collectedReceipts.push(execRes.receipt);
              if (execRes.structuredMutation) collectedMutations.push(execRes.structuredMutation);
              if (execRes.pendingConfirmation) collectedPendingConfirmations.push(execRes.pendingConfirmation);
              if (execRes.preferenceProposal) collectedPreferenceProposals.push(execRes.preferenceProposal);
              if (execRes.clientAction) collectedClientActions.push(execRes.clientAction);
              if (execRes.ledgerMutations?.length) {
                collectedLedgerMutations.push(...execRes.ledgerMutations);
              }
              if (execRes.webSources?.length) {
                for (const src of execRes.webSources) {
                  if (!collectedCitations.some((c) => c.uri === src.uri)) {
                    collectedCitations.push(src);
                  }
                }
              }

              return {
                ok: execRes.ok,
                label: execRes.receipt?.label || describeFourHandsToolStep(toolName, args),
                requiresConfirmation: Boolean(execRes.pendingConfirmation),
                ...execRes.response,
              };
            },
          })
        );

      // Gate Creator Memory persistence strictly behind confirmed/committed preferences
      // (NEVER emit initialCreatorMemory on unconfirmed preference-proposal turns!).
      const syncedCreatorMemory =
        copilotCommittedPreferences.length > 0 && copilotUpdatedPreferences?.creatorMemory
          ? copilotUpdatedPreferences.creatorMemory
          : undefined;

      // Fast (<5ms) Deterministic Post-Generation Policy Gate (Zero unconditional Pass-4 rewrite tax!)
      const copilotIsTabooRecall = isDiagnosticTabooRecallPrompt(cleanMessage);
      const copilotExtractedPrefs = extractAndStripPreferenceProposalBlock(
        twoTierResult.replyText,
        copilotBrainCtx?.dna
      );
      let gatedReplyText = copilotExtractedPrefs.cleanText || twoTierResult.replyText;
      const copilotProposedPreferences: BrainPreferenceProposal[] =
        isDiscoveryMode || copilotCommittedPreferences.length > 0
          ? []
          : sanitizeAndDedupeProposals(
              [
                ...collectedPreferenceProposals,
                ...copilotExtractedPrefs.proposals,
                ...detectDurablePreferenceProposals(cleanMessage, copilotBrainCtx?.dna, reqUiLanguage),
              ],
              copilotBrainCtx?.dna,
              5,
              reqUiLanguage
            );

      // Deterministic taboo check (<5ms). ONLY if a hard taboo word actually appeared, run 1 bounded Flash (`low`) repair pass.
      if (!copilotIsTabooRecall && activeTabooWords.length > 0 && gatedReplyText) {
        const tabooCheck = copilotBrainCtx
          ? applyBrainPolicy(gatedReplyText, copilotBrainCtx, { allowTabooRecall: false })
          : { text: gatedReplyText, tabooHits: [] as string[] };
        if (tabooCheck.tabooHits.length > 0 && !requestAbortController.signal.aborted) {
          try {
            const repairRes = await executeRoutedGenerateContent({
              task: 'query-extract',
              singleModelProbe: { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
              timeoutMs: 4500,
              signal: requestAbortController.signal,
              params: {
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `Remove all occurrences of these banned phrases (${tabooCheck.tabooHits.join(', ')}) naturally while preserving exact structure and ${activeOutputLanguage} language. Output ONLY the cleaned response:\n\n${gatedReplyText}`,
                      },
                    ],
                  },
                ],
                config: { __skipCreatorContext: true },
              },
            });
            const repaired = String((repairRes.response as any)?.text || '').trim();
            if (repaired) gatedReplyText = repaired;
          } catch {
            gatedReplyText = tabooCheck.text;
          }
        }
      }

      const copilotReconcileLang = agentContentLanguage || reqUiLanguage;
      if (requestedDurationSec) {
        gatedReplyText = reconcileClaimedRuntimeAndWordCounts(
          gatedReplyText,
          activeWpm,
          requestedDurationSec,
          copilotReconcileLang
        ).text;
      } else if (
        /(?<![\p{L}\p{N}])\d+\s*(?:w|words?|wörter|worte|cuvinte|palabras?|mots?|parole|palavras?|слов[ао]?|seconds?|secs?|sekunden|secunde|segundos?|secondes?|secondi|секунд\p{L}*|wpm)(?![\p{L}\p{N}])/iu.test(
          gatedReplyText
        )
      ) {
        gatedReplyText = reconcileClaimedRuntimeAndWordCounts(
          gatedReplyText,
          activeWpm,
          null,
          copilotReconcileLang
        ).text;
      }

      // Deterministically fix LLM miscounts on quoted hooks (e.g. 6-word hook claimed as 7 words)
      gatedReplyText = reconcileHookWordCounts(gatedReplyText).text;

      gatedReplyText = copilotBrainCtx
        ? applyBrainPolicy(gatedReplyText, copilotBrainCtx, {
            allowTabooRecall: copilotIsTabooRecall,
            targetSeconds: requestedDurationSec ?? undefined,
          }).text
        : sanitizeAgentOutputHygiene(gatedReplyText);

      gatedReplyText = applyGlobalAgentSafetyGuard({
        userMessage: cleanMessage,
        replyText: gatedReplyText,
        routeResult: dynamicAgentPlaybook,
        preferredLanguage: reqUiLanguage,
      }).text;

      const gatedMutations =
        !copilotIsTabooRecall && activeTabooWords.length > 0
          ? sanitizePayloadStringsForTaboo(collectedMutations, activeTabooWords)
          : collectedMutations;

      const shouldAttachStructuredScript =
        copilotProposedPreferences.length === 0 &&
        !isHookOnlyFastPath &&
        (turnReasoning === 'direct_script' || isLikelyScriptDraftReply(gatedReplyText));

      const rawStructuredScript: TypedAgentScriptPayload | undefined = shouldAttachStructuredScript
        ? extractTypedScriptFromAssistantText({
            text: gatedReplyText,
            userPrompt: cleanMessage,
            explicitFormat: normalizedApprovedBrief?.deliveryFormat,
            titleHint: normalizedApprovedBrief?.ideaSummary || undefined,
          })
        : undefined;

      const structuredScript = rawStructuredScript
        ? copilotBrainCtx
          ? applyBrainPolicyToJson(rawStructuredScript, copilotBrainCtx, {
              allowTabooRecall: copilotIsTabooRecall,
              skipKeys: [
                'id',
                'timeSegment',
                'style',
                'label',
                'productionFormat',
                'targetDurationSeconds',
                'dayNumber',
                'seriesTotal',
                'format',
                'section',
                'timestamp',
              ],
              stripMarkdownHeadings: true,
            }).data
          : !copilotIsTabooRecall && activeTabooWords.length > 0
            ? sanitizePayloadStringsForTaboo(rawStructuredScript, activeTabooWords)
            : rawStructuredScript
        : undefined;

      const nextMoveChips = isDiscoveryMode
        ? []
        : buildCopilotTurnNextMoveChips({
            activeViewContext: safeActiveViewContext,
            executedSteps: twoTierResult.steps,
            uiLanguage: earlyCopilotUiLang,
          });

      // Phase 3: Persist cloud thread + server-side transactional Undo ledger batch (all mutations in 1 batch)
      let undoBatchId: string | undefined;
      let undoActionCount = 0;
      let persistedCloudThreadId: string | null = null;
      let persistedThreadTitle: string | undefined;

      if (verifiedUserId) {
        if (collectedLedgerMutations.length > 0) {
          undoBatchId = createUndoBatchId();
          undoActionCount = collectedLedgerMutations.length;
        }

        try {
          const activeSkillIdVal =
            activeSkill && typeof (activeSkill as Record<string, unknown>).id === 'string'
              ? String((activeSkill as Record<string, unknown>).id).trim()
              : null;
          const cloudTurn = await persistChatTurnToCloud({
            userId: verifiedUserId,
            profileId: verifiedProfileId,
            requestedThreadId: typeof threadId === 'string' ? threadId : undefined,
            activeSkillId: activeSkillIdVal,
            userText: cleanMessage,
            assistantText: gatedReplyText,
            modelUsed: twoTierResult.synthesisModel,
            steps: twoTierResult.steps,
            receipts: collectedReceipts,
            uiCommands: collectedClientActions,
            pendingConfirmations: collectedPendingConfirmations,
            undoBatchId: undoBatchId || null,
            rollingSummary: summaryResult.rollingSummary,
          });
          persistedCloudThreadId = cloudTurn.threadId;
          persistedThreadTitle = cloudTurn.title;
        } catch (cloudErr) {
          console.warn('[copilot/chat] Cloud thread persistence skipped:', cloudErr);
        }

        if (undoBatchId && collectedLedgerMutations.length > 0) {
          try {
            await recordActionLedgerBatch({
              batchId: undoBatchId,
              userId: verifiedUserId,
              profileId: verifiedProfileId,
              threadId: persistedCloudThreadId,
              entries: collectedLedgerMutations,
            });
          } catch (ledgerErr) {
            console.warn('[copilot/chat] Action ledger recording skipped:', ledgerErr);
            undoBatchId = undefined;
            undoActionCount = 0;
          }
        }
      }

      const suppressActionCardsForTurn =
        copilotProposedPreferences.length > 0 && !structuredScript;

      const finalPayload = {
        reply: gatedReplyText,
        steps: twoTierResult.steps,
        mutations: gatedMutations,
        actions_executed: collectedReceipts,
        pendingConfirmations: collectedPendingConfirmations,
        nextMoveChips: suppressActionCardsForTurn ? [] : nextMoveChips,
        ...(suppressActionCardsForTurn ? { suppressActionCards: true } : {}),
        ...(undoBatchId ? { undoBatchId, undoActionCount } : {}),
        ...(persistedCloudThreadId ? { cloudThreadId: persistedCloudThreadId, threadTitle: persistedThreadTitle } : {}),
        ...(refinedVideoRetryChips.length > 0 ? { retrySearchChips: refinedVideoRetryChips } : {}),
        resolvedContextMode: intentClassification.mode,
        resolvedBoardScope: effectiveBoardScope,
        reasoningIntent: isHookOnlyFastPath ? 'hook_only_fast_path' : turnReasoning,
        ...(structuredScript ? { structuredScript } : {}),
        ...(syncedCreatorMemory ? { updatedCreatorMemory: syncedCreatorMemory } : {}),
        ...(copilotProposedPreferences.length > 0
          ? { proposedPreferences: copilotProposedPreferences }
          : {}),
        ...(copilotCommittedPreferences.length > 0
          ? { committedPreferences: copilotCommittedPreferences }
          : {}),
        ...(copilotUpdatedPreferences
          ? { updatedPreferences: copilotUpdatedPreferences }
          : {}),
        citations: collectedCitations,
        discoveredVideos,
        actions: collectedClientActions,
        rollingSummary: summaryResult.rollingSummary,
        modelUsed: twoTierResult.synthesisModel,
        phaseAModel: twoTierResult.phaseAModel,
        escalatedToHydrogen: twoTierResult.escalatedToHydrogen,
        ...(twoTierResult.usedFastFallback ? { usedFastFallback: true } : {}),
        firstTokenLatencyMs: twoTierResult.firstTokenLatencyMs,
        activeToolCount: activeToolDeclarations.length,
        providerUsed: routerCtx.provider || getActiveServerAiProvider(),
      };

      if (brainCreditReservation && !brainCreditSettledOrRefunded) {
        brainCreditSettledOrRefunded = true;
        brainDeliveredAnswer = true;
        await settleCredits({
          ledgerId: brainCreditReservation.ledgerId,
          telemetry: accumulatorToCreditTelemetry(brainCostAccumulator, {
            modelId: twoTierResult.synthesisModel,
            metadata: {
              phaseAModel: twoTierResult.phaseAModel,
              escalatedToHydrogen: twoTierResult.escalatedToHydrogen,
              maxToolStepsCap: brainTierMaxSteps,
            },
          }),
          store: brainCreditStore,
        }).catch(() => {});
      }

      if (wantsStream) {
        if (!res.writableEnded) {
          writeStreamEvent({ type: 'final', payload: finalPayload });
          res.end();
        }
      } else {
        res.json(finalPayload);
      }

      // Strictly non-blocking post-final async episodic memory extraction (0ms delay on stream!)
      // Skip when unconfirmed preference proposals are pending Save-to-Brain so nothing persists pre-confirmation!
      if (!isDiscoveryMode && verifiedUserId && gatedReplyText && copilotProposedPreferences.length === 0) {
        void extractAndUpsertEpisodicMemories({
          userId: verifiedUserId,
          profileId: verifiedProfileId,
          threadId: persistedCloudThreadId,
          userMessage: cleanMessage,
          assistantReply: gatedReplyText,
        }).catch(() => undefined);
      }
      return;
    } catch (err) {
      if (!brainDeliveredAnswer) {
        const refundReason =
          requestAbortController.signal.aborted
            ? 'stream_aborted_before_answer'
            : err instanceof Error
              ? err.message.slice(0, 200)
              : 'copilot_error_before_answer';
        await refundBrainTurnIfPending(refundReason);
      }
      if (requestAbortController.signal.aborted || (err instanceof Error && err.message === 'COPILOT_RUN_ABORTED')) {
        if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (wantsStream && res.headersSent) {
        if (!res.writableEnded) {
          res.write(
            `${JSON.stringify({ type: 'error', error: message, code, retryAfterSeconds })}\n`
          );
          res.end();
        }
        return;
      }
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-2. Ingest Social / Web / Meta Ad / Landing Page URL onto the Board using urlContext + googleSearch grounding
  app.post('/api/board/ingest-url', async (req, res) => {
    try {
      const { url, userNotes, brandName, ingestMode } = req.body ?? {};
      const cleanUrl = typeof url === 'string' ? url.trim() : '';
      if (!cleanUrl || !/^https?:\/\/.+/i.test(cleanUrl)) {
        return res.status(400).json({ error: 'Enter a valid http:// or https:// URL to analyze.' });
      }

      const modeHint =
        ingestMode === 'meta-ad'
          ? 'Focus on Meta Ad Library deconstruction: identify the scroll-stopping hook, direct-response offer angle, visual proof format, and CTA.'
          : ingestMode === 'landing-page'
            ? 'Focus on Landing Page / VSL funnel deconstruction: extract the above-the-fold headline, core mechanism, offer stack, social proof, and conversion CTA.'
            : 'Focus on video/post hook mechanics, pacing, visual framing, and retention structure.';

      const lowerUrl = cleanUrl.toLowerCase();
      const inferredPlatform = lowerUrl.includes('youtu')
        ? 'youtube'
        : lowerUrl.includes('instagram.com')
          ? 'instagram'
          : lowerUrl.includes('tiktok.com')
            ? 'tiktok'
            : lowerUrl.includes('linkedin.com')
              ? 'linkedin'
              : lowerUrl.includes('x.com') || lowerUrl.includes('twitter.com')
                ? 'x'
                : 'web';

      // Real server-side metadata + visual frame extraction for Instagram & TikTok so public posts NEVER fail with "restricted scraping"
      let extractedMetaBlock = '';
      let extractedThumbnailUrl = '';
      let extractedCreatorHandle = '';
      let extractedCanonicalUrl = cleanUrl;
      let extractedImagePart: { inlineData: { mimeType: string; data: string } } | null = null;

      let extractedVideoUrl = '';

      if (inferredPlatform === 'instagram') {
        const igMeta = await fetchRealInstagramPostMetadata(cleanUrl).catch(() => null);
        if (igMeta) {
          extractedCanonicalUrl = igMeta.canonicalUrl || cleanUrl;
          extractedCreatorHandle = igMeta.creatorHandle || '';
          extractedThumbnailUrl = igMeta.thumbnailProxyUrl || '';
          extractedVideoUrl = igMeta.videoProxyUrl || '';
          extractedMetaBlock = [
            `VERIFIED LIVE INSTAGRAM POST METADATA (EXTRACTED DIRECTLY FROM INSTAGRAM.COM):`,
            `- Canonical URL: ${igMeta.canonicalUrl}`,
            igMeta.creatorName ? `- Creator Name: ${igMeta.creatorName}` : '',
            igMeta.creatorHandle ? `- Creator Handle: ${igMeta.creatorHandle}` : '',
            igMeta.durationLabel ? `- Duration: ${igMeta.durationLabel}` : '',
            igMeta.statsLabel ? `- Engagement: ${igMeta.statsLabel}` : '',
            igMeta.publishedLabel ? `- Published: ${igMeta.publishedLabel}` : '',
            igMeta.caption ? `- Caption & Hashtags: ${igMeta.caption}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          if (igMeta.rawThumbnailUrl) {
            try {
              const imgResp = await fetch(igMeta.rawThumbnailUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
                signal: AbortSignal.timeout(7000),
              });
              if (imgResp.ok) {
                const buf = await imgResp.arrayBuffer();
                if (buf.byteLength > 200 && buf.byteLength <= 3_500_000) {
                  extractedImagePart = {
                    inlineData: {
                      mimeType: imgResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg',
                      data: Buffer.from(buf).toString('base64'),
                    },
                  };
                }
              }
            } catch {
              // continue with caption + stats even if thumbnail download fails
            }
          }
        } else {
          // Handle Instagram Profile URLs (e.g. https://www.instagram.com/revenco.film/)
          const igProfile = await fetchRealInstagramProfileData(cleanUrl).catch(() => null);
          if (igProfile) {
            extractedCanonicalUrl = igProfile.profileUrl;
            extractedCreatorHandle = `@${igProfile.username}`;
            extractedThumbnailUrl =
              igProfile.recentPosts.find((p) => p.thumbnailProxyUrl)?.thumbnailProxyUrl ||
              igProfile.profilePicProxyUrl ||
              '';
            extractedVideoUrl = igProfile.recentPosts.find((p) => p.videoProxyUrl)?.videoProxyUrl || '';
            const recentLines = igProfile.recentPosts
              .slice(0, 6)
              .map(
                (p, idx) =>
                  `  ${idx + 1}. [${p.isVideo ? 'REEL' : 'POST'} ${p.shortcode}] ${
                    p.viewCount ? `${formatCompactSocialCount(p.viewCount)} views, ` : ''
                  }${formatCompactSocialCount(p.likeCount) || '0'} likes, ${p.commentCount || 0} comments${
                    p.publishedLabel ? ` (${p.publishedLabel})` : ''
                  } — "${(p.caption || p.title || '').slice(0, 160)}"`
              )
              .join('\n');
            extractedMetaBlock = [
              `VERIFIED LIVE INSTAGRAM PROFILE DATA (EXTRACTED DIRECTLY FROM INSTAGRAM.COM):`,
              `- Profile URL: ${igProfile.profileUrl}`,
              `- Handle: @${igProfile.username}`,
              `- Display Name: ${igProfile.fullName}`,
              `- Followers: ${igProfile.followersCount.toLocaleString()}`,
              `- Total Posts: ${igProfile.postsCount.toLocaleString()}`,
              recentLines ? `- Latest ${igProfile.recentPosts.length} Posts & Reels:\n${recentLines}` : '',
            ]
              .filter(Boolean)
              .join('\n');

            const rawPreview =
              igProfile.recentPosts.find((p) => p.rawThumbnailUrl)?.rawThumbnailUrl || igProfile.rawProfilePicUrl;
            if (rawPreview) {
              try {
                const imgResp = await fetch(rawPreview, {
                  headers: { 'User-Agent': 'Mozilla/5.0' },
                  signal: AbortSignal.timeout(7000),
                });
                if (imgResp.ok) {
                  const buf = await imgResp.arrayBuffer();
                  if (buf.byteLength > 200 && buf.byteLength <= 3_500_000) {
                    extractedImagePart = {
                      inlineData: {
                        mimeType: imgResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg',
                        data: Buffer.from(buf).toString('base64'),
                      },
                    };
                  }
                }
              } catch {
                // continue with profile metadata
              }
            }
          }
        }
      } else if (inferredPlatform === 'tiktok') {
        const ttMeta = await fetchRealTikTokVideoMetadata(cleanUrl).catch(() => null);
        if (ttMeta) {
          extractedCanonicalUrl = ttMeta.canonicalUrl || cleanUrl;
          extractedCreatorHandle = ttMeta.creatorHandle || '';
          extractedThumbnailUrl = ttMeta.thumbnailProxyUrl || '';
          extractedMetaBlock = [
            `VERIFIED LIVE TIKTOK VIDEO METADATA (EXTRACTED DIRECTLY FROM TIKTOK.COM):`,
            `- Canonical URL: ${ttMeta.canonicalUrl}`,
            ttMeta.creatorHandle ? `- Creator Handle: ${ttMeta.creatorHandle}` : '',
            ttMeta.durationLabel ? `- Duration: ${ttMeta.durationLabel}` : '',
            ttMeta.statsLabel ? `- Engagement: ${ttMeta.statsLabel}` : '',
            ttMeta.caption ? `- Caption & Hashtags: ${ttMeta.caption}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          if (ttMeta.rawThumbnailUrl) {
            try {
              const imgResp = await fetch(ttMeta.rawThumbnailUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
                signal: AbortSignal.timeout(7000),
              });
              if (imgResp.ok) {
                const buf = await imgResp.arrayBuffer();
                if (buf.byteLength > 200 && buf.byteLength <= 3_500_000) {
                  extractedImagePart = {
                    inlineData: {
                      mimeType: imgResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg',
                      data: Buffer.from(buf).toString('base64'),
                    },
                  };
                }
              }
            } catch {
              // continue with caption + stats
            }
          }
        }
      }

      const ai = getGenAIClient();
      const ingestUrlUiLang = getRequestUiLanguage(req);
      const ingestUrlLangDirective = buildAiLanguageDirective({
        uiLanguage: ingestUrlUiLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${ingestUrlLangDirective}

Analyze this URL for ${typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax'}'s Visual AI Board:
URL: ${extractedCanonicalUrl}
PLATFORM: ${inferredPlatform}
ANALYSIS LENS: ${modeHint}
${extractedMetaBlock ? `\n${extractedMetaBlock}\n` : ''}
${typeof userNotes === 'string' && userNotes.trim() ? `Creator notes / transcript context: ${userNotes.trim().slice(0, 1800)}` : ''}

${
  extractedMetaBlock
    ? `You HAVE the verified live post metadata above${extractedImagePart ? ' AND the actual cover/video frame attached as an image' : ''}! Analyze the real framing, lighting, mood, creator positioning, caption, hashtags, engagement signal, and hook mechanics directly from this real data. Set "restrictedAccess": false.`
    : `Inspect the page/video via URL context or web search. If the social platform truly blocks public access (e.g. a private account), clearly state what is visible—never fabricate quotes.`
}

Respond ONLY with a valid JSON object inside a \`\`\`json code fence using this exact shape:
{
  "title": "Concise descriptive card title (max 80 chars)",
  "platform": "youtube | instagram | tiktok | linkedin | x | web",
  "summary": "2-4 sentence breakdown of the real visual framing, topic, caption/hook, and structure",
  "highlights": ["Concrete visual or hook takeaway 1", "Concrete takeaway 2", "Concrete takeaway 3"],
  "whyItWorks": "1-2 sentences on the real visual, psychological, or retention mechanic",
  "restrictedAccess": false
}`;

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'director-tool',
        contents: extractedImagePart
          ? { parts: [extractedImagePart, { text: prompt }] }
          : prompt,
        config: {
          tools: extractedMetaBlock ? [{ googleSearch: {} }] : [{ urlContext: {} }, { googleSearch: {} }],
        },
      } as any);

      const rawText = (response.text ?? '').trim();
      const parsed = extractJsonBlockFromText(rawText);

      return res.json({
        title:
          (typeof parsed?.title === 'string' && parsed.title.trim()) ||
          (extractedCreatorHandle
            ? `${extractedCreatorHandle} (${inferredPlatform.toUpperCase()})`
            : `Reference (${inferredPlatform.toUpperCase()})`),
        platform: inferredPlatform,
        canonicalUrl: extractedCanonicalUrl,
        ...(extractedCreatorHandle ? { creatorHandle: extractedCreatorHandle } : {}),
        ...(extractedThumbnailUrl ? { thumbnailUrl: extractedThumbnailUrl } : {}),
        ...(extractedVideoUrl ? { videoUrl: extractedVideoUrl } : {}),
        summary:
          (typeof parsed?.summary === 'string' && parsed.summary.trim()) ||
          rawText.slice(0, 1200) ||
          'Link saved to board. Paste transcript or key timestamps directly into this card to deepen AI synthesis.',
        highlights: Array.isArray(parsed?.highlights)
          ? parsed.highlights.map((h) => String(h)).filter(Boolean).slice(0, 5)
          : [],
        whyItWorks: typeof parsed?.whyItWorks === 'string' ? parsed.whyItWorks : '',
        restrictedAccess: extractedMetaBlock ? false : Boolean(parsed?.restrictedAccess),
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-3. Dedicated Source/Video-to-Mindmap Deconstructor
  app.post('/api/board/mindmap', async (req, res) => {
    try {
      const { title, sourceContent, brandName, ecoMode } = req.body ?? {};
      const cleanSource = typeof sourceContent === 'string' ? sourceContent.trim() : '';
      if (cleanSource.length < 15) {
        return res.status(400).json({ error: 'Provide source text, summary, or transcript to generate a mindmap.' });
      }

      const mindmapUiLang = getRequestUiLanguage(req);
      const mindmapLangDirective = buildAiLanguageDirective({
        uiLanguage: mindmapUiLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${mindmapLangDirective}

Break down this creator source into a clean, high-retention visual mindmap for ${typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax'}.

SOURCE TITLE: ${typeof title === 'string' ? title.slice(0, 140) : 'Creator Reference'}
SOURCE CONTENT:
${cleanSource.slice(0, 8000)}

Return JSON with:
- centerTopic: Crisp 3-6 word center topic
- branches: Exactly 5 strategic branches:
  1. category: "Hook", title + 3 concrete bullets
  2. category: "Structure", title + 3 concrete bullets
  3. category: "Visuals", title + 3 concrete bullets
  4. category: "Psychology", title + 3 concrete bullets
  5. category: "Remix", title + 3 original brand-ready adaptation angles`;

      const mindmap = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            centerTopic: { type: Type.STRING },
            branches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  bullets: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['category', 'title', 'bullets'],
              },
            },
          },
          required: ['centerTopic', 'branches'],
        },
      });

      return res.json({ mindmap, model: getTrackedModelUsed(mindmap, TIER_2_CREATIVE_MODEL) });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-4. Copilot Viral Outlier Finder, Creator Radar & Meta Ad Angles (live Google Search grounding)
  app.post('/api/board/outliers', async (req, res) => {
    try {
      const { mode, niche, platform, brandName, brandVoiceSummary } = req.body ?? {};
      const safeMode =
        mode === 'creators' ? 'creators' : mode === 'meta-ads' ? 'meta-ads' : 'posts';
      const creator = getActiveCreatorLabel();
      const safeNiche =
        typeof niche === 'string' && niche.trim()
          ? niche.trim().slice(0, 220)
          : creator.niche;
      const safePlatform =
        typeof platform === 'string' && platform.trim() ? platform.trim().slice(0, 40) : 'Instagram & YouTube';
      const safeBrand =
        typeof brandName === 'string' && brandName.trim()
          ? brandName.trim().slice(0, 80)
          : creator.handle !== 'the creator'
            ? creator.handle
            : 'YouTuMax';

      const ai = getGenAIClient();
      const outliersUiLang = getRequestUiLanguage(req);
      const outliersLangDirective = buildAiLanguageDirective({
        uiLanguage: outliersUiLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${outliersLangDirective}

${
        safeMode === 'meta-ads'
          ? `Use Google Search to research 5 high-converting Meta Ad Library / Instagram & Facebook ad creative formats and direct-response angles performing right now in the "${safeNiche}" market for ${safeBrand}.
${typeof brandVoiceSummary === 'string' && brandVoiceSummary.trim() ? `Brand Voice context: ${brandVoiceSummary.trim().slice(0, 350)}` : ''}

Respond ONLY with a JSON object inside a \`\`\`json code fence:
{
  "outliers": [
    {
      "id": "ad-1",
      "title": "Ad Creative Format / Winning Angle",
      "creator": "Brand / Advertiser Pattern",
      "platform": "instagram",
      "hook": "Exact thumb-stopping headline or 0-3s visual ad hook",
      "whyItBrokeOut": "Conversion psychology (proof, us-vs-them, offer clarity, objection crusher)",
      "estimatedMultiplier": "High-Spend Ad Pattern",
      "adaptationForBrand": "Exact static or Reel ad adaptation for ${safeBrand}",
      "sourceUrl": "Real verified URL from search results if available, or empty string"
    }
  ]
}`
          : safeMode === 'creators'
            ? `Use Google Search to identify 5 standout, real creators to study right now on ${safePlatform} in the "${safeNiche}" space for ${safeBrand}.
For each creator, explain their signature hook format, why their breakout videos outperform, and how ${safeBrand} can adapt the underlying mechanic originally.

Respond ONLY with a JSON object inside a \`\`\`json code fence:
{
  "outliers": [
    {
      "id": "out-1",
      "title": "Creator Name — Signature Format",
      "creator": "@handle or channel name",
      "platform": "youtube | instagram | tiktok | linkedin | web",
      "hook": "Their signature opening hook mechanic or example style",
      "whyItBrokeOut": "Why audiences binge and share their content",
      "estimatedMultiplier": "e.g. Top Niche Benchmark",
      "adaptationForBrand": "Concrete original angle for ${safeBrand}",
      "sourceUrl": "Real verified URL from search if available, or empty string"
    }
  ]
}`
            : `Use Google Search to find 5 breakout viral post formats, trending video concepts, or high-performing outlier angles right now on ${safePlatform} in the "${safeNiche}" niche for ${safeBrand}.
${typeof brandVoiceSummary === 'string' && brandVoiceSummary.trim() ? `Brand Voice context: ${brandVoiceSummary.trim().slice(0, 350)}` : ''}

Respond ONLY with a JSON object inside a \`\`\`json code fence:
{
  "outliers": [
    {
      "id": "out-1",
      "title": "Breakout Concept / Post Title",
      "creator": "Channel / Creator / Trend Source",
      "platform": "youtube | instagram | tiktok | linkedin | web",
      "hook": "Exact 0-3s hook pattern driving high hold rate",
      "whyItBrokeOut": "Concrete retention or share psychological trigger",
      "estimatedMultiplier": "e.g. 4x-8x Avg Format",
      "adaptationForBrand": "Exact original ${safeBrand} spin ready to film",
      "sourceUrl": "Real URL from search results if available, or empty string"
    }
  ]
}`}`;

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'director-tool',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      } as any);

      const rawText = (response.text ?? '').trim();
      const parsed = extractJsonBlockFromText(rawText);
      const groundingChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const citations = groundingChunks
        .map((chunk: { web?: { uri?: string; title?: string } }) => ({
          uri: chunk.web?.uri || '',
          title: chunk.web?.title || '',
        }))
        .filter((c: { uri: string }) => Boolean(c.uri))
        .slice(0, 8);

      const rawOutliers = Array.isArray(parsed?.outliers) ? parsed.outliers : [];
      const outliers = rawOutliers.slice(0, 6).map((item: unknown, idx: number) => {
        const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: `outlier-${Date.now()}-${idx + 1}`,
          title: String(rec.title || `Breakout Concept ${idx + 1}`).slice(0, 140),
          creator: String(rec.creator || 'Creator Signal').slice(0, 80),
          platform: String(rec.platform || 'youtube').toLowerCase(),
          hook: String(rec.hook || '').slice(0, 260),
          whyItBrokeOut: String(rec.whyItBrokeOut || '').slice(0, 320),
          estimatedMultiplier: String(rec.estimatedMultiplier || 'Outlier Signal').slice(0, 48),
          adaptationForBrand: String(rec.adaptationForBrand || '').slice(0, 320),
          sourceUrl:
            typeof rec.sourceUrl === 'string' && rec.sourceUrl.startsWith('http')
              ? rec.sourceUrl.slice(0, 400)
              : citations[idx]?.uri || '',
        };
      });

      return res.json({
        outliers,
        citations,
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-5. Brand Voice DNA Builder (social links + website + pasted scripts / PDF text)
  app.post('/api/board/voice-dna', async (req, res) => {
    try {
      const { brandName, niche, socialLinks, sampleText, ecoMode } = req.body ?? {};
      const cleanName =
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax';
      const cleanSample = typeof sampleText === 'string' ? sampleText.trim().slice(0, 12000) : '';
      const linksObj = socialLinks && typeof socialLinks === 'object' ? (socialLinks as Record<string, unknown>) : {};
      const validLinks = Object.entries(linksObj)
        .filter(([, v]) => typeof v === 'string' && /^https?:\/\/.+/i.test(v.trim()))
        .map(([k, v]) => `${k}: ${String(v).trim()}`);

      if (!cleanSample && validLinks.length === 0) {
        return res.status(400).json({
          error: 'Add at least one social/website link or paste a sample script/bio to analyze Brand Voice DNA.',
        });
      }

      const ai = getGenAIClient();
      let linkResearchNotes = '';
      if (validLinks.length > 0) {
        try {
          const researchResp = await ai.models.generateContent({
            model: TIER_1_HEAVY_MODEL,
            __aiTask: 'style-analyze',
            contents: `Inspect these brand links for "${cleanName}" and summarize their public tone, positioning, audience, offer, and recurring phrasing in 8 crisp bullets:\n${validLinks.join('\n')}`,
            config: {
              tools: [{ urlContext: {} }, { googleSearch: {} }],
            },
          } as any);
          linkResearchNotes = (researchResp.text ?? '').trim().slice(0, 3500);
        } catch {
          linkResearchNotes = `Links provided: ${validLinks.join(', ')}`;
        }
      }

      const boardDnaUiLang = getRequestUiLanguage(req);
      const boardDnaLangDirective = buildAiLanguageDirective({
        uiLanguage: boardDnaUiLang,
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string'
            ? req.body.contentOutputLanguage
            : null,
        scope: 'chat_and_coaching',
      });

      const dnaPrompt = `${boardDnaLangDirective}

Synthesize a crisp, creator-usable Brand Voice DNA profile for "${cleanName}".

NICHE: ${typeof niche === 'string' && niche.trim() ? niche.trim().slice(0, 220) : 'Personal Brand & High-Retention Content'}
SOCIAL & WEBSITE SIGNALS:
${linkResearchNotes || 'None supplied'}

SAMPLE SCRIPTS / BIO / DOC EXCERPTS:
${cleanSample || 'None supplied'}

Return structured JSON with:
- voiceSummary: 2-3 punchy sentences describing this brand's unmistakable voice and point of view
- toneAttributes: 4-6 single-word or two-word tone traits
- speakingStyle: Sentence length, rhythm, delivery energy, and pacing guidance
- topPhrases: 4-5 signature phrasing patterns or hooks natural to this brand
- targetAudience: Specific description of the ideal viewer/buyer
- coreOffer: Clear summary of what this brand offers or stands for
- avoidRules: 3-4 strict rules of phrasing/cliches this brand must never use`;

      const voiceDna = await generateStructuredJson({
        prompt: dnaPrompt,
        task: 'style-analyze',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            voiceSummary: { type: Type.STRING },
            toneAttributes: { type: Type.ARRAY, items: { type: Type.STRING } },
            speakingStyle: { type: Type.STRING },
            topPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
            targetAudience: { type: Type.STRING },
            coreOffer: { type: Type.STRING },
            avoidRules: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'voiceSummary',
            'toneAttributes',
            'speakingStyle',
            'topPhrases',
            'targetAudience',
            'coreOffer',
            'avoidRules',
          ],
        },
      });

      return res.json({ voiceDna, model: getTrackedModelUsed(voiceDna, TIER_1_HEAVY_MODEL) });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-6. Voice Note Card Transcription (Vertex AI gemini-3.8-flash / routed transcribe)
  app.post('/api/board/transcribe-voice', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body ?? {};
      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.trim().length < 20) {
        return res.status(400).json({ error: 'Voice note audio payload is empty or too short.' });
      }
      const safeMime = normalizeAudioMimeType(typeof mimeType === 'string' ? mimeType : '');
      const contents = {
        parts: [
          {
            inlineData: {
              mimeType: safeMime,
              data: audioBase64.trim(),
            },
          },
          {
            text: 'Transcribe this creator voice brainstorming note accurately into clean, natural plain text. Return ONLY the transcript without timestamps or filler.',
          },
        ],
      };

      const routed = await executeRoutedGenerateContent({
        task: 'transcribe',
        params: { contents },
      });
      const transcript = (routed.response?.text ?? '').trim();
      return res.json({ transcript, model: routed.modelUsed });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-7. Multi-Format Repurpose Pack (1 Source -> 2 Reels + 1 Carousel + 1 Newsletter + 10 Hooks)
  app.post('/api/board/repurpose', async (req, res) => {
    try {
      const {
        sourceTitle,
        sourceContent,
        brandVoiceBlock,
        ecoMode,
        applyVoiceDna = true,
        selectedTargets,
      } = req.body ?? {};
      const cleanContent = typeof sourceContent === 'string' ? sourceContent.trim() : '';
      if (cleanContent.length < 20) {
        return res.status(400).json({ error: 'Provide at least 20 characters of source content to repurpose.' });
      }

      const targetList =
        Array.isArray(selectedTargets) && selectedTargets.length > 0
          ? selectedTargets.filter((t): t is string => typeof t === 'string').join(', ')
          : 'reels, carousel, hooks, newsletter';

      const voiceDirective =
        applyVoiceDna === false
          ? 'VOICE MODE: Neutral, clear, engaging creator copy. Do not inject brand-specific catchphrases.'
          : typeof brandVoiceBlock === 'string' && brandVoiceBlock.trim()
            ? brandVoiceBlock.trim().slice(0, 4200)
            : 'Brand: Creator (Clear, authentic, audience-focused voice).';

      const { userId: repurposeUserId, profileId: repurposeProfileId } =
        resolveBrainRequestIdentity(req);
      const isRepurposeVoiceEnabled = applyVoiceDna !== false;
      const parsedBrandVoiceOverrides = isRepurposeVoiceEnabled
        ? parseBrandVoiceBlockForBrain(brandVoiceBlock)
        : {};
      const repurposeBrainContext = await buildBrainContext({
        userId: isRepurposeVoiceEnabled ? repurposeUserId : '',
        profileId: isRepurposeVoiceEnabled ? repurposeProfileId : 'neutral',
        taskType: 'repurpose',
        creatorDna: isRepurposeVoiceEnabled
          ? buildBrainDnaInputFromRequest(req, parsedBrandVoiceOverrides)
          : {
              contentOutputLanguage:
                typeof (req.body as Record<string, unknown>)?.contentOutputLanguage === 'string'
                  ? (req.body as Record<string, unknown>).contentOutputLanguage
                  : 'English',
              tabooWords: [],
            },
        goalHint: targetList,
      });
      const repurposeUiLang = getRequestUiLanguage(req);
      const repurposeLangDirective = buildAiLanguageDirective({
        uiLanguage: repurposeUiLang,
        contentLanguage: repurposeBrainContext.dna.contentOutputLanguage,
        scope: 'script_and_content',
      });
      const repurposeBrainBlock = compileBrainPromptBlock(repurposeBrainContext);

      const prompt = `${repurposeLangDirective}

${repurposeBrainBlock}

Multiply this single creator idea/script into a cohesive multi-platform content pack.
PRIORITY OUTPUT TARGETS: ${targetList}

${voiceDirective}

STRICT FACTUAL GROUNDING RULES:
- Stick strictly to the facts, steps, materials, ingredients, timings, and outcomes present in SOURCE CONTENT below.
- NEVER invent extra steps, wait/cure times, statistics, gear specs, or claims not explicitly stated in SOURCE CONTENT.
- Match the creator's actual niche, tone, and any taboo-word constraints provided above. Do not force filmmaking jargon or contrarian hype unless the source explicitly calls for it.

SOURCE TITLE: ${typeof sourceTitle === 'string' ? sourceTitle.slice(0, 160) : 'Creator Idea'}
SOURCE CONTENT:
${cleanContent.slice(0, 7000)}

Return JSON with:
1. sourceTitle: Crisp pack title
2. reelsScripts: Exactly 2 distinct 35-second Reels/TikTok scripts (title, hook, body, cta, visualDirection)
3. carouselOutline: 1 Instagram Carousel (title, slides: 6 slides each with slideNumber, headline <= 7 words, body <= 28 words)
4. newsletterEmail: 1 punchy creator email / thread (subject, previewText, body)
5. hookVariations: Exactly 10 fresh scroll-stopping opening hooks (<= 14 words each)`;

      const pack = await generateStructuredJson({
        prompt,
        task: 'script-generate',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sourceTitle: { type: Type.STRING },
            reelsScripts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  hook: { type: Type.STRING },
                  body: { type: Type.STRING },
                  cta: { type: Type.STRING },
                  visualDirection: { type: Type.STRING },
                },
                required: ['title', 'hook', 'body', 'cta', 'visualDirection'],
              },
            },
            carouselOutline: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                slides: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      slideNumber: { type: Type.INTEGER },
                      headline: { type: Type.STRING },
                      body: { type: Type.STRING },
                    },
                    required: ['slideNumber', 'headline', 'body'],
                  },
                },
              },
              required: ['title', 'slides'],
            },
            newsletterEmail: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                previewText: { type: Type.STRING },
                body: { type: Type.STRING },
              },
              required: ['subject', 'previewText', 'body'],
            },
            hookVariations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['sourceTitle', 'reelsScripts', 'carouselOutline', 'newsletterEmail', 'hookVariations'],
        },
      });

      const trackedModel = getTrackedModelUsed(pack, TIER_2_CREATIVE_MODEL);
      const policyPack = applyBrainPolicyToJson(pack, repurposeBrainContext, {
        skipKeys: ['slideNumber', 'model'],
        stripMarkdownHeadings: true,
      });

      return res.json({ pack: policyPack.data, model: trackedModel });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-7b. Tenant-scoped Workspace Agent API Key Store (cloud persisted with per-UID isolation; SHA-256 hashes only)
  const WORKSPACE_API_KEYS_COLLECTION = 'workspace_api_keys';
  interface WorkspaceAgentKeyRecord {
    id: string;
    name: string;
    prefix: string;
    tokenHash: string;
    createdAt: string;
    lastUsedAt?: string;
  }
  const fallbackWorkspaceKeysByUid = new Map<string, Map<string, WorkspaceAgentKeyRecord>>();

  async function listWorkspaceAgentKeysForUser(uid: string): Promise<WorkspaceAgentKeyRecord[]> {
    if (isStudioSyncBackendConfigured()) {
      try {
        const rows = await listStudioRecordsByCollections(
          uid,
          [WORKSPACE_API_KEYS_COLLECTION],
          100
        );
        return rows
          .map((row) => row.payload as unknown as WorkspaceAgentKeyRecord)
          .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.prefix === 'string')
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      } catch (err) {
        console.error('Failed reading workspace API keys from cloud sync:', err);
      }
    }
    const userMap = fallbackWorkspaceKeysByUid.get(uid);
    return userMap ? Array.from(userMap.values()) : [];
  }

  async function saveWorkspaceAgentKeyForUser(
    uid: string,
    email: string,
    entry: WorkspaceAgentKeyRecord
  ): Promise<void> {
    if (isStudioSyncBackendConfigured()) {
      await getOrCreateUser(uid, email || `${uid}@users.local`);
      await upsertStudioRecord(uid, WORKSPACE_API_KEYS_COLLECTION, entry.id, {
        ...(entry as unknown as Record<string, unknown>),
        updatedAt: entry.createdAt,
      });
      return;
    }
    let userMap = fallbackWorkspaceKeysByUid.get(uid);
    if (!userMap) {
      userMap = new Map<string, WorkspaceAgentKeyRecord>();
      fallbackWorkspaceKeysByUid.set(uid, userMap);
    }
    userMap.set(entry.id, entry);
  }

  async function deleteWorkspaceAgentKeyForUser(uid: string, keyId: string): Promise<boolean> {
    if (isStudioSyncBackendConfigured()) {
      return await deleteStudioRecord(uid, WORKSPACE_API_KEYS_COLLECTION, keyId);
    }
    const userMap = fallbackWorkspaceKeysByUid.get(uid);
    return userMap ? userMap.delete(keyId) : false;
  }

  // 22b-7c. /api/agent/scrape-url is mounted via src/routes/mediaProxyRoutes.ts

  // 22b-7d. Meta Ads Library Search & Creative Remix (supports Keyword / Brand OR Facebook Page URL with live grounding)
  app.post('/api/agent/meta-ads', async (req, res) => {
    try {
      const { query, brandName, searchMode } = req.body ?? {};
      const q = typeof query === 'string' ? query.trim().slice(0, 220) : '';
      const qLower = q.toLowerCase();
      const mode = searchMode === 'facebook-page' ? 'facebook-page' : 'keyword';
      const matchedStarter = STARTER_META_ADS.filter(
        (ad) =>
          !qLower ||
          ad.brandName.toLowerCase().includes(qLower) ||
          ad.headline.toLowerCase().includes(qLower) ||
          ad.primaryText.toLowerCase().includes(qLower) ||
          ad.hookAngle.toLowerCase().includes(qLower)
      );

      if (!q) {
        return res.json({ ads: STARTER_META_ADS, model: 'curated-library' });
      }

      try {
        const metaAdsUiLang = getRequestUiLanguage(req);
        const metaAdsLangDirective = buildAiLanguageDirective({
          uiLanguage: metaAdsUiLang,
          contentLanguage:
            typeof req.body?.contentOutputLanguage === 'string'
              ? req.body.contentOutputLanguage
              : null,
          scope: 'chat_and_coaching',
        });
        const ai = getGenAIClient();
        const searchResp = await ai.models.generateContent({
          model: TIER_2_CREATIVE_MODEL,
          __aiTask: 'director-tool',
          contents: `${metaAdsLangDirective}

Search live web / Meta Ad Library references for ${mode === 'facebook-page' ? `Facebook Page URL or handle "${q}"` : `keyword/brand "${q}"`} tailored to ${typeof brandName === 'string' ? brandName.slice(0, 60) : 'YouTuMax'}.
Return ONLY a valid JSON object matching:
{"ads":[{"brandName":"...","pageHandle":"@...","platform":"instagram"|"facebook","headline":"...","primaryText":"...","ctaLabel":"...","format":"Video Ad"|"Static Image"|"Carousel Ad","activeDays":28,"hookAngle":"...","whyItConverts":"...","landingUrl":"https://..."}]}`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        } as any);
        const rawText = (searchResp.text ?? '').trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        let parsedAds: Array<Record<string, unknown>> = [];
        if (jsonMatch) {
          try {
            const parsed = JSON.parse(jsonMatch[0]) as { ads?: Array<Record<string, unknown>> };
            if (Array.isArray(parsed.ads)) parsedAds = parsed.ads;
          } catch {
            parsedAds = [];
          }
        }
        const citations = extractWebCitationsFromGrounding(
          searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks
        );
        const aiAds = parsedAds.slice(0, 4).map((item, idx) => ({
          id: `meta-ai-${Date.now()}-${idx}`,
          brandName: String(item.brandName || q),
          pageHandle: String(item.pageHandle || '@brand'),
          platform: String(item.platform).toLowerCase() === 'facebook' ? 'facebook' : 'instagram',
          headline: String(item.headline || `${q} Conversion Angle`),
          primaryText: String(item.primaryText || ''),
          ctaLabel: String(item.ctaLabel || 'Learn More'),
          format:
            item.format === 'Static Image' || item.format === 'Carousel Ad' ? item.format : 'Video Ad',
          activeDays: Number(item.activeDays) || 28,
          hookAngle: String(item.hookAngle || ''),
          whyItConverts: String(item.whyItConverts || ''),
          landingUrl:
            typeof item.landingUrl === 'string' && /^https?:\/\//i.test(item.landingUrl)
              ? item.landingUrl
              : citations[idx]?.uri,
        }));
        return res.json({
          ads: [...aiAds, ...matchedStarter].slice(0, 8),
          citations,
          model: getTrackedModelUsed(searchResp, TIER_2_CREATIVE_MODEL),
        });
      } catch {
        return res.json({ ads: matchedStarter.length ? matchedStarter : STARTER_META_ADS, model: 'curated-library' });
      }
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message, ads: STARTER_META_ADS });
    }
  });

  // 22b-7e. Multi-Platform Creator & Outlier Discovery (STRICTLY YouTube, Instagram, TikTok, and LinkedIn ONLY)
  app.post('/api/agent/discover-creators', async (req, res) => {
    try {
      const { query, platform, sortBy, minViews } = req.body ?? {};
      const q = typeof query === 'string' ? query.trim().slice(0, 140) : '';
      const rawPlat = typeof platform === 'string' ? platform.toLowerCase().trim() : 'all';
      const plat: CreatorPlatformFilter =
        rawPlat === 'youtube' || rawPlat === 'instagram' || rawPlat === 'tiktok' || rawPlat === 'linkedin'
          ? rawPlat
          : 'all';

      const minViewsLower = typeof minViews === 'string' ? minViews.toLowerCase().trim() : '';
      const minViewsThreshold =
        minViewsLower === '1m' || minViewsLower === '1m+'
          ? 1_000_000
          : minViewsLower === '500k' || minViewsLower === '500k+'
            ? 500_000
            : minViewsLower === '100k' || minViewsLower === '100k+'
              ? 100_000
              : 0;

      // Helper: resolves Google Grounding redirect URLs to their real canonical destination
      // so we can strictly verify whether the true destination is YouTube/Instagram/TikTok/LinkedIn.
      const resolveCanonicalSocialUrl = async (rawUrl: string | undefined): Promise<string> => {
        if (!rawUrl || typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl.trim())) {
          return '';
        }
        const trimmed = rawUrl.trim();
        if (classifyAllowedPlatformFromUrl(trimmed)) {
          return trimmed;
        }
        if (/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect/i.test(trimmed)) {
          try {
            const resp = await fetch(trimmed, {
              method: 'GET',
              redirect: 'manual',
              headers: { 'User-Agent': 'Mozilla/5.0' },
              signal: AbortSignal.timeout(2500),
            });
            const loc = resp.headers.get('location') || '';
            if (loc && classifyAllowedPlatformFromUrl(loc)) {
              return loc;
            }
          } catch {
            // ignore timeout/network errors on redirect probe
          }
        }
        return '';
      };

      const curatedMatches = filterAndRankDiscoveredCreators({
        rawItems: DISCOVERY_CREATORS,
        query: q,
        requestedPlatform: plat,
        minViewsThreshold,
        sortBy: typeof sortBy === 'string' ? sortBy : undefined,
      });

      if (q.length < 2) {
        return res.json({ creators: curatedMatches.slice(0, 12), model: 'curated-library' });
      }

      const intent = detectCreatorSearchIntent(q);
      const siteQuery = buildPlatformSiteSearchQuery(q, plat);

      // IMPORTANT: searchLivePlayableVideos ONLY searches YouTube — NEVER run it when user selected Instagram/TikTok/LinkedIn!
      const shouldSearchYouTubeLive = plat === 'all' || plat === 'youtube';
      const shouldFetchDirectInstagram =
        (plat === 'all' || plat === 'instagram') &&
        intent.isHandleOrCreatorLookup &&
        Boolean(intent.normalizedHandle) &&
        !q.replace(/^@+/, '').includes(' ');

      const [liveYouTubeVids, directIgProfile, groundedItems] = await Promise.all([
        shouldSearchYouTubeLive
          ? searchLivePlayableVideos({
              query: intent.isHandleOrCreatorLookup ? q.replace(/^@+/, '') : q,
              platformHint: 'All Videos',
              limit: 6,
            }).catch(() => [])
          : Promise.resolve([]),
        shouldFetchDirectInstagram
          ? fetchRealInstagramProfileData(intent.normalizedHandle, false).catch(() => null)
          : Promise.resolve(null),
        (async (): Promise<Array<Partial<DiscoveredCreatorRecord> & { sourceUrl?: string }>> => {
          try {
            const ai = getGenAIClient();
            const allowedPlatformList =
              plat === 'all'
                ? 'YouTube (youtube.com), Instagram (instagram.com), TikTok (tiktok.com), or LinkedIn (linkedin.com)'
                : plat === 'instagram'
                  ? 'Instagram (instagram.com)'
                  : plat === 'youtube'
                    ? 'YouTube (youtube.com)'
                    : plat === 'tiktok'
                      ? 'TikTok (tiktok.com)'
                      : 'LinkedIn (linkedin.com)';

            const naturalSearchQuery =
              plat === 'all' ? `${q}` : `${q} ${plat}`;

            const searchInstruction = intent.isHandleOrCreatorLookup
              ? `Find the official ${allowedPlatformList} profile and notable posts/reels/videos of the creator "${q}".
Search Google for: ${naturalSearchQuery}
- Only include accounts or posts directly created by "${q}" on ${allowedPlatformList} (ignore unrelated creators or brands).`
              : `Find up to 5 real creators or notable posts on ${allowedPlatformList} matching "${q}".
Search Google for: ${siteQuery}`;

            const discoverUiLang = getRequestUiLanguage(req);
            const discoverLangDirective = buildAiLanguageDirective({
              uiLanguage: discoverUiLang,
              scope: 'chat_and_coaching',
            });
            const gResp = await ai.models.generateContent({
              model: TIER_2_CREATIVE_MODEL,
              __aiTask: 'director-tool',
              contents: `${discoverLangDirective}

${searchInstruction}
Rules:
- Every sourceUrl MUST be a direct URL on youtube.com, youtu.be, instagram.com, tiktok.com, or linkedin.com matching the platform field (${plat !== 'all' ? `platform MUST be "${plat}"` : 'platform must match the URL domain'}).
- Never include blogs, news sites, Facebook, Reddit, Pinterest, or X/Twitter.
- Set followersLabel, medianViewsLabel, topPostViews, and outlierMultiplier to "Unverified" unless exact numbers appear in search results.

Return ONLY valid JSON:
{"creators":[{"handle":"@...","displayName":"...","platform":"instagram"|"youtube"|"tiktok"|"linkedin","niche":"...","followersLabel":"Unverified","medianViewsLabel":"Unverified","topPostTitle":"...","topPostViews":"Unverified","outlierMultiplier":"Unverified","hookFormula":"...","sourceUrl":"https://..."}]}`,
              config: {
                tools: [{ googleSearch: {} }],
              },
            } as any);

            const rawText = (gResp.text ?? '').trim();
            const jsonMatch = rawText.match(/\{[\s\S]*\}/);
            const parsed = jsonMatch
              ? (JSON.parse(jsonMatch[0]) as { creators?: Array<Record<string, unknown>> })
              : { creators: [] };

            const rawChunks = extractWebCitationsFromGrounding(
              gResp.candidates?.[0]?.groundingMetadata?.groundingChunks
            );

            // Resolve all grounding chunk URIs in parallel so we know which are genuinely on the 4 allowed platforms
            const resolvedChunks = await Promise.all(
              rawChunks.slice(0, 10).map(async (ch) => ({
                title: ch.title || '',
                uri: await resolveCanonicalSocialUrl(ch.uri),
              }))
            );
            const validSocialChunks = resolvedChunks.filter(
              (c) => Boolean(c.uri) && (plat === 'all' || classifyAllowedPlatformFromUrl(c.uri) === plat)
            );

            const parsedCreators = Array.isArray(parsed.creators) ? parsed.creators.slice(0, 6) : [];
            const resolvedItems = await Promise.all(
              parsedCreators.map(async (item, idx) => {
                const directResolved = await resolveCanonicalSocialUrl(
                  typeof item.sourceUrl === 'string' ? item.sourceUrl : ''
                );

                // If model omitted or gave a non-canonical URL, match against verified grounding chunks for the same handle/platform
                let finalUrl = directResolved;
                if (!finalUrl && validSocialChunks.length > 0) {
                  const itemHandleClean = String(item.handle || '').toLowerCase().replace(/^@+/, '').trim();
                  const matchingChunk =
                    validSocialChunks.find(
                      (c) => itemHandleClean && c.uri.toLowerCase().includes(itemHandleClean)
                    ) || validSocialChunks[idx];
                  finalUrl = matchingChunk?.uri || '';
                }

                // Fallback canonical profile URL ONLY if Google Search grounded that exact handle on that exact platform
                const verifiedPlat = classifyAllowedPlatformFromUrl(finalUrl);
                if (!finalUrl || !verifiedPlat) {
                  return null;
                }

                return {
                  id: `disc-gs-${Date.now()}-${idx}`,
                  handle: String(item.handle || '@creator'),
                  displayName: String(item.displayName || item.handle || 'Creator'),
                  platform: verifiedPlat,
                  niche: String(item.niche || q),
                  followersLabel: String(item.followersLabel || 'Unverified'),
                  medianViewsLabel: String(item.medianViewsLabel || 'Unverified'),
                  topPostTitle: String(item.topPostTitle || `${item.displayName || q} Profile`),
                  topPostViews: String(item.topPostViews || 'Unverified'),
                  outlierMultiplier: String(item.outlierMultiplier || 'Verified Link'),
                  hookFormula: String(item.hookFormula || 'Verified creator profile & recent content.'),
                  sourceUrl: finalUrl,
                };
              })
            );

            const cleanFromJson = resolvedItems.filter((x): x is NonNullable<typeof x> => x !== null);

            // Also surface verified grounding chunks directly if JSON missed real platform URLs
            const chunkExtras = validSocialChunks.slice(0, 4).map((ch, idx) => {
              const p = classifyAllowedPlatformFromUrl(ch.uri) as AllowedCreatorPlatform;
              let guessedHandle = '';
              try {
                const u = new URL(ch.uri);
                const segs = u.pathname.split('/').filter(Boolean);
                if (p === 'instagram' && segs[0] && !['p', 'reel', 'reels', 'tv', 'explore'].includes(segs[0].toLowerCase())) {
                  guessedHandle = `@${segs[0]}`;
                } else if ((p === 'youtube' || p === 'tiktok') && segs[0]?.startsWith('@')) {
                  guessedHandle = segs[0];
                } else if (p === 'linkedin' && segs[0] === 'in' && segs[1]) {
                  guessedHandle = `@${segs[1]}`;
                }
              } catch {
                // ignore
              }
              const display = ch.title.split(/[•|–-]/)[0]?.trim() || guessedHandle.replace(/^@/, '') || q;
              return {
                id: `disc-chunk-${Date.now()}-${idx}`,
                handle: guessedHandle || (intent.normalizedHandle ? `@${intent.normalizedHandle}` : `@${p}`),
                displayName: display,
                platform: p,
                niche: q,
                followersLabel: 'Unverified',
                medianViewsLabel: 'Unverified',
                topPostTitle: ch.title || `${display} on ${p}`,
                topPostViews: 'Unverified',
                outlierMultiplier: 'Verified Link',
                hookFormula: `Verified ${p} link from live search.`,
                sourceUrl: ch.uri,
              };
            });

            return [...cleanFromJson, ...chunkExtras];
          } catch {
            return [];
          }
        })(),
      ]);

      // Map live YouTube videos STRICTLY as platform: 'youtube' (NEVER stamped as Instagram/TikTok!)
      const liveYouTubeCreators: Array<Partial<DiscoveredCreatorRecord> & { sourceUrl?: string }> =
        liveYouTubeVids
          .filter((v) => classifyAllowedPlatformFromUrl(v.sourceUrl) === 'youtube')
          .map((v, idx) => ({
            id: `disc-yt-${v.videoId}-${idx}`,
            handle: v.creatorHandle,
            displayName: v.authorName || v.creatorHandle.replace(/^@/, ''),
            platform: 'youtube' as const,
            niche: q,
            followersLabel: 'Unverified',
            medianViewsLabel: 'Unverified',
            topPostTitle: v.title,
            topPostViews: v.viewsLabel && v.viewsLabel.trim() ? v.viewsLabel : 'Unverified',
            outlierMultiplier: 'Live Match',
            hookFormula: v.descriptionSnippet || `Study opening frame & pacing of "${v.title}".`,
            sourceUrl: v.sourceUrl,
          }));

      const formatCompactMetric = (n: number): string => {
        if (!Number.isFinite(n) || n <= 0) return 'Unverified';
        if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
        if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
        return String(Math.round(n));
      };

      // Map direct verified Instagram profile & real recent Reels/posts STRICTLY as platform: 'instagram'
      const directInstagramCreators: Array<Partial<DiscoveredCreatorRecord> & { sourceUrl?: string }> = [];
      if (directIgProfile && classifyAllowedPlatformFromUrl(directIgProfile.profileUrl) === 'instagram') {
        const igHandle = `@${directIgProfile.username.replace(/^@+/, '')}`;
        const igDisplay = directIgProfile.fullName || directIgProfile.username;
        const igFollowers = formatCompactMetric(directIgProfile.followersCount);
        const recent = Array.isArray(directIgProfile.recentPosts) ? directIgProfile.recentPosts.slice(0, 4) : [];

        directInstagramCreators.push({
          id: `disc-ig-profile-${directIgProfile.username}`,
          handle: igHandle,
          displayName: igDisplay,
          platform: 'instagram',
          niche: 'Instagram Creator',
          followersLabel: igFollowers,
          medianViewsLabel: 'Unverified',
          topPostTitle: recent[0]?.title || `${igDisplay} · Official Instagram Profile`,
          topPostViews:
            recent[0]?.viewCount && recent[0].viewCount > 0
              ? formatCompactMetric(recent[0].viewCount)
              : 'Unverified',
          outlierMultiplier: 'Verified IG',
          hookFormula:
            recent[0]?.caption?.slice(0, 140) ||
            `${igFollowers !== 'Unverified' ? `${igFollowers} followers · ` : ''}${directIgProfile.postsCount > 0 ? `${directIgProfile.postsCount} posts · ` : ''}Verified Instagram profile.`,
          sourceUrl: directIgProfile.profileUrl,
        });

        for (let i = 0; i < recent.length; i++) {
          const post = recent[i];
          if (!post?.url || classifyAllowedPlatformFromUrl(post.url) !== 'instagram') continue;
          const likesText = post.likeCount > 0 ? `${formatCompactMetric(post.likeCount)} likes` : '';
          const commentsText = post.commentCount > 0 ? `${formatCompactMetric(post.commentCount)} comments` : '';
          const engagementLine = [likesText, commentsText, post.publishedLabel].filter(Boolean).join(' · ');
          directInstagramCreators.push({
            id: `disc-ig-post-${post.shortcode || i}`,
            handle: igHandle,
            displayName: igDisplay,
            platform: 'instagram',
            niche: post.isVideo ? 'Instagram Reel' : 'Instagram Post',
            followersLabel: igFollowers,
            medianViewsLabel: 'Unverified',
            topPostTitle: post.title || `${igDisplay} · Instagram ${post.isVideo ? 'Reel' : 'Post'}`,
            topPostViews:
              post.viewCount && post.viewCount > 0 ? formatCompactMetric(post.viewCount) : 'Unverified',
            outlierMultiplier: post.isVideo ? 'IG Reel' : 'IG Post',
            hookFormula:
              post.caption?.slice(0, 140) ||
              engagementLine ||
              `Verified ${post.isVideo ? 'Instagram Reel' : 'Instagram post'} by ${igHandle}.`,
            sourceUrl: post.url,
          });
        }
      }

      const finalCreators = filterAndRankDiscoveredCreators({
        rawItems: [...directInstagramCreators, ...groundedItems, ...liveYouTubeCreators, ...curatedMatches],
        query: q,
        requestedPlatform: plat,
        minViewsThreshold,
        sortBy: typeof sortBy === 'string' ? sortBy : undefined,
      });

      return res.json({
        creators: finalCreators.slice(0, 12),
        platform: plat,
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message, creators: [] });
    }
  });

  // 22b-7e2. Deep Research & Specialist Skill Trainer ("Add a Skill" -> Researches live web via Google Search + URL Context to turn AI into an expert)
  app.post('/api/agent/research-skill', async (req, res) => {
    try {
      const { brief, skillName, referenceUrls, scope, brandName, brandVoice } = req.body ?? {};
      const cleanBrief = typeof brief === 'string' ? brief.trim().slice(0, 2200) : '';
      if (!cleanBrief) {
        return res.status(400).json({ error: 'Describe the exact specialist skill you want the AI to research and master.' });
      }

      const urlsList: string[] = Array.isArray(referenceUrls)
        ? referenceUrls
            .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
            .map((u) => u.trim().slice(0, 400))
            .slice(0, 6)
        : typeof referenceUrls === 'string'
          ? referenceUrls
              .split(/[\s,\n]+/)
              .map((u) => u.trim())
              .filter((u) => /^https?:\/\//i.test(u))
              .slice(0, 6)
          : [];

      const safeBrand = typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 60) : 'YouTuMax';
      const safeScope: 'today' | 'always' = scope === 'today' ? 'today' : 'always';
      const todayKey = new Date().toISOString().slice(0, 10);

      const skillUiLang = getRequestUiLanguage(req);
      const skillLangDirective = buildAiLanguageDirective({
        uiLanguage: skillUiLang,
        scope: 'all_fields',
      });

      const ai = getGenAIClient();
      const researchPrompt = `${skillLangDirective}

You are a Master Researcher and World-Class Practitioner Builder.
The creator (${safeBrand}) wants to train an AI Specialist Agent for the following mission:

CREATOR SKILL BRIEF:
"${cleanBrief}"
${typeof skillName === 'string' && skillName.trim() ? `REQUESTED SKILL TITLE: "${skillName.trim().slice(0, 80)}"` : ''}
${urlsList.length > 0 ? `REFERENCE URLS TO STUDY:\n${urlsList.join('\n')}` : ''}
${typeof brandVoice === 'string' && brandVoice.trim() ? `BRAND VOICE TO INTEGRATE WITH: ${brandVoice.slice(0, 500)}` : ''}

USE LIVE GOOGLE SEARCH AND URL CONTEXT RIGHT NOW to thoroughly research the highest-level craft, psychology, famous practitioner methods, structural frameworks, sensory techniques, pacing mechanics, and real-world nuances of this exact field.
For example, if it's storytelling + cinematic scenes + voicework, research real master techniques (J-cuts, L-cuts, Pixar spine, scene subtext, room tone / whisper proximity, cold-open tension curves, visual contrast ratios, show-don't-tell blocking).

Synthesize EVERYTHING you researched into an authoritative, deeply practical Mastery Playbook.
Return ONLY a single valid JSON object (no markdown fences needed, or clean JSON inside \`\`\`json\`\`\`):
{
  "name": "Crisp 2-5 word specialist title (e.g. Cinematic Voice Storyteller)",
  "tagline": "Sharp 1-line specialist promise (<= 110 chars)",
  "researchSummary": "Dense 3-5 paragraph expert doctrine synthesizing the researched craft, mental models, audience psychology, and execution discipline so the AI immediately performs like a top-0.1% specialist.",
  "corePrinciples": [
    "6 to 8 concrete, non-negotiable master principles discovered in research"
  ],
  "frameworks": [
    {
      "title": "Named Framework 1",
      "steps": ["Step 1", "Step 2", "Step 3", "Step 4"]
    },
    {
      "title": "Named Framework 2",
      "steps": ["Step 1", "Step 2", "Step 3"]
    },
    {
      "title": "Named Framework 3",
      "steps": ["Step 1", "Step 2", "Step 3"]
    }
  ],
  "signatureTechniques": [
    "6 to 8 concrete tactical moves (e.g., exact shot/audio/pacing/writing moves)"
  ],
  "antiPatterns": [
    "5 common amateur traps or cliches to strictly avoid"
  ]
}`;

      const resp = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'research-skill',
        contents: researchPrompt,
        config: {
          tools: [{ googleSearch: {} }, { urlContext: {} }],
        },
      } as any);

      const rawText = (resp.text ?? '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      let parsed: Record<string, unknown> = {};
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
        } catch {
          parsed = {};
        }
      }

      const citations = extractWebCitationsFromGrounding(
        resp.candidates?.[0]?.groundingMetadata?.groundingChunks
      );

      // Fallback structured fill if JSON extraction was incomplete
      const skillRecord = sanitizeCustomSkillForCloud({
        id: `skill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name:
          (typeof parsed.name === 'string' && parsed.name.trim()) ||
          (typeof skillName === 'string' && skillName.trim()) ||
          cleanBrief.split(/\s+/).slice(0, 4).join(' '),
        tagline:
          (typeof parsed.tagline === 'string' && parsed.tagline.trim()) ||
          `Deep-researched specialist trained for ${safeBrand}`,
        userPrompt: cleanBrief,
        referenceUrls: urlsList,
        scope: safeScope,
        ...(safeScope === 'today' ? { dateKey: todayKey } : {}),
        researchSummary:
          (typeof parsed.researchSummary === 'string' && parsed.researchSummary.trim()) ||
          rawText.slice(0, 2800),
        corePrinciples: Array.isArray(parsed.corePrinciples)
          ? (parsed.corePrinciples as string[])
          : ['Open with immediate sensory stakes before explaining context.'],
        frameworks: Array.isArray(parsed.frameworks)
          ? (parsed.frameworks as Array<{ title: string; steps: string[] }>)
          : [
              {
                title: 'Master Execution Arc',
                steps: ['Cold Sensory Hook', 'Rising Tension Beat', 'Emotional Pivot', 'Resonant Payoff'],
              },
            ],
        signatureTechniques: Array.isArray(parsed.signatureTechniques)
          ? (parsed.signatureTechniques as string[])
          : ['Pre-lap audio J-cut transitions across scene changes'],
        antiPatterns: Array.isArray(parsed.antiPatterns)
          ? (parsed.antiPatterns as string[])
          : ['Never state the emotional moral out loud instead of showing it cinematically.'],
        citations,
      });

      return res.json({
        skill: skillRecord,
        citations,
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-7f. Conversational AI Brand Refiner ("Improve with AI")
  app.post('/api/agent/brand-refine', async (req, res) => {
    try {
      const { instruction, currentBrand, referenceNotes } = req.body ?? {};
      const cleanInstruction = typeof instruction === 'string' ? instruction.trim().slice(0, 2000) : '';
      if (!cleanInstruction) {
        return res.status(400).json({ error: 'Tell the Brand Editor what you want to refine.' });
      }
      const brandSummaryJson = currentBrand ? JSON.stringify(currentBrand).slice(0, 3000) : '{}';
      const brandRefineUiLang = getRequestUiLanguage(req);
      const brandRefineLangDirective = buildAiLanguageDirective({
        uiLanguage: brandRefineUiLang,
        contentLanguage:
          typeof req.body?.contentOutputLanguage === 'string'
            ? req.body.contentOutputLanguage
            : null,
        scope: 'chat_and_coaching',
      });
      const parsed = (await generateStructuredJson({
        prompt: `${brandRefineLangDirective}

You are an elite Brand Voice & Positioning Editor. Refine this Brand Profile based on the creator's instruction.

CURRENT BRAND PROFILE:
${brandSummaryJson}

EXTRA LINKS / NOTES:
${typeof referenceNotes === 'string' ? referenceNotes.slice(0, 1500) : 'None'}

CREATOR INSTRUCTION:
${cleanInstruction}

Return JSON with refined fields:
- voiceSummary (2-3 sharp sentences)
- speakingStyle (1-2 sentences)
- writingStyle (1-2 sentences)
- brandSummary (2-3 sentences)
- toneChillHype (integer 0-100)
- toneFilteredUnhinged (integer 0-100)
- toneAttributes (4-6 short tone words)
- topPhrases (4 signature catchphrases)
- contentPillars (4 clear content pillars)`,
        task: 'style-analyze',
        reasoningLevel: 'LOW',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            voiceSummary: { type: Type.STRING },
            speakingStyle: { type: Type.STRING },
            writingStyle: { type: Type.STRING },
            brandSummary: { type: Type.STRING },
            toneChillHype: { type: Type.INTEGER },
            toneFilteredUnhinged: { type: Type.INTEGER },
            toneAttributes: { type: Type.ARRAY, items: { type: Type.STRING } },
            topPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
            contentPillars: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'voiceSummary',
            'speakingStyle',
            'writingStyle',
            'brandSummary',
            'toneChillHype',
            'toneFilteredUnhinged',
            'toneAttributes',
            'topPhrases',
            'contentPillars',
          ],
        },
      })) as Record<string, unknown>;

      return res.json({ refined: parsed, model: getTrackedModelUsed(parsed, TIER_1_HEAVY_MODEL) });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-7g. Content Studio Composer "Help me write" Assistant
  app.post('/api/agent/composer-assist', async (req, res) => {
    try {
      const {
        title,
        existingText,
        channels,
        brandVoiceBlock,
        promptGoal,
        structuredPack,
        platform,
        platformLabel,
        captionLimit,
        coverTitleLimit,
        sourceContent,
        ecoMode,
        hashtagStrategy,
        contentOutputLanguage,
        tabooWords,
        defaultCta,
        applyVoiceDna = true,
      } = req.body ?? {};
      const chList = Array.isArray(channels) && channels.length > 0 ? channels.join(', ') : 'Instagram, LinkedIn';
      const composerUiLang = getRequestUiLanguage(req);
      const composerLangDirective = buildAiLanguageDirective({
        uiLanguage: composerUiLang,
        contentLanguage:
          applyVoiceDna !== false && typeof contentOutputLanguage === 'string'
            ? contentOutputLanguage
            : null,
        scope: 'script_and_content',
      });

      if (structuredPack) {
        const safePlatform =
          typeof platformLabel === 'string' && platformLabel.trim()
            ? platformLabel.trim().slice(0, 40)
            : typeof platform === 'string' && platform.trim()
              ? platform.trim().slice(0, 40)
              : chList;
        const capLimit = typeof captionLimit === 'number' && captionLimit > 0 ? captionLimit : 2200;
        const titleLimit = typeof coverTitleLimit === 'number' && coverTitleLimit > 0 ? coverTitleLimit : 90;
        const hashtagInstruction =
          hashtagStrategy === 'none'
            ? '- hashtags: return an EMPTY array [] (zero hashtags requested).'
            : hashtagStrategy === 'full'
              ? '- hashtags: 8 to 12 discovery & niche hashtags (2 to 4 if X / Thread), each starting with #.'
              : '- hashtags: 3 to 5 relevant discovery hashtags (0 to 2 if X / Thread), each starting with #.';
        const langLine =
          applyVoiceDna !== false && typeof contentOutputLanguage === 'string' && contentOutputLanguage.trim()
            ? `\nOUTPUT LANGUAGE: Write coverTitle, caption, and pinnedComment strictly in ${contentOutputLanguage.trim().slice(0, 48)}.`
            : '';
        const tabooListPack =
          applyVoiceDna !== false && Array.isArray(tabooWords)
            ? tabooWords.filter((w): w is string => typeof w === 'string' && w.trim().length > 0).slice(0, 20)
            : [];
        const tabooLine =
          tabooListPack.length > 0
            ? `\nTABOO WORDS (NEVER include): ${tabooListPack.join(', ')}.`
            : '';
        const ctaLine =
          applyVoiceDna !== false && typeof defaultCta === 'string' && defaultCta.trim()
            ? `\nPREFERRED CTA ANCHOR: Reuse or naturally adapt "${defaultCta.trim().slice(0, 180)}" inside pinnedComment or caption closing.`
            : '';

        const structuredPrompt = `${composerLangDirective}

Generate a publish-ready platform packaging pack tailored strictly for ${safePlatform}.

${typeof brandVoiceBlock === 'string' && brandVoiceBlock.trim() ? brandVoiceBlock.trim().slice(0, 3000) : 'Voice: Direct, clear, high-retention creator copy.'}${langLine}${tabooLine}${ctaLine}

TOPIC / TITLE: ${typeof title === 'string' ? title.slice(0, 180) : 'Untitled Post'}
SOURCE MATERIAL:
${typeof sourceContent === 'string' && sourceContent.trim() ? sourceContent.slice(0, 4500) : typeof existingText === 'string' ? existingText.slice(0, 3000) : '(Generate from title & goal)'}
GOAL: ${typeof promptGoal === 'string' && promptGoal.trim() ? promptGoal.slice(0, 500) : 'Package this idea for maximum saves, comments, and watch-through.'}

STRICT PLATFORM CONSTRAINTS:
- coverTitle MUST be <= ${titleLimit} characters (short, punchy hook or title native to ${safePlatform}).
- caption MUST be <= ${capLimit} characters and formatted natively for ${safePlatform} (short scannable paragraphs with line breaks where appropriate; for X/Thread keep the lead tweet <= 260 characters).
- pinnedComment: 1 natural conversation-starting first comment or CTA viewers actually reply to.
${hashtagInstruction}

Return ONLY JSON with keys: coverTitle, caption, pinnedComment, hashtags (array of strings).`;

        const pack = (await generateStructuredJson({
          prompt: structuredPrompt,
          task: 'script-generate',
          ecoMode: Boolean(ecoMode),
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              coverTitle: { type: Type.STRING },
              caption: { type: Type.STRING },
              pinnedComment: { type: Type.STRING },
              hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['coverTitle', 'caption', 'pinnedComment', 'hashtags'],
          },
        })) as {
          coverTitle?: string;
          caption?: string;
          pinnedComment?: string;
          hashtags?: string[];
        };

        return res.json({
          coverTitle: typeof pack.coverTitle === 'string' ? pack.coverTitle.trim() : '',
          caption: typeof pack.caption === 'string' ? pack.caption.trim() : '',
          pinnedComment: typeof pack.pinnedComment === 'string' ? pack.pinnedComment.trim() : '',
          hashtags: Array.isArray(pack.hashtags) ? pack.hashtags : [],
          postText: typeof pack.caption === 'string' ? pack.caption.trim() : '',
          model: getTrackedModelUsed(pack, TIER_2_CREATIVE_MODEL),
        });
      }

      const ai = getGenAIClient();
      const prompt = `${composerLangDirective}

Write or polish a publish-ready social post in the creator's exact Brand Voice.
TARGET CHANNELS: ${chList}
POST TITLE: ${typeof title === 'string' ? title.slice(0, 160) : 'Untitled Post'}
BRAND VOICE DNA:
${typeof brandVoiceBlock === 'string' ? brandVoiceBlock.slice(0, 2200) : 'Direct, crisp, human storytelling.'}
GOAL / INSTRUCTION: ${typeof promptGoal === 'string' && promptGoal.trim() ? promptGoal.slice(0, 500) : 'Turn this into a tight, scroll-stopping post with a strong hook line and clear CTA.'}
EXISTING DRAFT:
${typeof existingText === 'string' ? existingText.slice(0, 2000) : '(Empty draft — generate from title & goal)'}

Output ONLY the clean post text ready to paste into the composer.`;

      const resp = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'script-generate',
        contents: prompt,
      } as any);
      return res.json({
        postText: (resp.text ?? '').trim(),
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 22b-7h. Developer MCP Config, Tenant-Scoped Workspace API Keys (requireAuth + Postgres) & Admin Live Chat API Tester
  app.get('/api/agent/mcp-config', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
      const host = req.headers.host || 'localhost:3000';
      const origin = `${proto}://${host}`;
      const userKeys = await listWorkspaceAgentKeysForUser(uid);
      return res.json({
        mcpEndpoint: `${origin}/api/agent/mcp`,
        chatEndpoint: `${origin}/api/agent/api-test`,
        model: PRIMARY_MODEL,
        domains: ['Discover', 'Vault', 'Board', 'Board Chat', 'Meta Ads'],
        keys: userKeys.map(({ id, name, prefix, createdAt, lastUsedAt }) => ({
          id,
          name,
          prefix,
          createdAt,
          lastUsedAt,
        })),
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/agent/api-keys', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user?.email || '';
      const existingKeys = await listWorkspaceAgentKeysForUser(uid);
      if (existingKeys.length >= 25) {
        return res.status(400).json({ error: 'Maximum of 25 workspace API keys reached. Delete an unused key first.' });
      }
      const cleanName =
        typeof req.body?.name === 'string' && req.body.name.trim()
          ? req.body.name.trim().slice(0, 60)
          : `Agent Token ${existingKeys.length + 1}`;
      const rawSecret = `ytm_live_${crypto.randomBytes(18).toString('hex')}`;
      const prefix = `${rawSecret.slice(0, 14)}...${rawSecret.slice(-4)}`;
      const tokenHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
      const id = `key-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const entry: WorkspaceAgentKeyRecord = {
        id,
        name: cleanName,
        prefix,
        tokenHash,
        createdAt: new Date().toISOString(),
      };
      await saveWorkspaceAgentKeyForUser(uid, email, entry);
      return res.json({
        id: entry.id,
        name: entry.name,
        prefix: entry.prefix,
        tokenOnce: rawSecret,
        createdAt: entry.createdAt,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  app.delete('/api/agent/api-keys/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const keyId = String(req.params.id || '').trim();
      if (!keyId || keyId.length > 80) {
        return res.status(400).json({ error: 'Invalid API key ID.' });
      }
      const deleted = await deleteWorkspaceAgentKeyForUser(uid, keyId);
      if (!deleted) {
        return res.status(404).json({ error: 'API key not found.' });
      }
      return res.json({ deleted: true });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/agent/api-test', requireVerifiedAdmin, async (req, res) => {
    const started = Date.now();
    try {
      const { prompt, boardId, chatNodeId, conversationId, reasoningLevel, soundMoreHuman } = req.body ?? {};
      const cleanPrompt =
        typeof prompt === 'string' && prompt.trim()
          ? prompt.trim().slice(0, 2000)
          : 'Summarize the top hook angle for MR in 3 concise bullets.';
      const resolvedLevel = normalizeReasoningLevel(reasoningLevel, 'LOW');
      const ai = getGenAIClient();
      const resp = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'board-chat',
        contents: `${soundMoreHuman ? 'Write concisely and naturally like a real human strategist.\n' : ''}${cleanPrompt}`,
      } as any);
      const text = (resp.text ?? '').trim();
      return res.json({
        ok: true,
        status: 200,
        latencyMs: Date.now() - started,
        model: PRIMARY_MODEL,
        reasoningLevel: resolvedLevel,
        boardId: boardId || 'board-default',
        chatNodeId: chatNodeId || 'node-chat-main',
        conversationId: conversationId || 'default',
        estimatedTokens: Math.ceil((cleanPrompt.length + text.length) / 4),
        output: text,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({
        ok: false,
        status,
        latencyMs: Date.now() - started,
        error: message,
      });
    }
  });

  function isPublicHttpUrl(rawUrl: string): boolean {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
      const host = u.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === '[::1]' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function extractYouTubePoster(rawUrl: string): string | undefined {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      const parts = u.pathname.split('/').filter(Boolean);
      if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
        const vid =
          host === 'youtu.be'
            ? parts[0]
            : u.searchParams.get('v') ||
              (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' ? parts[1] : '');
        const cleanId = (vid || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (cleanId) {
          return `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`;
        }
      }
    } catch {
      // ignore invalid URL
    }
    return undefined;
  }

  async function resolvePublicVideoUrlAndPoster(rawUrl: string): Promise<{
    resolvedUrl: string;
    thumbnailUrl?: string;
  }> {
    const clean = (rawUrl || '').trim();
    if (!clean || !isPublicHttpUrl(clean)) {
      return { resolvedUrl: '' };
    }

    let finalUrl = clean;
    const ytThumb = extractYouTubePoster(finalUrl);
    if (ytThumb) {
      return { resolvedUrl: finalUrl.slice(0, 480), thumbnailUrl: ytThumb };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    try {
      const resp = await fetch(finalUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; YouTuMaxBot/1.0)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      });
      if (resp.url && isPublicHttpUrl(resp.url)) {
        finalUrl = resp.url;
      }
      const ytAfterRedirect = extractYouTubePoster(finalUrl);
      if (ytAfterRedirect) {
        return { resolvedUrl: finalUrl.slice(0, 480), thumbnailUrl: ytAfterRedirect };
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (resp.ok && contentType.includes('text/html')) {
        const htmlSnippet = (await resp.text()).slice(0, 90_000);
        const ogMatch =
          htmlSnippet.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i) ||
          htmlSnippet.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i) ||
          htmlSnippet.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
        const ogCandidate = ogMatch?.[1]?.replace(/&amp;/g, '&').trim() || '';
        if (ogCandidate && /^https:\/\//i.test(ogCandidate) && ogCandidate.length <= 490) {
          return {
            resolvedUrl: finalUrl.slice(0, 480),
            thumbnailUrl: ogCandidate,
          };
        }
      }
    } catch {
      // Network timeout or third-party block: keep original public URL without failing request
    } finally {
      clearTimeout(timer);
    }

    return { resolvedUrl: finalUrl.slice(0, 480) };
  }

  interface VerifiedPlayableVideo {
    videoId: string;
    title: string;
    creatorHandle: string;
    authorName: string;
    sourceUrl: string;
    thumbnailUrl: string;
    platform: 'youtube' | 'instagram' | 'tiktok';
    durationLabel?: string;
    viewsLabel?: string;
    publishedLabel?: string;
    descriptionSnippet?: string;
    isShort?: boolean;
  }

  interface SocialPostMetadata {
    platform: 'instagram' | 'tiktok';
    videoId: string;
    canonicalUrl: string;
    creatorHandle: string;
    creatorName: string;
    title: string;
    caption: string;
    statsLabel: string;
    publishedLabel: string;
    durationLabel?: string;
    rawThumbnailUrl: string;
    thumbnailProxyUrl: string;
    rawVideoUrl?: string;
    videoProxyUrl?: string;
    viewCount?: number | null;
    viewSource?: 'brightdata_api' | 'apify_residential_proxy' | 'user_verified' | 'unavailable';
    likeCount?: number;
    commentCount?: number;
    followerCount?: number;
    takenAt?: number;
    isVideo?: boolean;
  }

  interface InstagramProfilePostSnapshot {
    shortcode: string;
    mediaId?: string;
    url: string;
    isVideo: boolean;
    title: string;
    caption: string;
    viewCount: number | null;
    viewSource?: 'scrapecreators_api' | 'brightdata_api' | 'apify_residential_proxy' | 'user_verified' | 'unavailable';
    views_updated_at?: string | null;
    viewsFetchedAt?: string | null;
    enrichmentStatus?: 'pending' | 'enriched' | 'unavailable';
    likeCount: number;
    commentCount: number;
    durationLabel: string;
    takenAt: number;
    publishedLabel: string;
    rawThumbnailUrl: string;
    thumbnailProxyUrl: string;
    videoProxyUrl: string;
  }

  interface InstagramProfileData {
    username: string;
    fullName: string;
    profileUrl: string;
    followersCount: number;
    postsCount: number;
    rawProfilePicUrl: string;
    profilePicProxyUrl: string;
    fetchedAt: string;
    recentPosts: InstagramProfilePostSnapshot[];
    partialWarnings?: string[];
  }

  const socialMetaCache = new Map<string, { value: SocialPostMetadata; expiresAt: number }>();
  const igProfileCache = new Map<string, { value: InstagramProfileData; expiresAt: number }>();

  function decodeHtmlEntities(raw: string): string {
    return (raw || '')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&#064;/g, '@')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        try {
          return String.fromCodePoint(parseInt(hex, 16));
        } catch {
          return '';
        }
      })
      .replace(/&#([0-9]+);/g, (_, num) => {
        try {
          return String.fromCodePoint(parseInt(num, 10));
        } catch {
          return '';
        }
      });
  }

  function extractInstagramShortcodeFromUrl(rawUrl: string): { kind: 'p' | 'reel'; shortcode: string } | null {
    const match = (rawUrl || '').match(
      /instagram\.com\/(?:[^/?#]+\/)?(p|reel|reels)\/([A-Za-z0-9_-]{5,32})/i
    );
    if (!match) return null;
    const rawKind = match[1].toLowerCase();
    return {
      kind: rawKind === 'p' ? 'p' : 'reel',
      shortcode: match[2],
    };
  }

  function extractInstagramUsernameFromProfileUrl(rawInput: string): string | null {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return null;
    const reserved = new Set([
      'p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'direct', 'tv', 'about', 'legal', 'developer', 'api', 'graphql',
    ]);
    if (/^@?[A-Za-z0-9._]{2,35}$/.test(trimmed)) {
      const clean = trimmed.replace(/^@/, '').toLowerCase();
      return reserved.has(clean) ? null : clean;
    }
    const urlMatch = trimmed.match(/instagram\.com\/([A-Za-z0-9._]{2,35})(?:\/?(?:\?.*)?|\/(?:reels|tagged)\/?(?:\?.*)?)?$/i);
    if (!urlMatch) return null;
    const clean = urlMatch[1].toLowerCase();
    return reserved.has(clean) ? null : clean;
  }

  function formatCompactSocialCount(n?: number): string {
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
    return String(Math.round(n));
  }

  function formatSecondsClock(sec?: number): string {
    if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '0:30';
    const whole = Math.round(sec);
    const m = Math.floor(whole / 60);
    const s = whole % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function buildInstagramImageProxyUrl(raw: string): string {
    if (!raw || !/^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(raw)) return '';
    return `/api/board/image-proxy?url=${encodeURIComponent(raw)}`;
  }

  function buildInstagramVideoProxyUrl(raw: string): string {
    if (!raw || !/^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(raw)) return '';
    return `/api/board/video-proxy?url=${encodeURIComponent(raw)}`;
  }

  async function fetchRealInstagramPostMetadata(
    rawUrl: string,
    bypassCache = false
  ): Promise<SocialPostMetadata | null> {
    const parsed = extractInstagramShortcodeFromUrl(rawUrl);
    if (!parsed) return null;
    const cacheKey = `ig:${parsed.shortcode}`;
    if (!bypassCache) {
      const cached = socialMetaCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value;
      }
    }

    const ua = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      // 1. Primary: Instagram embed/captioned returns full gql_data with real MP4 video_url, view count, likes, comments & duration
      const embedUrl = `https://www.instagram.com/${parsed.kind}/${parsed.shortcode}/embed/captioned/`;
      const embedResp = await fetch(embedUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (embedResp.ok) {
        const embedHtml = await embedResp.text();
        if (
          /sorry,\s*this\s*page\s*isn['’]?t\s*available|page\s*may\s*have\s*been\s*removed|page\s*not\s*found/i.test(
            embedHtml
          )
        ) {
          return null;
        }
        const ctx = parseInstagramEmbedContextJson(embedHtml);
        const media = extractInstagramShortcodeMedia(ctx);
        if (media && typeof media === 'object') {
          const username = String(media?.owner?.username || ctx?.username || '').trim();
          const creatorHandle = username ? `@${username}` : '@instagram_creator';
          const creatorName = String(media?.owner?.full_name || username || 'Instagram Creator').trim();
          const rawCaption = String(
            media?.edge_media_to_caption?.edges?.[0]?.node?.text || ctx?.caption || ''
          )
            .replace(/\s+/g, ' ')
            .trim();
          const firstSentence = rawCaption
            .replace(/#[A-Za-z0-9_]+/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 96);
          const musicInfo = media?.clips_music_attribution_info;
          const musicFallback =
            musicInfo && (musicInfo.song_name || musicInfo.artist_name) && !musicInfo.uses_original_audio
              ? `Reel · ${[musicInfo.artist_name, musicInfo.song_name].filter(Boolean).join(' — ')}`
              : '';
          const title =
            firstSentence.length >= 8
              ? firstSentence
              : musicFallback ||
                `${creatorName} — Instagram ${media.is_video ? 'Reel' : 'Post'} (${parsed.shortcode})`;
          // Do NOT extract view counts from Instagram embeds; views come strictly from the
          // two-step async enrichment pipeline (Graph /insights?metric=views or managed worker).
          const viewCount: number | null = null;
          const viewSource = 'unavailable' as const;
          const likeCount = Number(media?.edge_liked_by?.count || media?.edge_media_preview_like?.count || 0) || 0;
          const commentCount =
            Number(media?.edge_media_to_comment?.count || media?.edge_media_preview_comment?.count || 0) || 0;
          const followerCount = Number(media?.owner?.edge_followed_by?.count || 0) || 0;
          const takenAt = Number(media?.taken_at_timestamp || 0) || 0;
          const publishedLabel = takenAt
            ? new Date(takenAt * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
            : '';
          const statsParts = [
            likeCount > 0 ? `${formatCompactSocialCount(likeCount)} likes` : '',
            commentCount > 0 ? `${formatCompactSocialCount(commentCount)} comments` : '',
          ].filter(Boolean);
          const statsLabel = statsParts.join(' · ');
          const rawThumb = String(media?.display_url || media?.thumbnail_src || '').trim();
          const rawVid = String(media?.video_url || '').trim();
          if (!rawThumb && !rawVid && !rawCaption && !username) return null;
          const canonicalKind = media?.product_type === 'clips' || media?.is_video ? 'reel' : 'p';
          const canonicalUrl = username
            ? `https://www.instagram.com/${username}/${canonicalKind}/${parsed.shortcode}/`
            : `https://www.instagram.com/${canonicalKind}/${parsed.shortcode}/`;
          const durationSec = Number(media?.video_duration || 0) || 0;

          const meta: SocialPostMetadata = {
            platform: 'instagram',
            videoId: parsed.shortcode,
            canonicalUrl,
            creatorHandle,
            creatorName,
            title: title.slice(0, 120),
            caption: rawCaption.slice(0, 1200),
            statsLabel,
            publishedLabel,
            durationLabel: durationSec > 0 ? formatSecondsClock(durationSec) : '0:30',
            rawThumbnailUrl: rawThumb,
            thumbnailProxyUrl: buildInstagramImageProxyUrl(rawThumb),
            rawVideoUrl: rawVid,
            videoProxyUrl: buildInstagramVideoProxyUrl(rawVid),
            viewCount,
            viewSource,
            likeCount,
            commentCount,
            followerCount,
            takenAt,
            isVideo: Boolean(media?.is_video || rawVid),
          };
          socialMetaCache.set(cacheKey, { value: meta, expiresAt: Date.now() + 12 * 60_000 });
          return meta;
        }
      }

      // 2. Fallback: public OG metadata from /p/ or /reel/ page
      const fetchUrl = `https://www.instagram.com/${parsed.kind}/${parsed.shortcode}/`;
      const resp = await fetch(fetchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!resp.ok) return null;
      const html = await resp.text();
      if (
        /sorry,\s*this\s*page\s*isn['’]?t\s*available|the\s*link\s*you\s*followed\s*may\s*be\s*broken|page\s*may\s*have\s*been\s*removed|page\s*not\s*found/i.test(
          html
        )
      ) {
        return null;
      }
      const getMeta = (prop: string): string => {
        const m1 = html.match(
          new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i')
        );
        const m2 = html.match(
          new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i')
        );
        return decodeHtmlEntities((m1?.[1] || m2?.[1] || '').trim());
      };

      const ogTitle = getMeta('og:title');
      const ogDesc = getMeta('og:description') || getMeta('description');
      const ogImage = getMeta('og:image');
      const ogUrl = getMeta('og:url') || fetchUrl;
      if (!ogTitle && !ogDesc && !ogImage) return null;
      if (
        /page not found|content unavailable|login\s*•\s*instagram/i.test(`${ogTitle} ${ogDesc}`)
      ) {
        return null;
      }

      const urlHandleMatch = ogUrl.match(/instagram\.com\/([A-Za-z0-9._]+)\/(?:reel|p)\//i);
      const descHandleMatch = ogDesc.match(/-\s*([A-Za-z0-9._]+)\s+on\s+([^:]+):/i);
      const rawHandle = (urlHandleMatch?.[1] || descHandleMatch?.[1] || '').trim();
      const creatorHandle = rawHandle ? `@${rawHandle}` : '@instagram_creator';
      const creatorName = (ogTitle.split(' on Instagram:')[0] || rawHandle || 'Instagram Creator').trim();
      const statsMatch = ogDesc.match(/^([^-\n]+?)\s*-\s*[A-Za-z0-9._]+\s+on\s+/i);
      const statsLabel = (statsMatch?.[1] || '').trim();
      const publishedLabel = (descHandleMatch?.[2] || '').trim();

      const quoteInDesc = ogDesc.match(/:\s*"([\s\S]+)"\.?\s*$/);
      const quoteInTitle = ogTitle.match(/on Instagram:\s*"([\s\S]+)"\s*$/);
      if (
        (!rawHandle || /^instagram$/i.test(ogTitle)) &&
        !quoteInDesc &&
        !quoteInTitle &&
        !ogImage
      ) {
        return null;
      }
      const rawCaption = (quoteInDesc?.[1] || quoteInTitle?.[1] || ogDesc || ogTitle)
        .replace(/\s+/g, ' ')
        .trim();
      const firstSentence = rawCaption
        .replace(/#[A-Za-z0-9_]+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 96);
      const title =
        firstSentence.length >= 8
          ? firstSentence
          : `${creatorName} — Instagram Reel (${parsed.shortcode})`;
      const canonicalUrl = ogUrl.startsWith('https://www.instagram.com/')
        ? ogUrl
        : `https://www.instagram.com/reel/${parsed.shortcode}/`;

      const meta: SocialPostMetadata = {
        platform: 'instagram',
        videoId: parsed.shortcode,
        canonicalUrl,
        creatorHandle,
        creatorName,
        title: title.slice(0, 120),
        caption: rawCaption.slice(0, 1200),
        statsLabel,
        publishedLabel,
        durationLabel: '0:30',
        rawThumbnailUrl: ogImage,
        thumbnailProxyUrl: buildInstagramImageProxyUrl(ogImage),
      };
      socialMetaCache.set(cacheKey, { value: meta, expiresAt: Date.now() + 12 * 60_000 });
      return meta;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRealInstagramProfileData(
    rawInput: string,
    bypassCache = false
  ): Promise<InstagramProfileData | null> {
    const username = extractInstagramUsernameFromProfileUrl(rawInput);
    if (!username) return null;

    if (!bypassCache) {
      const cached = igProfileCache.get(username);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.value;
      }
    }

    const ua = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const embedUrl = `https://www.instagram.com/${encodeURIComponent(username)}/embed/`;
      const resp = await fetch(embedUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!resp.ok) return null;
      const html = await resp.text();
      const ctx = parseInstagramEmbedContextJson(html);
      if (!ctx || !ctx.username) return null;

      const resolvedUsername = String(ctx.username || username).trim();
      const fullName = String(ctx.full_name || resolvedUsername).trim();
      const followersCount = Number(ctx.followers_count || 0) || 0;
      const postsCount = Number(ctx.posts_count || 0) || 0;
      const rawProfilePicUrl = String(ctx.profile_pic_url || '').trim();
      const rawMediaList: any[] = Array.isArray(ctx.graphql_media) ? ctx.graphql_media.slice(0, 30) : [];

      // Enrich each recent post/reel in parallel to get real view counts, exact captions, timestamps, and MP4 URLs
      const enrichedPosts = await Promise.all(
        rawMediaList.map(async (entry) => {
          const sm = entry?.shortcode_media || entry;
          const shortcode = String(sm?.shortcode || '').trim();
          if (!shortcode) return null;
          const isVideo = Boolean(sm?.is_video || sm?.__typename === 'GraphVideo');
          const postUrl = `https://www.instagram.com/${resolvedUsername}/${isVideo ? 'reel' : 'p'}/${shortcode}/`;
          const detailed = await fetchRealInstagramPostMetadata(postUrl, bypassCache).catch(() => null);
          const rawThumb = detailed?.rawThumbnailUrl || String(sm?.display_url || sm?.thumbnail_src || '').trim();
          const likeCount =
            detailed?.likeCount ??
            (Number(sm?.edge_liked_by?.count || sm?.edge_media_preview_like?.count || 0) || 0);
          const commentCount =
            detailed?.commentCount ??
            (Number(sm?.edge_media_to_comment?.count || 0) || 0);
          const rawTakenAt = detailed?.takenAt || Number(sm?.taken_at_timestamp || 0) || 0;
          const resolvedTime = resolveAccurateInstagramPostTimestamp(
            shortcode,
            rawTakenAt,
            detailed?.publishedLabel || ''
          );
          const takenAt = resolvedTime.takenAt;
          const publishedLabel = resolvedTime.publishedLabel;
          const caption =
            detailed?.caption ||
            String(sm?.edge_media_to_caption?.edges?.[0]?.node?.text || '')
              .replace(/\s+/g, ' ')
              .trim();
          const title =
            detailed?.title ||
            caption.replace(/#[A-Za-z0-9_]+/g, '').trim().slice(0, 96) ||
            `${isVideo ? 'Reel' : 'Post'} ${shortcode}`;

          // Step 1 discovery stores shortcode & non-view metadata only; view counts are
          // enriched asynchronously in Step 2 (never extracted from embeds).
          const snapshot: InstagramProfilePostSnapshot = {
            shortcode,
            url: detailed?.canonicalUrl || postUrl,
            isVideo: detailed?.isVideo ?? isVideo,
            title,
            caption: caption.slice(0, 900),
            viewCount: null,
            viewSource: 'unavailable',
            likeCount,
            commentCount,
            durationLabel: detailed?.durationLabel || '0:30',
            takenAt,
            publishedLabel,
            rawThumbnailUrl: rawThumb,
            thumbnailProxyUrl: detailed?.thumbnailProxyUrl || buildInstagramImageProxyUrl(rawThumb),
            videoProxyUrl: detailed?.videoProxyUrl || '',
          };
          return snapshot;
        })
      );

      const recentPosts = enrichedPosts.filter((p): p is InstagramProfilePostSnapshot => Boolean(p));
      const profileData: InstagramProfileData = {
        username: resolvedUsername,
        fullName,
        profileUrl: `https://www.instagram.com/${resolvedUsername}/`,
        followersCount,
        postsCount,
        rawProfilePicUrl,
        profilePicProxyUrl: buildInstagramImageProxyUrl(rawProfilePicUrl),
        fetchedAt: new Date().toISOString(),
        recentPosts,
      };
      igProfileCache.set(username, { value: profileData, expiresAt: Date.now() + 12 * 60_000 });
      return profileData;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRealInstagramProfileWithBrightDataFallback(
    rawInput: string,
    bypassCache = false,
    allowBrightDataProfileFallback = true
  ): Promise<InstagramProfileData | null> {
    const embedProfile = await fetchRealInstagramProfileData(rawInput, bypassCache);
    if (embedProfile && embedProfile.recentPosts.length > 0) {
      return embedProfile;
    }
    if (!allowBrightDataProfileFallback || !isBrightDataConfigured()) {
      return embedProfile;
    }
    const username = extractInstagramUsernameFromProfileUrl(rawInput);
    if (!username) return embedProfile;

    const bd = await fetchInstagramProfileViaBrightData(username).catch(() => null);
    if (!bd?.profile) return embedProfile;

    const p = bd.profile;
    const recentPosts: InstagramProfilePostSnapshot[] = p.recentPosts.map((rp) => {
      const hasValidViews = typeof rp.views === 'number' && rp.views > 0;
      const nowIso = new Date().toISOString();
      return {
        shortcode: rp.shortcode,
        url: rp.url,
        isVideo: rp.isVideo,
        title: rp.title,
        caption: rp.caption,
        viewCount: hasValidViews ? rp.views : null,
        viewSource: hasValidViews ? 'brightdata_api' : 'unavailable',
        views_updated_at: hasValidViews ? nowIso : null,
        viewsFetchedAt: hasValidViews ? nowIso : null,
        enrichmentStatus: hasValidViews ? 'enriched' : rp.isVideo ? 'pending' : 'unavailable',
        likeCount: rp.likeCount,
        commentCount: rp.commentCount,
        durationLabel: rp.durationLabel,
        takenAt: rp.takenAt,
        publishedLabel: rp.publishedLabel,
        rawThumbnailUrl: rp.thumbnailUrl,
        thumbnailProxyUrl: buildInstagramImageProxyUrl(rp.thumbnailUrl) || rp.thumbnailUrl,
        videoProxyUrl: buildInstagramVideoProxyUrl(rp.videoUrl),
      };
    });

    const profileData: InstagramProfileData = {
      username: p.username,
      fullName: p.fullName,
      profileUrl: p.profileUrl,
      followersCount: p.followersCount,
      postsCount: p.postsCount,
      rawProfilePicUrl: p.profilePicUrl,
      profilePicProxyUrl: buildInstagramImageProxyUrl(p.profilePicUrl) || p.profilePicUrl,
      fetchedAt: new Date().toISOString(),
      recentPosts,
    };
    igProfileCache.set(p.username, { value: profileData, expiresAt: Date.now() + 12 * 60_000 });
    return profileData;
  }

  async function fetchRealTikTokVideoMetadata(rawUrl: string): Promise<SocialPostMetadata | null> {
    const match = (rawUrl || '').match(/tiktok\.com\/@([A-Za-z0-9._-]+)\/video\/(\d{10,22})/i);
    if (!match) return null;
    const handleFromUrl = match[1];
    const videoId = match[2];
    const cacheKey = `tt:${videoId}`;
    const cached = socialMetaCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const fetchUrl = `https://www.tiktok.com/@${handleFromUrl}/video/${videoId}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const resp = await fetch(fetchUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!resp.ok) return null;
      const html = await resp.text();
      const rehydMatch = html.match(/id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
      if (!rehydMatch) return null;
      const parsedJson = JSON.parse(rehydMatch[1]);
      const item = parsedJson?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
      if (!item?.id) return null;

      const uniqueId = String(item?.author?.uniqueId || handleFromUrl).trim();
      const creatorHandle = `@${uniqueId}`;
      const creatorName = String(item?.author?.nickname || uniqueId).trim();
      const caption = String(item?.desc || '').replace(/\s+/g, ' ').trim();
      const cleanTitle =
        caption.replace(/#[A-Za-z0-9_]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 96) ||
        `${creatorName} on TikTok`;
      const playCount = Number(item?.stats?.playCount || 0);
      const viewsLabel = formatCompactSocialCount(playCount);
      const likesLabel = formatCompactSocialCount(Number(item?.stats?.diggCount || 0));
      const commentsLabel = formatCompactSocialCount(Number(item?.stats?.commentCount || 0));
      const statsLabel = [
        viewsLabel ? `${viewsLabel} views` : '',
        likesLabel ? `${likesLabel} likes` : '',
        commentsLabel ? `${commentsLabel} comments` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const durationLabel = formatSecondsClock(Number(item?.video?.duration || 30));
      const rawCover = String(item?.video?.cover || item?.video?.originCover || '').trim();
      const thumbnailProxyUrl =
        rawCover && /^https:\/\/[^/]*tiktokcdn[^/]*\//i.test(rawCover)
          ? `/api/board/image-proxy?url=${encodeURIComponent(rawCover)}`
          : '';

      const meta: SocialPostMetadata = {
        platform: 'tiktok',
        videoId: String(item.id),
        canonicalUrl: `https://www.tiktok.com/@${uniqueId}/video/${item.id}`,
        creatorHandle,
        creatorName,
        title: cleanTitle.slice(0, 120),
        caption: caption.slice(0, 1200),
        statsLabel,
        publishedLabel: '',
        durationLabel,
        viewCount: Number.isFinite(playCount) && playCount > 0 ? Math.round(playCount) : null,
        rawThumbnailUrl: rawCover,
        thumbnailProxyUrl,
      };
      socialMetaCache.set(cacheKey, { value: meta, expiresAt: Date.now() + 15 * 60_000 });
      return meta;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyYouTubeVideoOembed(
    videoId: string,
    meta?: {
      title?: string;
      channel?: string;
      durationLabel?: string;
      viewsLabel?: string;
      publishedLabel?: string;
      descriptionSnippet?: string;
      isShort?: boolean;
    }
  ): Promise<VerifiedPlayableVideo | null> {
    const cleanId = (videoId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanId.length !== 11) return null;
    const watchUrl = `https://www.youtube.com/watch?v=${cleanId}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const resp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
        {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Accept: 'application/json',
          },
        }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        author_url?: string;
        thumbnail_url?: string;
      };
      const authorName = (data.author_name || meta?.channel || 'Creator').trim();
      const handleMatch = (data.author_url || '').match(/@([a-zA-Z0-9_.-]+)/);
      const creatorHandle = handleMatch
        ? `@${handleMatch[1]}`
        : `@${authorName.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 28) || 'creator'}`;
      const isShort = Boolean(meta?.isShort);
      return {
        videoId: cleanId,
        title: (data.title || meta?.title || 'Reference Video').trim().slice(0, 140),
        creatorHandle,
        authorName,
        sourceUrl: isShort ? `https://www.youtube.com/shorts/${cleanId}` : watchUrl,
        thumbnailUrl:
          typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://')
            ? data.thumbnail_url
            : `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
        platform: 'youtube',
        ...(meta?.durationLabel ? { durationLabel: meta.durationLabel } : {}),
        ...(meta?.viewsLabel ? { viewsLabel: meta.viewsLabel } : {}),
        ...(meta?.publishedLabel ? { publishedLabel: meta.publishedLabel } : {}),
        ...(meta?.descriptionSnippet ? { descriptionSnippet: meta.descriptionSnippet } : {}),
        isShort,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function resolvePlatformAndFormatFromHint(platformHint?: string): {
    formatMode: LiveVideoFormatMode;
    outputPlatform: 'instagram' | 'tiktok' | 'youtube' | 'mixed-vertical';
  } {
    const p = (platformHint || '').toLowerCase();
    if (p.includes('instagram') || p.includes('reel')) {
      return { formatMode: 'vertical-short', outputPlatform: 'instagram' };
    }
    if (p.includes('tiktok')) {
      return { formatMode: 'vertical-short', outputPlatform: 'tiktok' };
    }
    if (p.includes('youtube short') || (p.includes('youtube') && (p.includes('short') || p.includes('9:16') || p.includes('vertical')))) {
      return { formatMode: 'vertical-short', outputPlatform: 'youtube' };
    }
    if (p.includes('short') || p.includes('vertical') || p.includes('9:16')) {
      return { formatMode: 'vertical-short', outputPlatform: 'mixed-vertical' };
    }
    if (p.includes('long') || p.includes('16:9') || p.includes('youtube')) {
      return { formatMode: 'long-form', outputPlatform: 'youtube' };
    }
    return { formatMode: 'vertical-short', outputPlatform: 'mixed-vertical' };
  }

  async function resolveGroundingRedirectUrl(uri: string): Promise<string> {
    if (!uri || !uri.includes('grounding-api-redirect')) return uri;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const resp = await fetch(uri, { method: 'GET', redirect: 'manual', signal: controller.signal });
      return resp.headers.get('location') || uri;
    } catch {
      return uri;
    } finally {
      clearTimeout(timer);
    }
  }

  function scoreSocialPostRelevance(
    meta: { title: string; caption: string; creatorHandle: string; creatorName: string },
    query: string
  ): number {
    const stop = new Set([
      'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'into', 'about',
      'how', 'best', 'top', 'viral', 'reel', 'reels', 'instagram', 'tiktok', 'video',
      'videos', 'short', 'shorts', 'youtube', 'tips', 'guide', 'make', 'making',
    ]);
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !stop.has(t));
    if (tokens.length === 0) return 1;
    const haystack = `${meta.title} ${meta.caption} ${meta.creatorHandle} ${meta.creatorName}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) {
        score += 2;
      } else if (tok.length >= 5 && haystack.includes(tok.slice(0, 5))) {
        score += 1;
      }
    }
    return score;
  }

  interface MultiPlatformVideoSearchOptions {
    query: string;
    platformHint?: string;
    formatStyle?: string;
    limit?: number;
    sortMode?: RadarSortMode;
    timeWindow?: RadarTimeWindow;
    page?: number;
    refreshSeed?: number;
    bypassCache?: boolean;
    seenKeys?: string[];
  }

  /**
   * Generates a fresh complementary niche sub-query/hashtag via Tier 3 utility when refreshing
   * so Video Radar surfaces genuinely new angles instead of repeating identical search pages.
   */
  async function generateRotatedDiscoveryQuery(
    baseQuery: string,
    refreshSeed: number,
    angleLabel: string
  ): Promise<string> {
    if (refreshSeed <= 0) return baseQuery;
    try {
      const resp = (await generateStructuredJson({
        prompt: `Generate ONE fresh, specific 3-6 word search query variation to discover NEW high-performing videos in the exact same niche without repeating generic top results.
BASE TOPIC: "${baseQuery}"
DISCOVERY ANGLE: "${angleLabel}"
ROTATION SEED: #${refreshSeed}

Return JSON with "subQuery": a tight, concrete sub-angle or hashtag phrase strictly inside "${baseQuery}" (same language).`,
        task: 'query-extract',
        reasoningLevel: 'LOW',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subQuery: { type: Type.STRING },
          },
          required: ['subQuery'],
        },
      })) as { subQuery?: string };
      const sub = String(resp?.subQuery || '').trim();
      return sub.length >= 3 ? sub.slice(0, 120) : `${baseQuery} ${angleLabel}`;
    } catch {
      return `${baseQuery} ${angleLabel}`;
    }
  }

  /**
   * Fast Tier 3 AI Relevance Gate + Viral Traction Prioritizer (shared across Copilot & Video Radar).
   * Scores every candidate 0-10 on topic, visual style, and language match; hard-drops < 7;
   * excludes seenKeys; prioritizes 100K+ views (graceful fallback to 25K+); enforces Empty-Over-Garbage.
   */
  async function scoreAndFilterVideosWithTier3Ai(params: {
    candidates: VerifiedPlayableVideo[];
    topic: string;
    userRequest?: string;
    formatHint?: string;
    languageHint?: string;
    seenKeys?: string[];
    minRelevanceScore?: number;
    minPassingCount?: number;
    limit?: number;
  }): Promise<{
    videos: VerifiedPlayableVideo[];
    scoresById: Record<string, number>;
    droppedRelevanceCount: number;
    droppedSeenCount: number;
    omittedForLowQuality: boolean;
  }> {
    const candidates = params.candidates || [];
    if (candidates.length === 0) {
      return {
        videos: [],
        scoresById: {},
        droppedRelevanceCount: 0,
        droppedSeenCount: 0,
        omittedForLowQuality: true,
      };
    }

    const scoreMap = new Map<string, number>();
    try {
      const digest = candidates
        .slice(0, 18)
        .map(
          (v, idx) =>
            `${idx + 1}. [id=${v.videoId}] platform=${v.platform} | title="${v.title.slice(0, 110)}" | creator=${v.creatorHandle} | views="${v.viewsLabel || 'unknown'}" | snippet="${(v.descriptionSnippet || '').slice(0, 140)}"`
        )
        .join('\n');

      const scoredJson = (await generateStructuredJson({
        prompt: `You are a strict viral video relevance gate. Score each candidate video from 0 to 10 against the exact requested topic, visual style/format, and language.
TARGET TOPIC: "${params.topic}"
${params.userRequest ? `USER REQUEST: "${params.userRequest.slice(0, 260)}"` : ''}
FORMAT INTENT: "${params.formatHint || 'short-form high-retention video'}"
EXPECTED LANGUAGE: "${params.languageHint || 'English'}"

SCORING RUBRIC (BE STRICT):
- 9-10: Exact niche & visual style match, same language, clearly high-signal creator content.
- 7-8: Strong topical match and appropriate format/language.
- 4-6: Loosely adjacent, generic clickbait, wrong sub-niche, or weak fit (MUST score <= 6 so it gets dropped).
- 0-3: Unrelated topic, wrong language, spam, news clip, or off-topic filler.

CANDIDATES:
${digest}

Return JSON { "scores": [{ "videoId": "...", "score": 0-10 }] } covering every candidate.`,
        task: 'query-extract',
        reasoningLevel: 'LOW',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            scores: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  videoId: { type: Type.STRING },
                  score: { type: Type.NUMBER },
                },
                required: ['videoId', 'score'],
              },
            },
          },
          required: ['scores'],
        },
      })) as { scores?: Array<{ videoId?: string; score?: number }> };

      if (Array.isArray(scoredJson?.scores)) {
        for (const entry of scoredJson.scores) {
          if (entry?.videoId && typeof entry.score === 'number' && Number.isFinite(entry.score)) {
            scoreMap.set(String(entry.videoId), Math.max(0, Math.min(10, entry.score)));
          }
        }
      }
    } catch {
      // Deterministic lexical fallback ONLY if Tier 3 model is temporarily unavailable
      for (const c of candidates) {
        const lex = scoreSocialPostRelevance(
          {
            title: c.title,
            caption: c.descriptionSnippet || '',
            creatorHandle: c.creatorHandle,
            creatorName: c.creatorHandle,
          },
          params.topic
        );
        scoreMap.set(c.videoId, Math.min(10, Math.max(2, lex >= 4 ? 8 : lex >= 2 ? 7 : 4)));
      }
    }

    const enriched = candidates.map((c) => ({
      ...c,
      url: c.sourceUrl,
      viewCount: parseCompactViewCount(c.viewsLabel),
      relevanceScore: scoreMap.get(c.videoId) ?? 5,
    }));

    const filtered = rankAndFilterViralVideos(enriched, {
      minRelevanceScore: params.minRelevanceScore ?? 7,
      minPassingCount: params.minPassingCount ?? 2,
      preferredMinViews: 100_000,
      fallbackMinViews: 25_000,
      seenKeys: params.seenKeys,
      limit: params.limit ?? 6,
    });

    const scoresById: Record<string, number> = {};
    for (const c of candidates) {
      scoresById[c.videoId] = scoreMap.get(c.videoId) ?? 5;
    }

    return {
      videos: filtered.videos,
      scoresById,
      droppedRelevanceCount: filtered.droppedRelevanceCount,
      droppedSeenCount: filtered.droppedSeenCount,
      omittedForLowQuality: filtered.omittedForLowQuality,
    };
  }

  async function searchRealInstagramReels(
    query: string,
    limit = 6,
    opts?: {
      sortMode?: RadarSortMode;
      timeWindow?: RadarTimeWindow;
      page?: number;
      refreshSeed?: number;
      bypassCache?: boolean;
      seenKeys?: string[];
    }
  ): Promise<VerifiedPlayableVideo[]> {
    const cleanQuery = (query || 'viral visual storytelling').trim().slice(0, 140);
    const refreshSeed = Math.max(0, Math.floor(opts?.refreshSeed ?? 0));
    const angle = getRotatedDiscoveryAngle(refreshSeed, opts?.sortMode);
    const cacheKey = buildRadarCacheKey({
      query: cleanQuery,
      platform: 'instagram',
      sortMode: angle.sortMode,
      timeWindow: opts?.timeWindow || angle.timeWindow,
      page: opts?.page ?? 0,
      refreshSeed,
    });
    if (!opts?.bypassCache) {
      const cached = liveVideoSearchCache.get(cacheKey);
      if (cached && cached.value.length > 0) {
        return cached.value.slice(0, limit);
      }
    }

    const seenSet = new Set(
      (opts?.seenKeys || []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    );

    try {
      const effectiveQuery =
        refreshSeed > 0
          ? await generateRotatedDiscoveryQuery(cleanQuery, refreshSeed, angle.label)
          : cleanQuery;
      const ai = getGenAIClient();
      const resp = await ai.models.generateContent({
        model: TIER_3_UTILITY_MODEL,
        __aiTask: 'query-extract',
        contents: `Use Google Search with queries like \`site:instagram.com/reel ${effectiveQuery}\` and \`site:instagram.com "${effectiveQuery}" reel ${angle.queryModifier}\` to find ${Math.max(limit + 6, 12)} real, currently public, high-performing Instagram Reels URLs that are SPECIFICALLY about "${effectiveQuery}". Prioritize viral creators and breakout Reels (${angle.label}). ONLY list instagram.com reel or post URLs directly about "${effectiveQuery}".`,
        config: {
          tools: [{ googleSearch: {} }],
          temperature: refreshSeed > 0 ? 0.35 : 0.1,
        },
      } as any);

      const candidateUrls = new Set<string>();
      const textMatches =
        (resp.text || '').match(
          /https?:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._-]+\/)?(?:reel|reels|p)\/[A-Za-z0-9_-]{5,32}\/?/gi
        ) || [];
      for (const u of textMatches) candidateUrls.add(u);

      const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const igChunks = chunks
        .map((c) => ({ uri: c?.web?.uri || '', title: c?.web?.title || '' }))
        .filter((c) => c.uri && (c.title.toLowerCase().includes('instagram') || c.uri.includes('instagram.com')))
        .slice(0, 14);
      if (igChunks.length > 0) {
        const resolved = await Promise.all(igChunks.map((c) => resolveGroundingRedirectUrl(c.uri)));
        for (const u of resolved) {
          if (/instagram\.com\/(?:[^/]+\/)?(?:reel|reels|p)\/[A-Za-z0-9_-]{5,32}/i.test(u)) {
            candidateUrls.add(u);
          }
        }
      }

      const verifiedList = await Promise.all(
        Array.from(candidateUrls)
          .filter((u) => Boolean(extractInstagramShortcodeFromUrl(u)))
          .slice(0, Math.max(limit * 2 + 4, 14))
          .map((u) => fetchRealInstagramPostMetadata(u))
      );

      const seenIds = new Set<string>();
      const scored: Array<{ score: number; item: VerifiedPlayableVideo }> = [];
      for (const meta of verifiedList) {
        if (!meta || seenIds.has(meta.videoId)) continue;
        if (
          !extractInstagramShortcodeFromUrl(meta.canonicalUrl) ||
          /sorry,\s*this\s*page|page\s*not\s*found/i.test(`${meta.title} ${meta.caption}`)
        ) {
          continue;
        }
        const canonicalKey = extractCanonicalVideoKey({
          videoId: meta.videoId,
          url: meta.canonicalUrl,
          platform: 'instagram',
        });
        if (canonicalKey && seenSet.has(canonicalKey)) continue;
        seenIds.add(meta.videoId);
        const relevance = scoreSocialPostRelevance(meta, cleanQuery);
        if (relevance <= 0) continue;
        scored.push({
          score: relevance,
          item: {
            videoId: meta.videoId,
            title: meta.title,
            creatorHandle: meta.creatorHandle,
            authorName: meta.creatorName,
            sourceUrl: meta.canonicalUrl,
            thumbnailUrl: meta.thumbnailProxyUrl || meta.rawThumbnailUrl,
            platform: 'instagram',
            durationLabel: meta.durationLabel || '0:30',
            ...(meta.statsLabel ? { viewsLabel: meta.statsLabel } : {}),
            ...(meta.publishedLabel ? { publishedLabel: meta.publishedLabel } : {}),
            ...(meta.caption ? { descriptionSnippet: meta.caption.slice(0, 260) } : {}),
            isShort: true,
          },
        });
      }

      scored.sort((a, b) => b.score - a.score);
      const out = scored.slice(0, limit).map((entry) => entry.item);

      if (out.length > 0) {
        liveVideoSearchCache.set(cacheKey, out, 8 * 60_000);
      }
      return out;
    } catch {
      return [];
    }
  }

  async function searchRealTikTokVideos(
    query: string,
    limit = 6,
    opts?: {
      sortMode?: RadarSortMode;
      timeWindow?: RadarTimeWindow;
      page?: number;
      refreshSeed?: number;
      bypassCache?: boolean;
      seenKeys?: string[];
    }
  ): Promise<VerifiedPlayableVideo[]> {
    const cleanQuery = (query || 'short form viral storytelling').trim().slice(0, 140);
    const refreshSeed = Math.max(0, Math.floor(opts?.refreshSeed ?? 0));
    const angle = getRotatedDiscoveryAngle(refreshSeed, opts?.sortMode);
    const cacheKey = buildRadarCacheKey({
      query: cleanQuery,
      platform: 'tiktok',
      sortMode: angle.sortMode,
      timeWindow: opts?.timeWindow || angle.timeWindow,
      page: opts?.page ?? 0,
      refreshSeed,
    });
    if (!opts?.bypassCache) {
      const cached = liveVideoSearchCache.get(cacheKey);
      if (cached && cached.value.length > 0) {
        return cached.value.slice(0, limit);
      }
    }

    const seenSet = new Set(
      (opts?.seenKeys || []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    );

    try {
      const effectiveQuery =
        refreshSeed > 0
          ? await generateRotatedDiscoveryQuery(cleanQuery, refreshSeed, angle.label)
          : cleanQuery;
      const ai = getGenAIClient();
      const resp = await ai.models.generateContent({
        model: TIER_3_UTILITY_MODEL,
        __aiTask: 'query-extract',
        contents: `Use Google Search with queries like \`site:tiktok.com/video ${effectiveQuery}\` and \`site:tiktok.com "${effectiveQuery}" ${angle.queryModifier}\` to find ${Math.max(limit + 6, 12)} real, currently public, high-performing TikTok video URLs (format https://www.tiktok.com/@username/video/NUMERIC_ID) that are SPECIFICALLY about "${effectiveQuery}". Prioritize breakout viral clips (${angle.label}).`,
        config: {
          tools: [{ googleSearch: {} }],
          temperature: refreshSeed > 0 ? 0.35 : 0.1,
        },
      } as any);

      const candidateUrls = new Set<string>();
      const textMatches =
        (resp.text || '').match(
          /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._-]+\/video\/\d{10,22}/gi
        ) || [];
      for (const u of textMatches) candidateUrls.add(u);

      const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const ttChunks = chunks
        .map((c) => ({ uri: c?.web?.uri || '', title: c?.web?.title || '' }))
        .filter((c) => c.uri && (c.title.toLowerCase().includes('tiktok') || c.uri.includes('tiktok.com')))
        .slice(0, 14);
      if (ttChunks.length > 0) {
        const resolved = await Promise.all(ttChunks.map((c) => resolveGroundingRedirectUrl(c.uri)));
        for (const u of resolved) {
          if (/tiktok\.com\/@[A-Za-z0-9._-]+\/video\/\d{10,22}/i.test(u)) {
            candidateUrls.add(u);
          }
        }
      }

      const verifiedList = await Promise.all(
        Array.from(candidateUrls)
          .slice(0, Math.max(limit * 2 + 4, 14))
          .map((u) => fetchRealTikTokVideoMetadata(u))
      );

      const seenIds = new Set<string>();
      const scored: Array<{ score: number; item: VerifiedPlayableVideo }> = [];
      for (const meta of verifiedList) {
        if (!meta || seenIds.has(meta.videoId)) continue;
        const canonicalKey = extractCanonicalVideoKey({
          videoId: meta.videoId,
          url: meta.canonicalUrl,
          platform: 'tiktok',
        });
        if (canonicalKey && seenSet.has(canonicalKey)) continue;
        seenIds.add(meta.videoId);
        const relevance = scoreSocialPostRelevance(meta, cleanQuery);
        if (relevance <= 0) continue;
        scored.push({
          score: relevance,
          item: {
            videoId: meta.videoId,
            title: meta.title,
            creatorHandle: meta.creatorHandle,
            authorName: meta.creatorName,
            sourceUrl: meta.canonicalUrl,
            thumbnailUrl: meta.thumbnailProxyUrl || meta.rawThumbnailUrl,
            platform: 'tiktok',
            durationLabel: meta.durationLabel || '0:30',
            ...(meta.statsLabel ? { viewsLabel: meta.statsLabel } : {}),
            ...(meta.caption ? { descriptionSnippet: meta.caption.slice(0, 260) } : {}),
            isShort: true,
          },
        });
      }

      scored.sort((a, b) => b.score - a.score);
      const out = scored.slice(0, limit).map((entry) => entry.item);

      if (out.length > 0) {
        liveVideoSearchCache.set(cacheKey, out, 8 * 60_000);
      }
      return out;
    } catch {
      return [];
    }
  }

  async function searchRealMultiPlatformVideos(
    params: MultiPlatformVideoSearchOptions
  ): Promise<VerifiedPlayableVideo[]> {
    const limit = Math.max(1, Math.min(12, params.limit ?? 6));
    const { outputPlatform } = resolvePlatformAndFormatFromHint(params.platformHint);
    const sharedOpts = {
      sortMode: params.sortMode,
      timeWindow: params.timeWindow,
      page: params.page,
      refreshSeed: params.refreshSeed,
      bypassCache: params.bypassCache,
      seenKeys: params.seenKeys,
    };

    // Strictly genuine per-platform search — NEVER disguise YouTube Shorts as Instagram or TikTok
    if (outputPlatform === 'instagram') {
      return searchRealInstagramReels(params.query, limit, sharedOpts);
    }
    if (outputPlatform === 'tiktok') {
      return searchRealTikTokVideos(params.query, limit, sharedOpts);
    }
    if (outputPlatform === 'youtube') {
      return searchLivePlayableVideos(params);
    }

    // Mixed All Videos: run real Instagram, YouTube Shorts, and TikTok discovery in parallel and interleave genuine items
    const perPlat = Math.max(3, Math.ceil(limit / 2));
    const [igList, ytList, ttList] = await Promise.all([
      searchRealInstagramReels(params.query, perPlat, sharedOpts),
      searchLivePlayableVideos({
        ...params,
        platformHint: 'YouTube Shorts (9:16 Vertical)',
        limit: perPlat,
      }),
      searchRealTikTokVideos(params.query, perPlat, sharedOpts),
    ]);
    const merged: VerifiedPlayableVideo[] = [];
    const maxLen = Math.max(igList.length, ytList.length, ttList.length);
    for (let i = 0; i < maxLen && merged.length < limit; i++) {
      if (igList[i] && merged.length < limit) merged.push(igList[i]);
      if (ytList[i] && merged.length < limit) merged.push(ytList[i]);
      if (ttList[i] && merged.length < limit) merged.push(ttList[i]);
    }
    return merged;
  }

  // /api/board/image-proxy and /api/board/video-proxy are mounted via src/routes/mediaProxyRoutes.ts

  // Live verified metadata + fresh proxied thumbnail & inline MP4 video URL for Instagram Reels/Posts/Profiles & TikTok
  app.get('/api/board/social-meta', async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json({ error: 'Provide a valid Instagram or TikTok URL.' });
      }
      const bypassCache = req.query.bypassCache === '1' || req.query.bypassCache === 'true';
      const lower = rawUrl.toLowerCase();
      if (lower.includes('instagram.com')) {
        const parsedPost = extractInstagramShortcodeFromUrl(rawUrl);
        if (parsedPost) {
          const { bucketUid } = await resolveEnrichmentBucket(req);
          const shouldEnrichNow = req.query.enrich === '1' || req.query.enrich === 'true';
          const [meta, enrichedRec] = await Promise.all([
            fetchRealInstagramPostMetadata(rawUrl, bypassCache),
            shouldEnrichNow
              ? enrichInstagramLinkImmediately({
                  bucketUid,
                  urlOrShortcode: rawUrl,
                  forceRefresh: bypassCache,
                }).catch(() => null)
              : readCachedInstagramMetric(bucketUid, parsedPost.shortcode).catch(() => null),
          ]);

          // Step 1 passive registration on view (NEVER triggers Bright Data per-card on page load)
          if (!shouldEnrichNow) {
            void ingestAndScheduleInstagramVideos({
              bucketUid,
              triggerEnrichment: false,
              items: [
                {
                  shortcode: parsedPost.shortcode,
                  url: meta?.canonicalUrl || rawUrl,
                  kind: parsedPost.kind,
                  username: meta?.creatorHandle?.replace(/^@+/, '') || '',
                  isVideo: meta ? Boolean(meta.isVideo) : parsedPost.kind === 'reel',
                  title: meta?.title || '',
                  caption: meta?.caption || '',
                  likeCount: meta?.likeCount || 0,
                  commentCount: meta?.commentCount || 0,
                  durationLabel: meta?.durationLabel || '',
                  thumbnailUrl: meta?.thumbnailProxyUrl || meta?.rawThumbnailUrl || '',
                  videoUrl: meta?.videoProxyUrl || '',
                },
              ],
            }).catch(() => {});
          }

          if (meta || enrichedRec) {
            const resolvedViews =
              typeof enrichedRec?.views === 'number' && enrichedRec.views > 0
                ? enrichedRec.views
                : null;
            const resolvedLikes = Math.max(meta?.likeCount || 0, enrichedRec?.likeCount || 0);
            const resolvedComments = Math.max(meta?.commentCount || 0, enrichedRec?.commentCount || 0);
            const fmtCompact = (n: number): string =>
              n >= 1_000_000
                ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
                : n >= 1_000
                  ? `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`
                  : `${n}`;
            const statParts: string[] = [];
            if (resolvedViews !== null) statParts.push(`${fmtCompact(resolvedViews)} views`);
            if (resolvedLikes > 0) statParts.push(`${fmtCompact(resolvedLikes)} likes`);
            if (resolvedComments > 0) statParts.push(`${fmtCompact(resolvedComments)} comments`);

            const rawThumb =
              meta?.rawThumbnailUrl ||
              (enrichedRec?.thumbnailUrl && /^https?:\/\//i.test(enrichedRec.thumbnailUrl)
                ? enrichedRec.thumbnailUrl
                : '');
            const thumbOut =
              meta?.thumbnailProxyUrl ||
              (rawThumb && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(rawThumb)
                ? `/api/board/image-proxy?url=${encodeURIComponent(rawThumb)}`
                : rawThumb);
            const rawVid =
              meta?.rawVideoUrl ||
              (enrichedRec?.videoUrl && /^https?:\/\//i.test(enrichedRec.videoUrl)
                ? enrichedRec.videoUrl
                : '');
            const videoOut =
              meta?.videoProxyUrl ||
              (rawVid && /^https:\/\/[^/]*(?:cdninstagram\.com|fbcdn\.net)\//i.test(rawVid)
                ? `/api/board/video-proxy?url=${encodeURIComponent(rawVid)}`
                : '');

            return res.json({
              platform: 'instagram',
              shortcode: parsedPost.shortcode,
              videoId: meta?.videoId || parsedPost.shortcode,
              canonicalUrl: meta?.canonicalUrl || enrichedRec?.url || rawUrl,
              creatorHandle:
                meta?.creatorHandle ||
                (enrichedRec?.username ? `@${enrichedRec.username}` : '@instagram'),
              title:
                (meta?.title && !meta.title.startsWith('Reel ') ? meta.title : enrichedRec?.title) ||
                meta?.title ||
                `Instagram Reel ${parsedPost.shortcode}`,
              caption: meta?.caption || enrichedRec?.caption || '',
              statsLabel: statParts.join(' · ') || meta?.statsLabel || '',
              publishedLabel: meta?.publishedLabel || enrichedRec?.publishedLabel || '',
              durationLabel: meta?.durationLabel || enrichedRec?.durationLabel || '',
              viewCount: resolvedViews,
              views_updated_at: enrichedRec?.views_updated_at || enrichedRec?.viewsFetchedAt || null,
              viewSource: enrichedRec?.viewSource || null,
              enrichmentStatus: enrichedRec?.enrichmentStatus || 'unavailable',
              likeCount: resolvedLikes,
              commentCount: resolvedComments,
              isVideo: meta ? Boolean(meta.isVideo) : Boolean(enrichedRec?.isVideo ?? parsedPost.kind === 'reel'),
              thumbnailUrl: thumbOut,
              videoUrl: videoOut,
            });
          }
          return res.status(404).json({ error: 'Instagram post unavailable or removed.' });
        }
        const shouldEnrichProfileNow = req.query.enrich === '1' || req.query.enrich === 'true';
        const profile = await fetchRealInstagramProfileWithBrightDataFallback(
          rawUrl,
          bypassCache,
          shouldEnrichProfileNow
        );
        if (profile) {
          return res.json({
            platform: 'instagram',
            kind: 'profile',
            username: profile.username,
            fullName: profile.fullName,
            canonicalUrl: profile.profileUrl,
            creatorHandle: `@${profile.username}`,
            followersCount: profile.followersCount,
            postsCount: profile.postsCount,
            thumbnailUrl: profile.profilePicProxyUrl || profile.recentPosts[0]?.thumbnailProxyUrl || '',
            recentPosts: profile.recentPosts,
          });
        }
        return res.status(404).json({ error: 'Could not read public Instagram metadata.' });
      }
      if (lower.includes('tiktok.com')) {
        const meta = await fetchRealTikTokVideoMetadata(rawUrl);
        if (!meta) return res.status(404).json({ error: 'Could not read public TikTok metadata.' });
        return res.json({
          platform: 'tiktok',
          videoId: meta.videoId,
          canonicalUrl: meta.canonicalUrl,
          creatorHandle: meta.creatorHandle,
          title: meta.title,
          caption: meta.caption,
          statsLabel: meta.statsLabel,
          durationLabel: meta.durationLabel,
          viewCount: meta.viewCount ?? null,
          thumbnailUrl: meta.thumbnailProxyUrl || meta.rawThumbnailUrl,
        });
      }
      return res.status(400).json({ error: 'Only instagram.com and tiktok.com URLs are supported.' });
    } catch {
      return res.status(502).json({ error: 'Failed to load social metadata.' });
    }
  });

  // Daily Instagram Pulse: pulls real live views, likes, comments & recent posts from the shared Instagram page,
  // compares against previous snapshot, analyzes the past week, and generates calendar reminders + MR Agent Board suggestions.
  app.post('/api/instagram/daily-pulse', async (req, res) => {
    try {
      const {
        instagramUrlOrHandle,
        previousSnapshot,
        brandName,
        brandNiche,
        brandVoiceSummary,
        creatorDnaContext,
        todayDateKey,
        activeBoardTitle,
        manualVerifiedViews,
        timelineWindow,
      } = req.body ?? {};
      const activeTimelineWindow = normalizePulseTimelineWindow(timelineWindow);
      const manualViewsMap: Record<string, number> =
        manualVerifiedViews && typeof manualVerifiedViews === 'object'
          ? (manualVerifiedViews as Record<string, number>)
          : {};
      const activeCreatorHandle =
        getRequestCreatorContext()?.aiContext?.creatorHandle?.replace(/^@+/, '') || '';
      const rawHandleInput =
        typeof instagramUrlOrHandle === 'string' && instagramUrlOrHandle.trim()
          ? instagramUrlOrHandle.trim()
          : activeCreatorHandle;
      const sanitizedHandle = sanitizeInstagramHandleInput(rawHandleInput);
      if (!sanitizedHandle.ok) {
        return res.status(400).json({
          code: 'INVALID_HANDLE',
          error: sanitizedHandle.error,
        });
      }
      const handleInput = sanitizedHandle.handle;
      const forceRefresh = Boolean(req.body?.forceRefresh || getActiveAiRouterContext().forceRefresh);
      const { bucketUid } = await resolveEnrichmentBucket(req);

      // Fast parallel ScrapeCreators path (profile + user/reels w/ play_count + user/posts)
      // — checks 6h Supabase/memory cache FIRST on non-forced syncs (0 ScrapeCreators calls),
      //   and never blocks on transcripts, MP4-to-R2 mirroring, or slow AI calibration.
      let profile: InstagramProfileData | null = null;
      let cacheHit = false;
      const usedFastRouterSync = isChannelPulseScrapeCreatorsAvailable();
      if (usedFastRouterSync) {
        try {
          const fast = await fetchChannelPulseFast(
            handleInput,
            {
              forceRefresh,
              maxItems: 30,
            },
            {
              cacheBucketUid: bucketUid,
            }
          );
          cacheHit = Boolean(fast.cacheHit);
          const nowIso = fast.fetchedAt || new Date().toISOString();
          profile = {
            username: fast.username,
            fullName: fast.fullName,
            profileUrl: fast.profileUrl,
            followersCount: fast.followersCount,
            postsCount: fast.postsCount,
            rawProfilePicUrl: fast.rawProfilePicUrl,
            profilePicProxyUrl: fast.rawProfilePicUrl
              ? buildInstagramImageProxyUrl(fast.rawProfilePicUrl) || fast.rawProfilePicUrl
              : '',
            fetchedAt: nowIso,
            partialWarnings: fast.partialWarnings,
            recentPosts: fast.recentPosts.map((rp) => {
              const hasViews = typeof rp.viewCount === 'number' && rp.viewCount > 0;
              return {
                shortcode: rp.shortcode,
                mediaId: rp.numericId,
                url: rp.url,
                isVideo: rp.isVideo,
                title: rp.title,
                caption: rp.caption,
                viewCount: hasViews ? rp.viewCount : null,
                viewSource: hasViews ? rp.viewSource : 'unavailable',
                views_updated_at: hasViews ? nowIso : null,
                viewsFetchedAt: hasViews ? nowIso : null,
                enrichmentStatus: hasViews ? 'enriched' : rp.isVideo ? 'pending' : 'unavailable',
                likeCount: rp.likeCount,
                commentCount: rp.commentCount,
                durationLabel: rp.durationLabel,
                takenAt: rp.takenAt,
                publishedLabel: rp.publishedLabel,
                rawThumbnailUrl: rp.rawThumbnailUrl,
                thumbnailProxyUrl: rp.rawThumbnailUrl
                  ? buildInstagramImageProxyUrl(rp.rawThumbnailUrl) || rp.rawThumbnailUrl
                  : '',
                videoProxyUrl: rp.rawVideoUrl
                  ? buildInstagramVideoProxyUrl(rp.rawVideoUrl) || ''
                  : '',
              };
            }),
          };
        } catch (syncErr) {
          if (syncErr instanceof ChannelPulseSyncError) {
            res.setHeader('X-Credits-Refunded', 'true');
            return res.status(syncErr.statusCode).json({
              code: syncErr.code,
              error: syncErr.message,
              refunded: true,
              refundNotice: 'No credits were charged.',
            });
          }
          throw syncErr;
        }
      } else {
        // Fallback only when ScrapeCreators keys are not configured
        profile = await fetchRealInstagramProfileWithBrightDataFallback(handleInput, true, true);
      }

      if (!profile) {
        res.setHeader('X-Credits-Refunded', 'true');
        return res.status(404).json({
          code: 'PROFILE_PRIVATE_OR_NOT_FOUND',
          error: `Could not read public Instagram profile data for "@${handleInput}". Verify the handle is public and try again.`,
          refunded: true,
          refundNotice: 'No credits were charged.',
        });
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const sevenDaysAgoSec = nowSec - 7 * 86400;

      const prevPostsMap = new Map<string, { viewCount?: number; likeCount?: number; commentCount?: number }>();
      if (previousSnapshot && Array.isArray(previousSnapshot.recentPosts)) {
        for (const pp of previousSnapshot.recentPosts) {
          if (pp && typeof pp.shortcode === 'string') {
            prevPostsMap.set(pp.shortcode, pp);
          }
        }
      }

      // Persist real view counts returned by ScrapeCreators / Bright Data in PARALLEL (never sequential await!)
      const postsWithRealViews = profile.recentPosts.filter(
        (p) =>
          (p.viewSource === 'scrapecreators_api' || p.viewSource === 'brightdata_api') &&
          typeof p.viewCount === 'number' &&
          p.viewCount > 0
      );
      if (postsWithRealViews.length > 0) {
        await Promise.allSettled(
          postsWithRealViews.map((p) =>
            cacheAuthoritativeInstagramViews({
              bucketUid,
              shortcode: p.shortcode,
              views: p.viewCount,
              viewSource: p.viewSource === 'scrapecreators_api' ? 'scrapecreators_api' : 'brightdata_api',
              baseInput: {
                shortcode: p.shortcode,
                url: p.url,
                kind: p.isVideo ? 'reel' : 'p',
                username: profile!.username,
                isVideo: p.isVideo,
                title: p.title,
                caption: p.caption,
                likeCount: p.likeCount,
                commentCount: p.commentCount,
                durationLabel: p.durationLabel,
                takenAt: p.takenAt,
                publishedLabel: p.publishedLabel,
                thumbnailUrl: p.thumbnailProxyUrl,
                videoUrl: p.videoProxyUrl,
              },
            })
          )
        );
      }

      // Schedule secondary Bright Data backfill ONLY for missing video views without blocking fast sync responses
      const ingestPayload = {
        bucketUid,
        profileUsername: profile.username,
        retryMissingViews: true,
        items: profile.recentPosts.map((p) => ({
          shortcode: p.shortcode,
          url: p.url,
          kind: (p.isVideo ? 'reel' : 'p') as 'reel' | 'p',
          username: profile!.username,
          isVideo: p.isVideo,
          title: p.title,
          caption: p.caption,
          likeCount: p.likeCount,
          commentCount: p.commentCount,
          durationLabel: p.durationLabel,
          takenAt: p.takenAt,
          publishedLabel: p.publishedLabel,
          thumbnailUrl: p.thumbnailProxyUrl,
          videoUrl: p.videoProxyUrl,
        })),
      };
      let cachedRecords: Awaited<ReturnType<typeof ingestAndScheduleInstagramVideos>>['records'] = [];
      let rawEnrichmentQueuedCount = 0;
      const missingVideoViewsCount = profile.recentPosts.filter(
        (p) => p.isVideo && !(typeof p.viewCount === 'number' && p.viewCount > 0)
      ).length;
      if (postsWithRealViews.length > 0) {
        if (missingVideoViewsCount > 0) {
          void ingestAndScheduleInstagramVideos(ingestPayload).catch(() => {});
        }
      } else if (usedFastRouterSync) {
        void ingestAndScheduleInstagramVideos(ingestPayload).catch(() => {});
      } else {
        const ingested = await ingestAndScheduleInstagramVideos(ingestPayload);
        cachedRecords = ingested.records;
        rawEnrichmentQueuedCount = ingested.queuedCount;
      }

      // Merge any additional cached historical Reels/Posts discovered for this creator (up to 30 newest-first)
      const extraCachedForUser = await readCachedInstagramPostsByUsername(bucketUid, profile.username, 30);
      const mergedProfilePosts: InstagramProfilePostSnapshot[] = [...profile.recentPosts];
      const seenProfileCodes = new Set(mergedProfilePosts.map((p) => p.shortcode));
      for (const rec of extraCachedForUser) {
        if (seenProfileCodes.has(rec.shortcode)) continue;
        seenProfileCodes.add(rec.shortcode);
        const rawThumb = rec.thumbnailUrl || '';
        const rawVid = rec.videoUrl || '';
        const resolvedTime = resolveAccurateInstagramPostTimestamp(
          rec.shortcode,
          rec.takenAt,
          rec.publishedLabel
        );
        mergedProfilePosts.push({
          shortcode: rec.shortcode,
          url: rec.url || `https://www.instagram.com/reel/${rec.shortcode}/`,
          isVideo: rec.isVideo !== false,
          title: rec.title || `Reel ${rec.shortcode}`,
          caption: rec.caption || '',
          viewCount: typeof rec.views === 'number' && rec.views > 0 ? rec.views : null,
          viewSource: rec.viewSource || 'unavailable',
          views_updated_at: rec.views_updated_at ?? rec.viewsFetchedAt ?? null,
          viewsFetchedAt: rec.viewsFetchedAt ?? rec.views_updated_at ?? null,
          enrichmentStatus: rec.enrichmentStatus || 'unavailable',
          likeCount: rec.likeCount || 0,
          commentCount: rec.commentCount || 0,
          durationLabel: rec.durationLabel || '0:30',
          takenAt: resolvedTime.takenAt,
          publishedLabel: resolvedTime.publishedLabel,
          rawThumbnailUrl: rawThumb,
          thumbnailProxyUrl: rawThumb.startsWith('/api/')
            ? rawThumb
            : buildInstagramImageProxyUrl(rawThumb) || rawThumb,
          videoProxyUrl: rawVid.startsWith('/api/')
            ? rawVid
            : buildInstagramVideoProxyUrl(rawVid) || rawVid,
        });
      }
      mergedProfilePosts.sort(
        (a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode)
      );
      const finalProfilePosts = mergedProfilePosts.slice(0, 30);

      // If fewer than 12 posts are synced and no batch discover ran yet in 24h, schedule one background 30-Reel discover job
      let enrichmentQueuedCount = rawEnrichmentQueuedCount;
      if (finalProfilePosts.length < 12 && enrichmentQueuedCount === 0 && activeTimelineWindow !== 'last5') {
        const triggeredHistory = scheduleUsernameReelsDiscoverIfStale({
          bucketUid,
          username: profile.username,
          numOfPosts: 30,
        });
        if (triggeredHistory) {
          enrichmentQueuedCount = 1;
        }
      }

      const cachedByShortcode = new Map([
        ...extraCachedForUser.map((r) => [r.shortcode, r] as const),
        ...cachedRecords.map((r) => [r.shortcode, r] as const),
      ]);

      // Optional official Instagram Graph API enrichment: when a Unified Login (EAA...) or
      // Instagram Login (IGAA...) access token is configured, request authoritative
      // `id,caption,permalink,shortcode,thumbnail_url,media_url,timestamp` metadata for matching Reels.
      const graphMetaByLowerCode = new Map<string, ParsedInstagramSinglePostMetadata>();
      try {
        const botConfig = await getInstagramBotConfig();
        const activeToken = (botConfig?.access_token || '').trim();
        if (activeToken) {
          const graphTarget = resolveInstagramGraphApiTarget({
            accessToken: activeToken,
            igAccountId: botConfig?.ig_account_id,
          });
          const mediaNode =
            graphTarget.apiMode === 'unified_login'
              ? encodeURIComponent(graphTarget.igAccountId)
              : 'me';
          const graphMediaUrl =
            `${graphTarget.baseUrl}/${mediaNode}/media` +
            `?fields=${encodeURIComponent(INSTAGRAM_GRAPH_MEDIA_FIELDS)}&limit=25` +
            `&access_token=${encodeURIComponent(activeToken)}`;
          const graphController = new AbortController();
          const graphTimer = setTimeout(() => graphController.abort(), 4000);
          try {
            const graphResp = await fetch(graphMediaUrl, {
              method: 'GET',
              headers: { Accept: 'application/json' },
              signal: graphController.signal,
            });
            if (graphResp.ok) {
              const graphJson = (await graphResp.json().catch(() => null)) as {
                data?: unknown[];
              } | null;
              const items = Array.isArray(graphJson?.data) ? graphJson.data : [];
              for (const rawItem of items) {
                const parsedGraph = parseInstagramGraphMediaItem(rawItem);
                if (parsedGraph?.shortcode) {
                  graphMetaByLowerCode.set(parsedGraph.shortcode.toLowerCase(), parsedGraph);
                }
              }
            }
          } finally {
            clearTimeout(graphTimer);
          }
        }
      } catch {
        // Non-blocking: fall back to Bright Data / embed metadata cleanly
      }

      const postsWithDeltas = finalProfilePosts.map((p) => {
        const prev = prevPostsMap.get(p.shortcode);
        const cached = cachedByShortcode.get(p.shortcode);
        const graphMeta = graphMetaByLowerCode.get(p.shortcode.toLowerCase());
        const manualVal = Number(manualViewsMap[p.shortcode] || 0);
        const cachedViews =
          cached && typeof cached.views === 'number' && cached.views > 0 ? cached.views : null;
        const directViews =
          typeof p.viewCount === 'number' && Number.isFinite(p.viewCount) && p.viewCount > 0
            ? Math.round(p.viewCount)
            : null;

        let resolvedViewCount: number | null = null;
        let viewSource:
          | 'scrapecreators_api'
          | 'brightdata_api'
          | 'apify_residential_proxy'
          | 'user_verified'
          | 'unavailable' = 'unavailable';

        if (Number.isFinite(manualVal) && manualVal > 0) {
          resolvedViewCount = Math.round(manualVal);
          viewSource = 'user_verified';
        } else if (directViews !== null && (cachedViews === null || directViews >= cachedViews)) {
          resolvedViewCount = directViews;
          viewSource =
            p.viewSource && p.viewSource !== 'unavailable' ? p.viewSource : 'scrapecreators_api';
        } else if (cachedViews !== null && cached?.viewSource) {
          resolvedViewCount = cachedViews;
          viewSource = cached.viewSource;
        } else if (directViews !== null) {
          resolvedViewCount = directViews;
          viewSource =
            p.viewSource && p.viewSource !== 'unavailable' ? p.viewSource : 'scrapecreators_api';
        }

        const prevViewCount =
          typeof prev?.viewCount === 'number' && prev.viewCount > 0 ? prev.viewCount : 0;

        // Preserve exact original-case shortcode & permalink (prefer official Graph API permalink/shortcode when matched)
        const exactShortcode = graphMeta?.shortcode || p.shortcode;
        const resolvedTime = resolveAccurateInstagramPostTimestamp(
          exactShortcode,
          graphMeta?.takenAt || p.takenAt,
          graphMeta?.publishedLabel || p.publishedLabel
        );
        const exactPermalink =
          graphMeta?.permalink ||
          getReelPermalink({
            shortcode: exactShortcode,
            url: p.url,
            isVideo: p.isVideo,
          });
        const resolvedCaption =
          (graphMeta?.caption && graphMeta.caption.length > (p.caption || '').length
            ? graphMeta.caption
            : p.caption || graphMeta?.caption || '');
        const resolvedThumb =
          p.thumbnailProxyUrl ||
          (graphMeta?.thumbnailUrl ? buildInstagramImageProxyUrl(graphMeta.thumbnailUrl) || graphMeta.thumbnailUrl : '');
        const resolvedMediaUrl =
          p.videoProxyUrl || graphMeta?.media_url || graphMeta?.videoUrl || '';
        const resolvedTimestamp =
          graphMeta?.timestamp ||
          (resolvedTime.takenAt > 0 ? new Date(resolvedTime.takenAt * 1000).toISOString() : undefined);

        return {
          ...(graphMeta?.id ? { id: graphMeta.id } : {}),
          shortcode: exactShortcode,
          url: exactPermalink,
          permalink: exactPermalink,
          isVideo: p.isVideo,
          title: p.title,
          caption: resolvedCaption,
          viewCount: resolvedViewCount,
          viewSource,
          views_updated_at: cached?.views_updated_at || cached?.viewsFetchedAt || null,
          viewsFetchedAt: cached?.viewsFetchedAt || cached?.views_updated_at || null,
          enrichmentStatus:
            resolvedViewCount !== null
              ? ('enriched' as const)
              : cached?.enrichmentStatus || 'unavailable',
          likeCount: p.likeCount || graphMeta?.likeCount || 0,
          commentCount: p.commentCount || graphMeta?.commentCount || 0,
          viewDelta:
            resolvedViewCount !== null && resolvedViewCount > 0
              ? computeSafeMetricDelta(resolvedViewCount, prevViewCount, true)
              : 0,
          likeDelta: computeSafeMetricDelta(p.likeCount, prev?.likeCount, false),
          commentDelta: computeSafeMetricDelta(p.commentCount, prev?.commentCount, false),
          durationLabel: p.durationLabel,
          takenAt: resolvedTime.takenAt,
          ...(resolvedTimestamp ? { timestamp: resolvedTimestamp } : {}),
          publishedLabel: resolvedTime.publishedLabel,
          isPastWeek: resolvedTime.takenAt > 0 && resolvedTime.takenAt >= sevenDaysAgoSec,
          thumbnailUrl: resolvedThumb,
          ...(graphMeta?.thumbnail_url || resolvedThumb
            ? { thumbnail_url: graphMeta?.thumbnail_url || resolvedThumb }
            : {}),
          videoUrl: resolvedMediaUrl,
          ...(graphMeta?.media_url || resolvedMediaUrl
            ? { media_url: graphMeta?.media_url || resolvedMediaUrl }
            : {}),
        };
      });
      const dedupedPostsWithDeltas = dedupePulseReels(postsWithDeltas);
      dedupedPostsWithDeltas.sort(
        (a, b) => (b.takenAt || 0) - (a.takenAt || 0) || a.shortcode.localeCompare(b.shortcode)
      );

      const windowedPosts = filterPulsePostsByTimeline(dedupedPostsWithDeltas, activeTimelineWindow);
      const aiScopedPosts = windowedPosts.length > 0 ? windowedPosts : dedupedPostsWithDeltas;
      const timelineLabelMap: Record<string, string> = {
        '7d': 'Last 7 Days',
        '30d': 'Last 30 Days',
        last5: 'Last 5 Videos',
        last10: 'Last 10 Videos',
        last25: 'Last 25 Videos',
        all: 'All Synced Posts',
      };
      const timelineDesc = timelineLabelMap[activeTimelineWindow] || 'Last 30 Days';

      const verifiedViewPosts = aiScopedPosts.filter(
        (p): p is typeof p & { viewCount: number } => typeof p.viewCount === 'number' && p.viewCount > 0
      );
      const totalViews: number | null =
        verifiedViewPosts.length > 0
          ? verifiedViewPosts.reduce((sum, p) => sum + p.viewCount, 0)
          : null;
      const avgViews = computeAverageViews(verifiedViewPosts.map((p) => p.viewCount));
      const medianViews = computeMedianViews(verifiedViewPosts.map((p) => p.viewCount), 3);
      const totalLikes = aiScopedPosts.reduce((sum, p) => sum + (p.likeCount || 0), 0);
      const totalComments = aiScopedPosts.reduce((sum, p) => sum + (p.commentCount || 0), 0);
      const safeEng = computeSafeAggregateEngagementRate(aiScopedPosts, profile.followersCount);
      const avgEngagementRate = safeEng.rate ?? 0;

      const followersDelta = computeSafeMetricDelta(profile.followersCount, previousSnapshot?.followersCount, false);
      const prevTotalViews =
        typeof previousSnapshot?.totalViews === 'number' && previousSnapshot.totalViews > 0
          ? previousSnapshot.totalViews
          : 0;
      const totalViewsDelta =
        totalViews !== null && totalViews > 0
          ? computeSafeMetricDelta(totalViews, prevTotalViews, true)
          : 0;
      const totalLikesDelta = computeSafeMetricDelta(totalLikes, previousSnapshot?.totalLikes, false);

      const dateBase =
        typeof todayDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayDateKey)
          ? todayDateKey
          : new Date().toISOString().slice(0, 10);

      const addDays = (base: string, offset: number): string => {
        const [y, m, d] = base.split('-').map(Number);
        const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + offset));
        return dt.toISOString().slice(0, 10);
      };

      const reelCount = aiScopedPosts.filter((p) => p.isVideo).length;
      const postSummaryLines = aiScopedPosts
        .map(
          (p, i) =>
            `${i + 1}. [${p.isVideo ? 'REEL' : 'PHOTO/CAROUSEL'} ${p.shortcode} · ${p.publishedLabel || 'recent'}${
              p.isPastWeek ? ' · PAST 7 DAYS' : ''
            }] ${
              typeof p.viewCount === 'number' && p.viewCount > 0
                ? `Verified Views: ${p.viewCount.toLocaleString()} (${p.viewDelta >= 0 ? '+' : ''}${p.viewDelta}), `
                : ''
            }Likes: ${p.likeCount.toLocaleString()} (${p.likeDelta >= 0 ? '+' : ''}${p.likeDelta}), Comments: ${p.commentCount}${
              p.isVideo ? `, Duration: ${p.durationLabel}` : ''
            }. Caption: "${(p.caption || p.title).slice(0, 180)}"`
        )
        .join('\n');

      const dnaObj =
        creatorDnaContext && typeof creatorDnaContext === 'object'
          ? (creatorDnaContext as Record<string, unknown>)
          : null;
      const cleanDnaStr = (v: unknown, max = 260): string =>
        typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
      const dnaPillars = Array.isArray(dnaObj?.contentPillars)
        ? dnaObj!.contentPillars
            .map((p) => cleanDnaStr(p, 60))
            .filter(Boolean)
            .slice(0, 6)
        : [];
      const dnaLines = [
        cleanDnaStr(dnaObj?.brandName || brandName, 80)
          ? `- Brand / Channel: ${cleanDnaStr(dnaObj?.brandName || brandName, 80)}`
          : '',
        cleanDnaStr(dnaObj?.niche || brandNiche, 140)
          ? `- Niche: ${cleanDnaStr(dnaObj?.niche || brandNiche, 140)}`
          : '',
        cleanDnaStr(dnaObj?.businessSummary, 300)
          ? `- Positioning / Business: ${cleanDnaStr(dnaObj?.businessSummary, 300)}`
          : '',
        cleanDnaStr(dnaObj?.offer, 240)
          ? `- Core Offer: ${cleanDnaStr(dnaObj?.offer, 240)}`
          : '',
        cleanDnaStr(dnaObj?.targetAudience, 240)
          ? `- Target Audience: ${cleanDnaStr(dnaObj?.targetAudience, 240)}`
          : '',
        cleanDnaStr(dnaObj?.voiceAndTone || brandVoiceSummary, 240)
          ? `- Voice & Tone: ${cleanDnaStr(dnaObj?.voiceAndTone || brandVoiceSummary, 240)}`
          : '',
        dnaPillars.length > 0 ? `- Content Pillars: ${dnaPillars.join(', ')}` : '',
      ].filter(Boolean);
      const creatorDnaBlock =
        dnaLines.length > 0
          ? `\nCREATOR DNA & BRAND POSITIONING (GROUND EVERY SUGGESTION IN THIS IDENTITY):\n${dnaLines.join('\n')}\n`
          : '';

      const rankedByPerf = [...aiScopedPosts].sort((a, b) => {
        const va = typeof a.viewCount === 'number' && a.viewCount > 0 ? a.viewCount : 0;
        const vb = typeof b.viewCount === 'number' && b.viewCount > 0 ? b.viewCount : 0;
        if (vb !== va) return vb - va;
        return (b.likeCount || 0) + (b.commentCount || 0) * 3 - ((a.likeCount || 0) + (a.commentCount || 0) * 3);
      });
      const topHighlightLines = rankedByPerf
        .slice(0, 3)
        .map(
          (p) =>
            `  * TOP: "${(p.customTitle || p.title || p.caption || p.shortcode).slice(0, 90)}" (${
              typeof p.viewCount === 'number' && p.viewCount > 0
                ? `${p.viewCount.toLocaleString()} views, `
                : ''
            }${p.likeCount.toLocaleString()} likes, ${p.commentCount} comments${p.durationLabel ? `, ${p.durationLabel}` : ''})`
        );
      const bottomHighlightLines =
        rankedByPerf.length >= 4
          ? rankedByPerf
              .slice(-2)
              .map(
                (p) =>
                  `  * UNDERPERFORMER: "${(p.customTitle || p.title || p.caption || p.shortcode).slice(0, 90)}" (${
                    typeof p.viewCount === 'number' && p.viewCount > 0
                      ? `${p.viewCount.toLocaleString()} views, `
                      : ''
                  }${p.likeCount.toLocaleString()} likes, ${p.commentCount} comments${p.durationLabel ? `, ${p.durationLabel}` : ''})`
              )
          : [];
      const topBottomBlock =
        topHighlightLines.length > 0
          ? `\nTOP VS. UNDERPERFORMING DEDUPLICATED REELS:\n${[...topHighlightLines, ...bottomHighlightLines].join('\n')}\n`
          : '';

      const pulseUiLang = getRequestUiLanguage(req);
      const pulseContentLang = cleanDnaStr(dnaObj?.contentOutputLanguage, 40) || null;
      const pulseLangDirective = buildAiLanguageDirective({
        uiLanguage: pulseUiLang,
        contentLanguage: pulseContentLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${pulseLangDirective}

You are the Daily Instagram Growth Strategist & Creative Director for ${
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : profile.fullName || `@${profile.username}`
      } (@${profile.username}, ${profile.fullName}).
TODAY: ${dateBase} (Tomorrow: ${addDays(dateBase, 1)}, +2d: ${addDays(dateBase, 2)}, +3d: ${addDays(dateBase, 3)}, +5d: ${addDays(dateBase, 5)}).
SELECTED ANALYSIS TIMELINE: ${timelineDesc} (${aiScopedPosts.length} unique deduplicated posts analyzed${windowedPosts.length === 0 ? ' — fallback to latest synced posts because 0 posts matched the narrow date window' : ''}).
ACTIVE STRATEGY BOARD: ${typeof activeBoardTitle === 'string' && activeBoardTitle.trim() ? activeBoardTitle.trim().slice(0, 80) : 'Creator Growth Board'}
${creatorDnaBlock}
OBSERVED LIVE ACCOUNT METRICS (${timelineDesc}):
- Handle: @${profile.username}
- Followers: ${profile.followersCount.toLocaleString()} (${followersDelta >= 0 ? '+' : ''}${followersDelta} since last check)
- Total Posts: ${profile.postsCount.toLocaleString()}
${totalViews !== null && totalViews > 0 ? `- ${timelineDesc} (${reelCount || aiScopedPosts.length} Reels) Verified Views: ${totalViews.toLocaleString()} across ${verifiedViewPosts.length} enriched Reels (${totalViewsDelta >= 0 ? '+' : ''}${totalViewsDelta} delta)\n` : ''}- ${timelineDesc} (${aiScopedPosts.length} Posts) Total Likes: ${totalLikes.toLocaleString()} (${totalLikesDelta >= 0 ? '+' : ''}${totalLikesDelta} delta)
- Total Comments: ${totalComments.toLocaleString()}
- Engagement Rate: ${avgEngagementRate}%
${topBottomBlock}
OBSERVED POSTS & REELS IN "${timelineDesc.toUpperCase()}":
${postSummaryLines || 'No public posts found.'}

STRICT OBSERVED-DATA-ONLY & CREATOR-SPECIFIC RULES (MANDATORY):
1. You may ONLY cite numbers and fields that explicitly exist in the fetched post data above (Followers, Verified Views when listed on a post, Likes, Comments, Duration, Engagement Rate, and Caption text).
2. You are STRICTLY FORBIDDEN from inventing retention rates, watch-time drop-off curves, swipe-away percentages, saves counts, shares counts, or unmeasured reach percentages.
3. NEVER write claims like "loses 80% of reach", "viewers abandon slow pacing", "drop-off at 0:04", or any unmeasured percentage that is not present in the observed data above.
4. Clearly frame strategic explanations of WHY a post earned higher/lower likes or views as data-backed hypotheses tied directly to the creator's real synced Reel titles and metrics above.
5. Every boardSuggestion and reminder MUST be tailored specifically to this creator's actual synced Reels, niche, audience, offer, and voice from CREATOR DNA above. NEVER output generic homepage copy, generic ad-copy templates, or unrelated marketing filler.

Analyze what performed best and worst across the ${timelineDesc} window (${aiScopedPosts.length} unique posts) using ONLY the observed metrics above, and generate:
1. executiveSummary: 2-3 clear sentences summarizing observed performance across ${timelineDesc} (citing only real observed numbers above) and a data-backed hypothesis for the biggest next-video opportunity.
2. weeklyPatterns: 3-4 sharp bullet takeaways grounded strictly in the observed metrics above (views when present, likes, comments, duration, caption hooks — zero invented retention or reach percentages).
3. reminders: Exactly 3 concrete scheduled production reminders for upcoming days (${dateBase} through ${addDays(dateBase, 5)}) with exact YYYY-MM-DD dateKey, category ("film" | "edit" | "script" | "post" | "task"), and priority ("important" | "normal"), referencing actual winning angles from this channel.
4. boardSuggestions: Exactly 4 ready-to-drop creative cards for the Strategy Board (each targeting "Inspiration" | "New Video Ideas" | "Hooks" | "Research & Brand Notes") with a punchy opening hook, actionable content, whyItWorks (framed as a hypothesis tied to observed post numbers), and 2-3 highlights.`;

      const voiceDna = getRequestVoiceDna();
      const voiceDnaVersion = voiceDna?.enabled
        ? `vdna:on:${voiceDna.version || 1}:${voiceDna.measuredWpm || 132}`
        : 'vdna:off';

      const buildFastDeterministicPulseAi = () => {
        const topPost = rankedByPerf[0];
        const topLabel = topPost
          ? `"${(topPost.title || topPost.caption || topPost.shortcode).slice(0, 64)}"`
          : 'your latest post';
        const topViewsText =
          topPost && typeof topPost.viewCount === 'number' && topPost.viewCount > 0
            ? `${topPost.viewCount.toLocaleString()} plays`
            : `${topPost?.likeCount?.toLocaleString() || '0'} likes`;
        const viewsLine =
          totalViews !== null && avgViews !== null
            ? `Synced ${verifiedViewPosts.length} Reels totaling ${totalViews.toLocaleString()} plays (${avgViews.toLocaleString()} avg${medianViews !== null ? `, ${medianViews.toLocaleString()} median` : ''}).`
            : `Synced ${aiScopedPosts.length} posts with ${totalLikes.toLocaleString()} likes and ${totalComments.toLocaleString()} comments.`;
        return {
          executiveSummary: `${viewsLine} Top observed performer in ${timelineDesc} is ${topLabel} at ${topViewsText}. Engagement rate: ${safeEng.rate !== null ? `${safeEng.rate}%` : 'unavailable (pending play counts)'}.`,
          weeklyPatterns: [
            `Top performer: ${topLabel} (${topViewsText}, ${topPost?.likeCount?.toLocaleString() || 0} likes, ${topPost?.commentCount || 0} comments).`,
            medianViews !== null
              ? `Channel baseline median is ${medianViews.toLocaleString()} plays across ${verifiedViewPosts.length} Reels with public Instagram play counts.`
              : `Tracking ${aiScopedPosts.length} posts across ${timelineDesc}; sync more Reels to establish a 3+ Reel median baseline.`,
            safeEng.anomalous
              ? `Note: One or more posts had likes exceeding reported plays; anomalous ratios were excluded from the engagement rate.`
              : `${PUBLIC_IG_PLAYS_NOTE}.`,
          ],
          reminders: [
            {
              dateKey: addDays(dateBase, 1),
              title: `Follow up on winning format from ${topLabel.slice(0, 38)}`,
              notes: `Film a sequel angle testing a tighter opening hook based on your top observed post (${topViewsText}).`,
              category: 'film',
              priority: 'important',
            },
            {
              dateKey: addDays(dateBase, 2),
              title: 'Draft 3 hook variations for next Reel',
              notes: `Benchmark opening line clarity against your ${timelineDesc} winners.`,
              category: 'script',
              priority: 'normal',
            },
            {
              dateKey: addDays(dateBase, 4),
              title: 'Review new Reel play counts after 48h',
              notes: `Compare plays against your ${medianViews !== null ? `${medianViews.toLocaleString()} median` : 'recent baseline'}.`,
              category: 'task',
              priority: 'normal',
            },
          ],
          boardSuggestions: [
            {
              title: 'Double Down on Top Outlier Angle',
              targetGroup: 'New Video Ideas',
              hook: topPost?.title ? `Revisit: ${topPost.title.slice(0, 72)}` : 'Test a fresh spin on your winning topic',
              content: `Repackage the core insight from ${topLabel} (${topViewsText}) with a tighter 3-second visual opener.`,
              whyItWorks: `Hypothesis: grounded in your highest observed post in ${timelineDesc}.`,
              highlights: [topViewsText, `${topPost?.likeCount || 0} likes`, `${topPost?.commentCount || 0} comments`],
            },
            {
              title: 'Stronger Line-1 Caption Hook',
              targetGroup: 'Hooks',
              hook: 'Lead with the exact result in the first 8 words.',
              content: `Test pairing your winning pacing length (${topPost?.durationLabel || '0:30'}) with a clearer first-line takeaway.`,
              whyItWorks: `Hypothesis: structured captions make your best hooks easier to replay and save.`,
              highlights: [`Duration ${topPost?.durationLabel || '0:30'}`, `${timelineDesc} benchmark`],
            },
          ],
        };
      };

      // NEVER block the Channel Pulse sync HTTP response on slow AI calibration!
      // Only run synchronous AI when explicitly requested (`includeAiAnalysis: true`).
      // Otherwise return fast metrics-grounded insights immediately and warm the AI cache in the background.
      const runAiPromise = () =>
        runWithPersistentAiCache({
          taskType: 'daily-pulse',
          normalizedInput: {
            username: profile.username,
            timelineWindow: activeTimelineWindow,
            uiLanguage: pulseUiLang,
            contentLanguage: pulseContentLang || '',
            followersCount: profile.followersCount,
            totalViews,
            totalLikes,
            totalComments,
            postSummaryLines,
            creatorDnaSignature: dnaLines.join('|'),
          },
          promptVersion: 'v3',
          voiceDnaVersion,
          ttlMs: 12 * 60 * 60 * 1000,
          forceRefresh,
          execute: async () => {
            const generated = await generateStructuredJson({
              prompt,
              task: 'daily-pulse',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  executiveSummary: { type: Type.STRING },
                  weeklyPatterns: { type: Type.ARRAY, items: { type: Type.STRING } },
                  reminders: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        dateKey: { type: Type.STRING },
                        title: { type: Type.STRING },
                        notes: { type: Type.STRING },
                        category: { type: Type.STRING },
                        priority: { type: Type.STRING },
                      },
                      required: ['dateKey', 'title', 'notes', 'category', 'priority'],
                    },
                  },
                  boardSuggestions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        targetGroup: { type: Type.STRING },
                        hook: { type: Type.STRING },
                        content: { type: Type.STRING },
                        whyItWorks: { type: Type.STRING },
                        highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ['title', 'targetGroup', 'hook', 'content', 'whyItWorks', 'highlights'],
                    },
                  },
                },
                required: ['executiveSummary', 'weeklyPatterns', 'reminders', 'boardSuggestions'],
              },
            });
            return { data: generated, modelUsed: TIER_2_CREATIVE_MODEL };
          },
        });

      let aiResult: any = buildFastDeterministicPulseAi();
      let aiPending = false;
      if (req.body?.includeAiAnalysis === true) {
        const cachedPulseAi = await runAiPromise();
        if (cachedPulseAi.cached) {
          recordAiRouterCacheHit({
            byokApiKey: getActiveAiRouterContext().byokApiKey,
            task: 'daily-pulse',
            modelUsed: cachedPulseAi.modelUsed,
          });
        }
        aiResult = cachedPulseAi.data;
      } else {
        aiPending = true;
        // Fire-and-forget warm-up so AI insights are cached without slowing Channel Sync
        void runAiPromise().catch(() => {});
      }

      const sanitizePulseHypothesisText = (raw: string): string => {
        return String(raw || '')
          .replace(
            /\b(?:loses?|lost|losing|drops?|dropping)\s+(?:up\s+to\s+|over\s+|nearly\s+|around\s+)?\d{1,3}%\s+of\s+(?:its\s+|your\s+|their\s+|potential\s+)?(?:reach|viewers|audience|retention|watch\s*time)\b/gi,
            'correlated with lower observed engagement'
          )
          .replace(
            /\b\d{1,3}%\s+(?:retention(?:\s+rate)?|watch[-\s]*time\s+drop[-\s]*off|reach\s+loss|viewer\s+drop[-\s]*off)\b/gi,
            'observed engagement variance'
          )
          .replace(
            /\bviewers\s+abandon\s+slow\s+pacing\b/gi,
            'hypothesis: tighter pacing may lift engagement'
          );
      };

      const validCats = new Set(['film', 'edit', 'script', 'post', 'task']);
      const reminders = (Array.isArray(aiResult?.reminders) ? aiResult.reminders : [])
        .slice(0, 4)
        .map((r: any, idx: number) => ({
          id: `ig-rem-${dateBase}-${idx + 1}`,
          dateKey:
            typeof r?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.dateKey)
              ? r.dateKey
              : addDays(dateBase, idx),
          title: String(r?.title || 'Follow up on Instagram performance').slice(0, 120),
          notes: sanitizePulseHypothesisText(String(r?.notes || '')).slice(0, 400),
          category: validCats.has(String(r?.category || '').toLowerCase())
            ? String(r.category).toLowerCase()
            : 'film',
          priority: String(r?.priority || '').toLowerCase() === 'important' ? 'important' : 'normal',
        }));

      const boardSuggestions = (Array.isArray(aiResult?.boardSuggestions) ? aiResult.boardSuggestions : [])
        .slice(0, 4)
        .map((s: any, idx: number) => ({
          id: `ig-sug-${dateBase}-${idx + 1}`,
          title: String(s?.title || `IG Creative Suggestion ${idx + 1}`).slice(0, 100),
          targetGroup: String(s?.targetGroup || 'New Video Ideas').slice(0, 60),
          hook: String(s?.hook || '').slice(0, 240),
          content: sanitizePulseHypothesisText(String(s?.content || '')).slice(0, 1200),
          whyItWorks: sanitizePulseHypothesisText(String(s?.whyItWorks || '')).slice(0, 320),
          highlights: Array.isArray(s?.highlights)
            ? s.highlights
                .map((h: any) => sanitizePulseHypothesisText(String(h)).slice(0, 160))
                .filter(Boolean)
                .slice(0, 4)
            : [],
        }));

      const snapshot = {
        dateKey: dateBase,
        syncedAt: new Date().toISOString(),
        username: profile.username,
        fullName: profile.fullName,
        profileUrl: profile.profileUrl,
        profilePicUrl: profile.profilePicProxyUrl,
        followersCount: profile.followersCount,
        postsCount: profile.postsCount,
        totalViews,
        avgViews,
        medianViews,
        totalLikes,
        totalComments,
        avgEngagementRate,
        engagementRateBasis: safeEng.basis,
        engagementAnomalous: safeEng.anomalous,
        viewCountSourceLabel: PUBLIC_IG_PLAYS_NOTE,
        ...(profile.partialWarnings?.length ? { partialWarnings: profile.partialWarnings } : {}),
        followersDelta,
        totalViewsDelta,
        totalLikesDelta,
        syncedTimelineWindow: activeTimelineWindow,
        recentPosts: dedupedPostsWithDeltas,
      };

      return res.json({
        snapshot,
        enrichmentQueuedCount,
        aiPending,
        cacheHit,
        analysis: {
          executiveSummary: sanitizePulseHypothesisText(String(aiResult?.executiveSummary || '')).slice(0, 900),
          weeklyPatterns: Array.isArray(aiResult?.weeklyPatterns)
            ? aiResult.weeklyPatterns
                .map((w: any) => sanitizePulseHypothesisText(String(w)).slice(0, 240))
                .filter(Boolean)
                .slice(0, 5)
            : [],
          reminders,
          boardSuggestions,
          analyzedTimelineWindow: activeTimelineWindow,
        },
        model: aiPending ? 'metrics-fast-path' : PRIMARY_MODEL,
      });
    } catch (err) {
      if (err instanceof ChannelPulseSyncError) {
        return res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          refunded: true,
          refundNotice: 'No credits were charged.',
        });
      }
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // Zero-Secret Real Instagram Reel Views Scanner (Screenshots of Reels Grid / Likes->Views modal, or pasted text)
  app.post('/api/instagram/import-views-scan', async (req, res) => {
    try {
      const { imageBase64, mimeType, rawText, knownPosts } = req.body ?? {};
      const cleanImageB64 =
        typeof imageBase64 === 'string'
          ? imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').replace(/\s+/g, '')
          : '';
      const cleanRawText = typeof rawText === 'string' ? rawText.trim().slice(0, 12000) : '';
      if (!cleanImageB64 && !cleanRawText) {
        return res.status(400).json({
          error: 'Upload an Instagram Reels/Insights/Likes screenshot or paste text with view counts.',
        });
      }
      if (cleanImageB64.length > 6_000_000) {
        return res.status(413).json({ error: 'Screenshot exceeds 4.5MB limit. Crop or resize and try again.' });
      }

      const postList = Array.isArray(knownPosts) ? knownPosts.slice(0, 18) : [];
      const postsContext = postList
        .map(
          (p: { shortcode?: string; title?: string; caption?: string; likeCount?: number }, idx: number) =>
            `${idx + 1}. shortcode=${String(p?.shortcode || '')} | likes=${Number(p?.likeCount || 0)} | title="${String(
              p?.title || ''
            ).slice(0, 80)}" | caption="${String(p?.caption || '').slice(0, 100)}"`
        )
        .join('\n');

      const viewsScanUiLang = getRequestUiLanguage(req);
      const viewsScanLangDirective = buildAiLanguageDirective({ uiLanguage: viewsScanUiLang, scope: 'chat_and_coaching' });
      const promptText = `${viewsScanLangDirective}
Extract exact Instagram Reel view/play counts from the user's screenshot or pasted text.
Supported screens:
A) An Instagram profile Reels tab (e.g. instagram.com/{username}/reels/) showing a grid of Reel thumbnails with a play icon + exact view count in the bottom-left corner of each tile (e.g. "372", "519", "1,431", "2,185", "58.2K") and often thumbnail title text overlaid on the video cover (e.g. "Unlock all your S-Log3 dynamic range").
   - Read tiles strictly left-to-right, top-to-bottom (row 1 left = gridIndex 0, row 1 next = 1, ..., row 2 left = etc.).
   - Put the visible thumbnail overlay text into coverText whenever readable.
B) An Instagram Reel's "Likes" modal or Insights screen showing both Likes and total Views/Plays (e.g. "12.4K views", "45,320 plays", "1.2M views").
Convert shorthand/comma numbers like "12.4K", "1.2M", "2,185" into exact integers (12400, 1200000, 2185).

KNOWN TRACKED POSTS ON USER'S ACCOUNT (newest-first order):
${postsContext || 'None provided — return whatever shortcode, coverText, gridIndex, caption title, or likeCount identifies each video.'}

Match each extracted view count to a known post shortcode whenever clear from caption/title/coverText/order/likeCount/URL, otherwise leave shortcode empty and fill coverText, matchedTitle, gridIndex, and/or likeCount.
Never invent numbers that do not appear in the screenshot or text.`;

      const ai = getGenAIClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (cleanImageB64) {
        parts.push({
          inlineData: {
            mimeType:
              typeof mimeType === 'string' && /^image\/(png|jpeg|jpg|webp)$/i.test(mimeType)
                ? mimeType.toLowerCase() === 'image/jpg'
                  ? 'image/jpeg'
                  : mimeType.toLowerCase()
                : 'image/png',
            data: cleanImageB64,
          },
        });
      }
      parts.push({
        text: cleanRawText ? `${promptText}\n\nPASTED TEXT:\n${cleanRawText}` : promptText,
      });

      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'director-vision',
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              entries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    shortcode: { type: Type.STRING },
                    matchedTitle: { type: Type.STRING },
                    coverText: { type: Type.STRING },
                    gridIndex: { type: Type.NUMBER },
                    likeCount: { type: Type.NUMBER },
                    viewCount: { type: Type.NUMBER },
                  },
                  required: ['viewCount'],
                },
              },
            },
            required: ['entries'],
          },
        },
      } as any);

      const parsed = extractJsonBlockFromText((response.text ?? '').trim());
      const entries = (Array.isArray(parsed?.entries) ? parsed.entries : [])
        .map((e: Record<string, unknown>) => ({
          shortcode: typeof e?.shortcode === 'string' ? e.shortcode.trim() : '',
          matchedTitle: typeof e?.matchedTitle === 'string' ? e.matchedTitle.trim().slice(0, 120) : '',
          coverText: typeof e?.coverText === 'string' ? e.coverText.trim().slice(0, 120) : '',
          gridIndex:
            typeof e?.gridIndex === 'number' && Number.isFinite(e.gridIndex) && e.gridIndex >= 0
              ? Math.round(e.gridIndex)
              : undefined,
          likeCount: typeof e?.likeCount === 'number' && Number.isFinite(e.likeCount) ? Math.round(e.likeCount) : undefined,
          viewCount: typeof e?.viewCount === 'number' && Number.isFinite(e.viewCount) ? Math.round(e.viewCount) : 0,
        }))
        .filter((e: { viewCount: number }) => e.viewCount > 0);

      return res.json({ entries, model: getTrackedModelUsed(response, TIER_1_HEAVY_MODEL) });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // Multimodal Video Frame Analyzer for manually uploaded & heavily compressed board videos
  app.post('/api/board/analyze-uploaded-video', async (req, res) => {
    try {
      const {
        fileName,
        durationSec,
        width,
        height,
        originalBytes,
        compressedBytes,
        compressionMode,
        frames,
        userNotes,
        brandName,
      } = req.body ?? {};

      const frameList = Array.isArray(frames) ? frames.slice(0, 10) : [];
      const imageParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
      const timestampLabels: string[] = [];

      for (const fr of frameList) {
        const dataUrl = typeof fr?.dataUrl === 'string' ? fr.dataUrl : '';
        const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
        if (!match) continue;
        const cleanB64 = match[2].replace(/\s+/g, '');
        if (cleanB64.length < 100 || cleanB64.length > 1_200_000) continue;
        imageParts.push({
          inlineData: {
            mimeType: match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase(),
            data: cleanB64,
          },
        });
        const ts = typeof fr?.timestampSec === 'number' && Number.isFinite(fr.timestampSec) ? fr.timestampSec : 0;
        timestampLabels.push(formatSecondsClock(ts));
      }

      if (imageParts.length === 0) {
        return res.status(400).json({ error: 'Provide at least 1 compressed video frame for visual AI analysis.' });
      }

      const safeName = typeof fileName === 'string' && fileName.trim() ? fileName.trim().slice(0, 120) : 'Uploaded Video';
      const durLabel = formatSecondsClock(Number(durationSec) || 15);
      const origMb = ((Number(originalBytes) || 0) / (1024 * 1024)).toFixed(2);
      const compMb = ((Number(compressedBytes) || 0) / (1024 * 1024)).toFixed(2);

      const uploadedVidUiLang = getRequestUiLanguage(req);
      const uploadedVidLangDirective = buildAiLanguageDirective({
        uiLanguage: uploadedVidUiLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${uploadedVidLangDirective}

You are a cinematic video analyst and creative director for ${
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax'
      }.
I uploaded a video ("${safeName}", duration ${durLabel}, ${width || '?'}x${height || '?'}, compressed ${origMb}MB -> ${compMb}MB via ${
        compressionMode || 'auto-compress'
      }).
Attached are ${imageParts.length} chronological keyframes sampled across the full video at timestamps: ${timestampLabels.join(', ')}.
${typeof userNotes === 'string' && userNotes.trim() ? `Creator notes: ${userNotes.trim().slice(0, 1200)}` : ''}

Look closely at EVERY attached frame in sequence so you understand the entire visual story, subject, lighting, camera angle, transitions, on-screen text, pacing, and hook.
Respond ONLY with a valid JSON object inside a \`\`\`json code fence:
{
  "title": "Descriptive 4-9 word card title based on what is actually in the video",
  "summary": "3-4 sentences describing exactly what happens from start to finish, including visual composition, lighting, subjects, and any on-screen text.",
  "shotBreakdown": ["0:00 - exact visual description of frame/beat 1", "0:04 - beat 2", "..."],
  "highlights": ["Concrete creative/visual takeaway 1", "Takeaway 2", "Takeaway 3"],
  "whyItWorks": "1-2 sentences on the visual hook, framing, pacing, or emotional retention mechanic",
  "remakeIdeas": ["Concrete adaptation angle for MR 1", "Angle 2"]
}`;

      const ai = getGenAIClient();
      const response = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'video-analyze',
        contents: [
          {
            role: 'user',
            parts: [...imageParts, { text: prompt }],
          },
        ],
      } as any);

      const rawText = (response.text || '').trim();
      let parsed: Record<string, any> | null = null;
      const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const candidate = fenced ? fenced[1].trim() : rawText;
      try {
        const start = candidate.indexOf('{');
        const end = candidate.lastIndexOf('}');
        if (start >= 0 && end > start) {
          parsed = JSON.parse(candidate.slice(start, end + 1));
        }
      } catch {
        parsed = null;
      }

      return res.json({
        title: (typeof parsed?.title === 'string' && parsed.title.trim()) || safeName.replace(/\.[^.]+$/, ''),
        summary:
          (typeof parsed?.summary === 'string' && parsed.summary.trim()) ||
          rawText.slice(0, 1000) ||
          `Compressed video analyzed across ${imageParts.length} chronological keyframes.`,
        shotBreakdown: Array.isArray(parsed?.shotBreakdown)
          ? parsed.shotBreakdown.map((s: any) => String(s)).filter(Boolean).slice(0, 10)
          : [],
        highlights: Array.isArray(parsed?.highlights)
          ? parsed.highlights.map((h: any) => String(h)).filter(Boolean).slice(0, 5)
          : [],
        whyItWorks: typeof parsed?.whyItWorks === 'string' ? parsed.whyItWorks : '',
        remakeIdeas: Array.isArray(parsed?.remakeIdeas)
          ? parsed.remakeIdeas.map((r: any) => String(r)).filter(Boolean).slice(0, 3)
          : [],
        framesAnalyzed: imageParts.length,
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-11. Contextual AI Next-Step Advisor for Guided New Boards
  app.post('/api/board/suggest-next-step', async (req, res) => {
    try {
      const {
        boardTitle,
        existingGroups,
        cardSnippets,
        brandName,
        brandNiche,
        brandVoiceSummary,
      } = (req.body ?? {}) as {
        boardTitle?: string;
        existingGroups?: string[];
        cardSnippets?: Array<{ title?: string; content?: string; kind?: string }>;
        brandName?: string;
        brandNiche?: string;
        brandVoiceSummary?: string;
      };

      const safeTitle = typeof boardTitle === 'string' && boardTitle.trim() ? boardTitle.trim().slice(0, 120) : 'Untitled Board';
      const safeGroups = Array.isArray(existingGroups)
        ? existingGroups.map((g) => String(g).trim()).filter(Boolean).slice(0, 12)
        : [];
      const safeCards = Array.isArray(cardSnippets)
        ? cardSnippets
            .slice(0, 16)
            .map((c, idx) => `[Card ${idx + 1} · ${c.kind || 'note'}] ${String(c.title || 'Untitled').slice(0, 80)}: ${String(c.content || '').slice(0, 380)}`)
            .join('\n')
        : 'No cards written yet.';
      const nextNum = safeGroups.length + 1;

      const ai = getGenAIClient();
      const activeCreator = getActiveCreatorLabel();
      const nextStepUiLang = getRequestUiLanguage(req);
      const nextStepLangDirective = buildAiLanguageDirective({
        uiLanguage: nextStepUiLang,
        scope: 'all_fields',
      });
      const prompt = `${nextStepLangDirective}

You are a Creative Strategist advising a creator inside their MR Agent Board "${safeTitle}".
Brand: ${String(brandName || activeCreator.handle || 'MR').slice(0, 80)} (${String(brandNiche || activeCreator.niche).slice(0, 120)})
Brand Voice: ${String(brandVoiceSummary || '').slice(0, 400)}

EXISTING GROUPS ON THIS BOARD:
${safeGroups.length > 0 ? safeGroups.map((g, i) => `${i + 1}. ${g}`).join('\n') : 'None'}

WHAT THE CREATOR HAS WRITTEN SO FAR:
${safeCards}

Analyze what the creator actually wrote above and recommend the SINGLE MOST VALUABLE next information group they should add next so MR Agent Chat has the exact missing context needed to craft an extraordinary piece of content for THIS specific idea (do NOT duplicate any existing group).
Examples of great tailored steps depending on the idea:
- If they dropped a product/brand shoot idea → "Shot List & Sensory Proof" or "Buyer Objections & Desire Angles"
- If they dropped a personal story or hot take → "My Voice & Contrarian Stance" or "Proof Receipts & Behind-the-Scenes"
- If they have Inspiration + Business but no voice/creator benchmarks → "My Voice & Content Style" or "Creators & Visual Inspiration"
- If they have Voice + Creators → "New Video Ideas & Angles" or "Expert Brain · Viral Hooks & Structure"

Return STRICT JSON ONLY:
{
  "groupTitle": "Step ${nextNum} · <Concise 2-5 word group title tailored to their written idea>",
  "groupSubtitle": "<1 crisp sentence explaining what to drop inside this group>",
  "icon": "<single relevant emoji like 🎯, 🎙️, 🎬, ⚡, 🧠, 🔥>",
  "accentColor": "<hex color: #2BB3C0 or #EC4899 or #10B981 or #6366F1 or #F28C28>",
  "rationale": "<2 concise sentences referencing what they wrote on the board and explaining why this exact next piece of information will unlock much stronger scripts/outputs>",
  "starterCards": [
    {
      "title": "<Actionable card 1 title specific to their idea>",
      "content": "<Specific prompt/checklist/fill-in template tailored directly to their idea>",
      "highlights": ["<bullet 1>", "<bullet 2>", "<bullet 3>"]
    },
    {
      "title": "<Actionable card 2 title specific to their idea>",
      "content": "<Specific prompt/checklist/fill-in template tailored directly to their idea>",
      "highlights": ["<bullet 1>", "<bullet 2>"]
    }
  ]
}`;

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'director-tool',
        contents: prompt,
      } as any);

      const rawText = (response.text || '').trim();
      const parsed = extractJsonBlockFromText(rawText) as Record<string, any> | null;
      const cardsRaw = Array.isArray(parsed?.starterCards) ? parsed.starterCards : [];
      const starterCards = cardsRaw
        .slice(0, 2)
        .map((c: any, idx: number) => ({
          title: typeof c?.title === 'string' && c.title.trim() ? c.title.trim().slice(0, 110) : `Tailored Context Card ${idx + 1}`,
          content: typeof c?.content === 'string' && c.content.trim() ? c.content.trim().slice(0, 1200) : 'Add your specific notes for this angle here.',
          highlights: Array.isArray(c?.highlights)
            ? c.highlights.map((h: any) => String(h).trim()).filter(Boolean).slice(0, 4)
            : [],
        }));

      const fallbackCards =
        starterCards.length > 0
          ? starterCards
          : [
              {
                title: 'Specific Angle & Proof Notes',
                content: 'Write 2–3 raw specifics, visual moments, or proof points tied directly to your board idea.',
                highlights: ['Exact tension or before/after', 'Visual moment for 0–3s hook'],
              },
            ];

      const rawColor = typeof parsed?.accentColor === 'string' ? parsed.accentColor.trim() : '#2BB3C0';
      const safeColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#2BB3C0';

      return res.json({
        suggestion: {
          stepKey: `ai-custom-step-${Date.now()}`,
          stepNumber: nextNum,
          icon: typeof parsed?.icon === 'string' && parsed.icon.trim() ? parsed.icon.trim().slice(0, 4) : '🎯',
          groupTitle:
            typeof parsed?.groupTitle === 'string' && parsed.groupTitle.trim()
              ? parsed.groupTitle.trim().slice(0, 90)
              : `Step ${nextNum} · Deepen Your Core Angle`,
          groupSubtitle:
            typeof parsed?.groupSubtitle === 'string' && parsed.groupSubtitle.trim()
              ? parsed.groupSubtitle.trim().slice(0, 160)
              : 'Tailored context suggested from your current board ideas',
          accentColor: safeColor,
          rationale:
            typeof parsed?.rationale === 'string' && parsed.rationale.trim()
              ? parsed.rationale.trim().slice(0, 420)
              : 'Based on what you wrote so far, adding this focused context will help MR AI Chat craft sharper hooks and tighter storytelling.',
          starterCards: fallbackCards,
        },
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  async function searchLivePlayableVideos(params: MultiPlatformVideoSearchOptions): Promise<VerifiedPlayableVideo[]> {
    const limit = Math.max(1, Math.min(12, params.limit ?? 6));
    const baseQuery = (params.query || 'trending creative videos').trim().slice(0, 160);
    const { formatMode } = resolvePlatformAndFormatFromHint(params.platformHint);
    const refreshSeed = Math.max(0, Math.floor(params.refreshSeed ?? 0));
    const angle = getRotatedDiscoveryAngle(refreshSeed, params.sortMode);
    const timeWindow = params.timeWindow || angle.timeWindow;
    const formatBoost =
      params.formatStyle &&
      params.formatStyle !== 'All Formats' &&
      !params.formatStyle.toLowerCase().includes('any')
        ? ` ${params.formatStyle.split('/')[0].trim()}`
        : '';

    const cacheKey = buildRadarCacheKey({
      query: `${baseQuery}${formatBoost}`,
      platform: 'youtube',
      formatStyle: formatMode,
      sortMode: angle.sortMode,
      timeWindow,
      page: params.page ?? 0,
      refreshSeed,
    });
    if (!params.bypassCache) {
      const cached = liveVideoSearchCache.get(cacheKey);
      if (cached && cached.value.length > 0) {
        return cached.value.slice(0, limit);
      }
    }

    const seenSet = new Set(
      (params.seenKeys || []).map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    );

    const fetchCandidates = async (searchTerms: string, extraParams = '') => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerms)}${extraParams}`,
          {
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              'Accept-Language': 'en-US,en;q=0.9',
            },
          }
        );
        if (!resp.ok) return [];
        const html = await resp.text();
        return parseYouTubeSearchCandidates(html, Math.max(limit * 3 + 6, 22), formatMode);
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const effectiveBase =
        refreshSeed > 0
          ? await generateRotatedDiscoveryQuery(baseQuery, refreshSeed, angle.label)
          : baseQuery;
      const primaryTerms = `${effectiveBase}${formatBoost}${formatMode === 'vertical-short' ? ' shorts' : ''}`
        .replace(/\s+/g, ' ')
        .trim();
      const spParam = resolveYouTubeSpParam(
        angle.sortMode,
        timeWindow,
        formatMode === 'vertical-short' ? 'shorts' : 'mixed'
      );

      let candidateEntries = await fetchCandidates(primaryTerms, spParam ? `&sp=${spParam}` : '');

      // Exclude already-seen videos early so fallback fetch can replenish fresh results
      const filterUnseen = (items: typeof candidateEntries) =>
        items.filter((c) => {
          const k = extractCanonicalVideoKey({ videoId: c.videoId, platform: 'youtube' });
          return !k || !seenSet.has(k);
        });
      candidateEntries = filterUnseen(candidateEntries);

      // Fallback rotated query if primary search yielded few unseen candidates
      if (candidateEntries.length < limit) {
        const extra = await fetchCandidates(
          `${baseQuery} ${angle.queryModifier}${formatMode === 'vertical-short' ? ' #shorts' : ''}`,
          formatMode === 'vertical-short' ? '&sp=EgQQARgB' : '&sp=CAMSAhAB'
        );
        const seenIds = new Set(candidateEntries.map((c) => c.videoId));
        for (const item of filterUnseen(extra)) {
          if (!seenIds.has(item.videoId)) {
            seenIds.add(item.videoId);
            candidateEntries.push(item);
          }
        }
      }
      if (candidateEntries.length === 0) return [];

      // Hard guard: in vertical-short mode, NEVER allow > 65s long-form videos
      if (formatMode === 'vertical-short') {
        candidateEntries = candidateEntries.filter((c) => {
          const sec = c.durationSeconds ?? parseDurationToSeconds(c.durationLabel);
          if (sec !== undefined && sec > 65) return false;
          return Boolean(c.isShort || (sec !== undefined && sec <= 65));
        });
      }

      // Sort by highest real view counts before oEmbed verification so viral winners surface first
      candidateEntries.sort(
        (a, b) => parseCompactViewCount(b.viewsLabel) - parseCompactViewCount(a.viewsLabel)
      );

      const verified = await Promise.all(
        candidateEntries.slice(0, 16).map((entry) =>
          verifyYouTubeVideoOembed(entry.videoId, {
            ...entry,
            isShort: formatMode === 'vertical-short' ? true : entry.isShort,
          })
        )
      );
      const valid = verified
        .filter((v): v is VerifiedPlayableVideo => Boolean(v))
        .slice(0, limit);

      if (valid.length > 0) {
        liveVideoSearchCache.set(cacheKey, valid, 5 * 60_000);
      }
      return valid;
    } catch {
      return [];
    }
  }

  // 22b-7. Resolve a playable inline video embed for legacy saved non-YouTube cards
  app.get('/api/board/resolve-playable', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 160) : '';
      const modeHint = typeof req.query.mode === 'string' ? req.query.mode.slice(0, 40) : 'All Videos';
      if (!q || q.length < 3) {
        return res.status(400).json({ error: 'Provide a video title query.' });
      }
      const cacheKey = buildCompactCacheKey([q.toLowerCase(), modeHint.toLowerCase()]);
      const cached = resolvePlayableCache.get(cacheKey);
      if (cached) {
        return res.json({ ...cached.value, cached: true });
      }
      let found = await searchLivePlayableVideos({
        query: q,
        platformHint: modeHint,
        limit: 1,
      });
      if (found.length === 0 && modeHint !== 'All Videos') {
        found = await searchLivePlayableVideos({ query: q, platformHint: 'All Videos', limit: 1 });
      }
      if (found.length === 0) {
        return res.status(404).json({ error: 'No matching playable video found.' });
      }
      const top = found[0];
      const result = {
        videoId: top.videoId,
        sourceUrl: top.sourceUrl,
        thumbnailUrl: top.thumbnailUrl,
        durationLabel: top.durationLabel,
        isShort: top.isShort,
      };
      resolvePlayableCache.set(cacheKey, result, 15 * 60_000);
      return res.json(result);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  // 22b-7a. Real-Time AI Search Co-Pilot (Analyzes what user types as they type — e.g. "perfumes" — returns smart angles & video ideas)
  app.post('/api/board/search-suggestions', async (req, res) => {
    try {
      const { query, brandName, brandVoiceSummary } = req.body ?? {};
      const safeQuery = typeof query === 'string' ? query.trim().slice(0, 180) : '';
      if (safeQuery.length < 2) {
        return res.json({
          understoodIntent: '',
          refinedQueries: [],
          videoIdeas: [],
        });
      }

      const safeBrand =
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 60) : 'YouTuMax';
      const safeVoice =
        typeof brandVoiceSummary === 'string' && brandVoiceSummary.trim()
          ? brandVoiceSummary.trim().slice(0, 400)
          : 'engaging, clear, visual storytelling';

      const searchSugUiLang = getRequestUiLanguage(req);
      const searchSugLangDirective = buildAiLanguageDirective({
        uiLanguage: searchSugUiLang,
        scope: 'chat_and_coaching',
      });
      const cacheKey = buildCompactCacheKey([searchSugUiLang, safeQuery.toLowerCase(), safeBrand.toLowerCase()]);
      const cached = searchSuggestionsCache.get(cacheKey);
      if (cached) {
        return res.json({ ...cached.value, cached: true });
      }

      const prompt = `${searchSugLangDirective}

A creator for "${safeBrand}" (voice: ${safeVoice}) is typing this live video search query:
"${safeQuery}"

Analyze what they are looking for on ANY topic (products like perfumes, lifestyle, tutorials, commercials, vlogs, etc.) and immediately return:
1. understoodIntent: 1 crisp plain-language sentence (max 150 chars) explaining what kind of videos and creative angles fit their search.
2. refinedQueries: 4 distinct, clickable video search phrases (3-7 words each) that uncover high-performing visual formats for "${safeQuery}" (e.g., commercial product b-roll, honest reviews/rankings, storytelling, behind-the-scenes).
3. videoIdeas: 3 ready-to-make video concepts inspired by "${safeQuery}" for "${safeBrand}": each with title (max 65 chars), hook (first 3s opening line/visual, max 110 chars), and visualAngle (how to film it, max 110 chars).`;

      const structured = await generateStructuredJson({
        prompt,
        task: 'director-tool',
        reasoningLevel: 'LOW',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            understoodIntent: { type: Type.STRING },
            refinedQueries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            videoIdeas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  hook: { type: Type.STRING },
                  visualAngle: { type: Type.STRING },
                },
                required: ['title', 'hook', 'visualAngle'],
              },
            },
          },
          required: ['understoodIntent', 'refinedQueries', 'videoIdeas'],
        },
      });

      const payload = {
        understoodIntent: String(structured?.understoodIntent || `Exploring real video formats, visual hooks, and storytelling for "${safeQuery}".`).slice(0, 200),
        refinedQueries: Array.isArray(structured?.refinedQueries)
          ? structured.refinedQueries.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
          : [],
        videoIdeas: Array.isArray(structured?.videoIdeas)
          ? structured.videoIdeas.slice(0, 3).map((idea: unknown) => {
              const obj = (idea && typeof idea === 'object' ? idea : {}) as Record<string, unknown>;
              return {
                title: String(obj.title || `${safeQuery} Spotlight`).slice(0, 90),
                hook: String(obj.hook || '').slice(0, 150),
                visualAngle: String(obj.visualAngle || '').slice(0, 150),
              };
            })
          : [],
      };

      searchSuggestionsCache.set(cacheKey, payload, 3 * 60_000);
      return res.json(payload);
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message, understoodIntent: '', refinedQueries: [], videoIdeas: [] });
    }
  });

  // 22b-7b. Real-Time Live Playable Video Feed (Anti-Repeat Seen Exclusion + Angle Rotation + Viral Relevance Gate)
  const handleLiveVideosFeed = async (req: express.Request, res: express.Response) => {
    try {
      const src = req.method === 'POST' ? (req.body ?? {}) : (req.query ?? {});
      const q =
        typeof src.q === 'string' && src.q.trim()
          ? src.q.trim().slice(0, 160)
          : 'trending visual storytelling commercials';
      const platformHint =
        typeof src.platform === 'string'
          ? src.platform.slice(0, 60)
          : 'Instagram Reels (9:16 Vertical)';
      const formatStyle =
        typeof src.format === 'string' ? src.format.slice(0, 60) : 'All Formats';
      const brandId =
        typeof src.brandId === 'string' && src.brandId.trim()
          ? src.brandId.trim().slice(0, 80)
          : 'brand-ottercrew';
      const refreshSeed = Math.max(0, Number(src.refreshSeed) || 0);
      const page = Math.max(0, Number(src.page) || 0);
      const bypassCache =
        src.bypassCache === true || src.bypassCache === '1' || src.bypassCache === 'true';
      const rawSort = typeof src.sortMode === 'string' ? src.sortMode : '';
      const sortMode: RadarSortMode | undefined =
        rawSort === 'breakout-outliers' ||
        rawSort === 'most-viewed-30d' ||
        rawSort === 'trending-7d' ||
        rawSort === 'high-retention'
          ? rawSort
          : undefined;
      const rawWindow = typeof src.timeWindow === 'string' ? src.timeWindow : '';
      const timeWindow: RadarTimeWindow | undefined =
        rawWindow === '7d' || rawWindow === '30d' || rawWindow === '90d' || rawWindow === 'all'
          ? rawWindow
          : undefined;
      const seenKeys: string[] = Array.isArray(src.seenKeys)
        ? src.seenKeys.map((k: unknown) => String(k || '').trim()).filter(Boolean).slice(-500)
        : typeof src.seenKeys === 'string' && src.seenKeys.trim()
          ? src.seenKeys.split(',').map((k: string) => k.trim()).filter(Boolean).slice(-120)
          : [];

      const activeAngle = getRotatedDiscoveryAngle(refreshSeed, sortMode);
      const { formatMode, outputPlatform } = resolvePlatformAndFormatFromHint(platformHint);
      const rawLive = await searchRealMultiPlatformVideos({
        query: q,
        platformHint,
        formatStyle,
        limit: 10,
        sortMode: activeAngle.sortMode,
        timeWindow: timeWindow || activeAngle.timeWindow,
        page,
        refreshSeed,
        bypassCache,
        seenKeys,
      });

      // Apply Viral Traction + Tier 3 AI Relevance Gate (hard-drop < 7, exclude seenKeys)
      const gated = await scoreAndFilterVideosWithTier3Ai({
        candidates: rawLive,
        topic: q,
        formatHint: `${platformHint} ${formatStyle}`,
        seenKeys,
        minRelevanceScore: 7,
        minPassingCount: 1,
        limit: 6,
      });
      const live = gated.videos;

      const { bucketUid } = await resolveEnrichmentBucket(req);
      const igLiveItems = live.filter((item) => item.platform === 'instagram');
      const cachedByShortcode = new Map<string, { views: number | null }>();
      const instagramPendingCodes: string[] = [];
      if (igLiveItems.length > 0) {
        const { records } = await ingestAndScheduleInstagramVideos({
          bucketUid,
          triggerEnrichment: true,
          retryMissingViews: true,
          items: igLiveItems.map((item) => ({
            shortcode: item.videoId,
            url: item.sourceUrl,
            kind: 'reel',
            username: item.creatorHandle.replace(/^@+/, ''),
            isVideo: true,
            title: item.title,
            caption: item.descriptionSnippet || '',
            durationLabel: item.durationLabel || '0:30',
            thumbnailUrl: item.thumbnailUrl,
          })),
        }).catch(() => ({
          records: [] as Array<{ shortcode: string; views: number | null; enrichmentStatus?: string }>,
        }));
        for (const rec of records) {
          cachedByShortcode.set(rec.shortcode, { views: rec.views });
          if (rec.enrichmentStatus === 'pending' && (rec.views === null || rec.views <= 0)) {
            instagramPendingCodes.push(rec.shortcode);
          }
        }
      }

      const nowIso = new Date().toISOString();
      const videos = live.map((item, idx) => {
        const cachedMetric = item.platform === 'instagram' ? cachedByShortcode.get(item.videoId) : undefined;
        const cachedViews =
          cachedMetric && typeof cachedMetric.views === 'number' && cachedMetric.views > 0
            ? cachedMetric.views
            : null;
        const viewsStr = cachedViews !== null ? `${formatCompactSocialCount(cachedViews)} views` : '';
        const combinedViewsLabel = viewsStr || item.viewsLabel || '';
        const compactMetrics = formatMonochromeVideoMetrics({
          viewCount: cachedViews ?? undefined,
          viewsLabel: combinedViewsLabel,
          durationLabel: item.durationLabel,
        });
        const metaParts = [combinedViewsLabel, item.publishedLabel, item.durationLabel].filter(Boolean);
        const snippet = item.descriptionSnippet || '';
        const effectivePlatform = item.platform;
        const platformFormatLabel =
          effectivePlatform === 'instagram'
            ? '9:16 Instagram Reel'
            : effectivePlatform === 'tiktok'
              ? '9:16 TikTok'
              : item.isShort || formatMode === 'vertical-short'
                ? '9:16 YouTube Short'
                : 'Topic Deep-Dive';
        return {
          id: `live-${effectivePlatform}-${item.videoId}-${idx + 1}`,
          brandId,
          title: item.title,
          creatorHandle: item.creatorHandle,
          platform: effectivePlatform,
          sourceUrl: item.sourceUrl,
          thumbnailUrl: item.thumbnailUrl,
          durationLabel: item.durationLabel || (item.isShort ? '0:45' : '3:20'),
          ...(combinedViewsLabel ? { viewsLabel: combinedViewsLabel } : {}),
          metricsLabel: compactMetrics,
          niche: q,
          formatStyle:
            formatStyle && formatStyle !== 'All Formats'
              ? formatStyle
              : platformFormatLabel,
          openingHook: snippet
            ? snippet.slice(0, 240)
            : `Covers "${item.title}" by ${item.creatorHandle} for ${q}.`,
          visualFormula:
            compactMetrics ||
            (metaParts.length > 0
              ? metaParts.join(' · ')
              : `Real ${effectivePlatform} reference matching "${q}".`),
          whyItTrends:
            metaParts.length > 0
              ? `${activeAngle.label} (${metaParts.join(' · ')}) matching "${q}".`
              : `High-relevance ${effectivePlatform} match for "${q}".`,
          voiceFitReason: `Matches your ${effectivePlatform} search for "${q}" — click Auto-Scout for a full remake breakdown.`,
          remakeBlueprint: `Study the opening framing and key points in "${item.title}", save it to your Vault, or send it to an Agent Board.`,
          tags: [
            'live-feed',
            effectivePlatform,
            ...(item.isShort ? ['vertical', effectivePlatform === 'instagram' ? 'reels' : effectivePlatform === 'tiktok' ? 'tiktok' : 'shorts'] : []),
          ],
          origin: 'ai-scout' as const,
          createdAt: nowIso,
        };
      });

      return res.json({
        videos,
        liveCount: videos.length,
        formatMode,
        platform: outputPlatform,
        discoveryAngle: activeAngle.label,
        droppedSeenCount: gated.droppedSeenCount,
        droppedRelevanceCount: gated.droppedRelevanceCount,
        instagramPendingCodes,
      });
    } catch (err) {
      const { status, message } = formatErrorMessage(err);
      return res.status(status).json({ error: message, videos: [] });
    }
  };
  app.get('/api/board/live-videos', handleLiveVideosFeed);
  app.post('/api/board/live-videos', handleLiveVideosFeed);

  // 22b-8. Autonomous AI Niche Reference Video Scout (Anti-Repeat + Viral Relevance Gate + Brand Voice DNA Breakdown)
  app.post('/api/board/scout-videos', async (req, res) => {
    try {
      const {
        niche,
        platform,
        formatStyle,
        brandName,
        brandVoiceBlock,
        brandId,
        sortMode,
        timeWindow,
        page,
        refreshSeed,
        bypassCache,
        seenKeys,
      } = req.body ?? {};

      const safeBrand =
        typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax';
      const safeNiche =
        typeof niche === 'string' && niche.trim()
          ? niche.trim().slice(0, 220)
          : 'creative visual storytelling';
      const safePlatform =
        typeof platform === 'string' && platform.trim()
          ? platform.trim().slice(0, 60)
          : 'Instagram Reels (9:16 Vertical)';
      const safeFormat =
        typeof formatStyle === 'string' && formatStyle.trim() && formatStyle !== 'All Formats'
          ? formatStyle.trim().slice(0, 60)
          : 'Any engaging format';
      const safeVoice =
        typeof brandVoiceBlock === 'string' && brandVoiceBlock.trim()
          ? brandVoiceBlock.trim().slice(0, 2600)
          : `Brand: ${safeBrand} — engaging, clear, visual-first storytelling voice.`;
      const safeSeenKeys: string[] = Array.isArray(seenKeys)
        ? seenKeys.map((k: unknown) => String(k || '').trim()).filter(Boolean).slice(-500)
        : [];
      const safeRefreshSeed = Math.max(0, Number(refreshSeed) || 0);
      const activeAngle = getRotatedDiscoveryAngle(
        safeRefreshSeed,
        typeof sortMode === 'string' ? (sortMode as RadarSortMode) : undefined
      );

      const { formatMode, outputPlatform } = resolvePlatformAndFormatFromHint(safePlatform);

      // Step 1: Fetch REAL, LIVE, verified unseen videos with dynamic rotation
      const rawLiveVerified = await searchRealMultiPlatformVideos({
        query: safeNiche,
        platformHint: safePlatform,
        formatStyle: safeFormat,
        limit: 10,
        sortMode: activeAngle.sortMode,
        timeWindow: (typeof timeWindow === 'string' ? (timeWindow as RadarTimeWindow) : undefined) || activeAngle.timeWindow,
        page: Math.max(0, Number(page) || 0),
        refreshSeed: safeRefreshSeed,
        bypassCache: Boolean(bypassCache),
        seenKeys: safeSeenKeys,
      });

      const gatedScout = await scoreAndFilterVideosWithTier3Ai({
        candidates: rawLiveVerified,
        topic: safeNiche,
        formatHint: `${safePlatform} ${safeFormat}`,
        seenKeys: safeSeenKeys,
        minRelevanceScore: 7,
        minPassingCount: 1,
        limit: 6,
      });
      const liveVerifiedVideos = gatedScout.videos;

      const nowIso = new Date().toISOString();
      const safeBrandId = typeof brandId === 'string' && brandId ? brandId : 'brand-ottercrew';

      if (liveVerifiedVideos.length > 0) {
        const videoListDigest = liveVerifiedVideos
          .map(
            (v, idx) =>
              `${idx + 1}. [videoId=${v.videoId}] "${v.title}" by ${v.creatorHandle}${v.durationLabel ? ` (${v.durationLabel})` : ''}${v.viewsLabel ? ` [${v.viewsLabel}]` : ''}${v.descriptionSnippet ? ` — Summary: "${v.descriptionSnippet}"` : ''}`
          )
          .join('\n');

        const scoutUiLang = getRequestUiLanguage(req);
        const scoutLangDirective = buildAiLanguageDirective({
          uiLanguage: scoutUiLang,
          scope: 'chat_and_coaching',
        });
        const analysisPrompt = `${scoutLangDirective}

You are an Autonomous Viral Video Strategist for ${safeBrand}.
Below are ${liveVerifiedVideos.length} REAL, LIVE trending reference videos discovered right now for the topic "${safeNiche}" (platform focus: ${safePlatform}, format: ${safeFormat}):

${videoListDigest}

ACTIVE BRAND VOICE DNA FOR ${safeBrand}:
${safeVoice}

For EACH of the ${liveVerifiedVideos.length} videos above (keep exact order and videoId!), write a sharp, concise 1-sentence-per-field creator teardown tailored to ${safeBrand}:
- formatStyle: pick one of ["Visual Proof / Before-After", "Cinematic Storytelling", "BTS & Gear Breakdown", "Contrarian Hook", "Micro-Documentary", "Editing & Sound Craft"]
- durationLabel: realistic duration like "0:32"
- openingHook: concrete 0-3s visual + spoken hook pattern to study (max 150 chars)
- visualFormula: framing, lighting, cut cadence, and b-roll transitions (max 150 chars)
- whyItTrends: why viewers save, replay, and share this format (max 130 chars)
- voiceFitReason: explicitly how it fits ${safeBrand}'s Brand Voice DNA (max 130 chars)
- remakeBlueprint: step-by-step original shoot plan (0:00, 0:04, 0:15, CTA) for ${safeBrand} (max 180 chars)
- tags: 3 short lowercase tags.`;

        let analyzedItems: Array<Record<string, unknown>> = [];
        try {
          const structured = await generateStructuredJson({
            prompt: analysisPrompt,
            task: 'director-tool',
            reasoningLevel: 'LOW',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                videos: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      videoId: { type: Type.STRING },
                      durationLabel: { type: Type.STRING },
                      formatStyle: { type: Type.STRING },
                      openingHook: { type: Type.STRING },
                      visualFormula: { type: Type.STRING },
                      whyItTrends: { type: Type.STRING },
                      voiceFitReason: { type: Type.STRING },
                      remakeBlueprint: { type: Type.STRING },
                      tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: [
                      'videoId',
                      'formatStyle',
                      'openingHook',
                      'visualFormula',
                      'whyItTrends',
                      'voiceFitReason',
                      'remakeBlueprint',
                    ],
                  },
                },
              },
              required: ['videos'],
            },
          });
          if (Array.isArray(structured?.videos)) {
            analyzedItems = structured.videos as Array<Record<string, unknown>>;
          }
        } catch (aiErr) {
          const rawErrMsg = extractLiveErrorMessage(aiErr, '');
          if (
            rawErrMsg.includes('429') ||
            rawErrMsg.includes('RESOURCE_EXHAUSTED') ||
            rawErrMsg.includes('403') ||
            rawErrMsg.includes('PERMISSION_DENIED') ||
            rawErrMsg.includes('API_KEY_INVALID')
          ) {
            throw aiErr;
          }
          // Non-quota AI hiccup: still return the real playable videos with clean baseline copy
        }

        const { bucketUid } = await resolveEnrichmentBucket(req);
        const igScoutItems = liveVerifiedVideos.filter((v) => v.platform === 'instagram');
        const scoutCachedViews = new Map<string, number>();
        const instagramPendingCodes: string[] = [];
        if (igScoutItems.length > 0) {
          const { records } = await ingestAndScheduleInstagramVideos({
            bucketUid,
            retryMissingViews: true,
            items: igScoutItems.map((v) => ({
              shortcode: v.videoId,
              url: v.sourceUrl,
              kind: 'reel',
              username: v.creatorHandle.replace(/^@+/, ''),
              isVideo: true,
              title: v.title,
              caption: v.descriptionSnippet || '',
              durationLabel: v.durationLabel || '0:30',
              thumbnailUrl: v.thumbnailUrl,
            })),
          }).catch(() => ({
            records: [] as Array<{ shortcode: string; views: number | null; enrichmentStatus?: string }>,
          }));
          for (const rec of records) {
            if (typeof rec.views === 'number' && rec.views > 0) {
              scoutCachedViews.set(rec.shortcode, rec.views);
            } else if (rec.enrichmentStatus === 'pending') {
              instagramPendingCodes.push(rec.shortcode);
            }
          }
        }

        const mergedVideos = liveVerifiedVideos.map((liveVid, idx) => {
          const aiRec =
            analyzedItems.find((item) => String(item.videoId || '') === liveVid.videoId) ||
            analyzedItems[idx] ||
            {};
          const rawFrames = Array.isArray(aiRec.shotFrames) ? aiRec.shotFrames : [];
          const shotFrames = rawFrames
            .slice(0, 6)
            .map((f: unknown, fIdx: number) => {
              const frame = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
              return {
                timestamp: String(frame.timestamp || ['0:00', '0:04', '0:15', 'CTA'][fIdx % 4]).slice(0, 20),
                shotType: String(frame.shotType || 'Medium Shot').slice(0, 48),
                visualDescription: String(frame.visualDescription || '').slice(0, 240),
                onScreenText: String(frame.onScreenText || '').slice(0, 80),
                lightingCue: String(frame.lightingCue || '').slice(0, 120),
                colorMood: /^#[0-9a-fA-F]{6}$/.test(String(frame.colorMood || ''))
                  ? String(frame.colorMood)
                  : ['#F28C28', '#2BB3C0', '#6366F1', '#10B981'][fIdx % 4],
              };
            })
            .filter((f) => Boolean(f.visualDescription || f.onScreenText));

          const rawTags = Array.isArray(aiRec.tags)
            ? aiRec.tags.map((t) => String(t).slice(0, 32)).filter(Boolean)
            : [];

          const effectivePlatform = liveVid.platform;
          const cachedViewCount =
            effectivePlatform === 'instagram' ? scoutCachedViews.get(liveVid.videoId) : undefined;
          const viewsPrefix =
            typeof cachedViewCount === 'number' && cachedViewCount > 0
              ? `${formatCompactSocialCount(cachedViewCount)} views`
              : '';
          const combinedViewsLabel = [viewsPrefix, liveVid.viewsLabel].filter(Boolean).join(' · ');

          return {
            id: `scout-${effectivePlatform}-${liveVid.videoId}-${Date.now().toString(36).slice(-4)}`,
            brandId: safeBrandId,
            title: liveVid.title,
            creatorHandle: liveVid.creatorHandle,
            platform: effectivePlatform,
            sourceUrl: liveVid.sourceUrl,
            thumbnailUrl: liveVid.thumbnailUrl,
            ...(combinedViewsLabel ? { viewsLabel: combinedViewsLabel } : {}),
            durationLabel: String(
              liveVid.durationLabel || aiRec.durationLabel || (formatMode === 'vertical-short' ? '0:42' : '3:15')
            ).slice(0, 16),
            niche: safeNiche.slice(0, 140),
            formatStyle: String(
              aiRec.formatStyle || (formatMode === 'vertical-short' ? '9:16 Vertical Reel' : 'Cinematic Storytelling')
            ).slice(0, 64),
            openingHook: String(
              aiRec.openingHook ||
                `Play "${liveVid.title}" inline to study the first 3 seconds of visual movement and spoken tension.`
            ).slice(0, 360),
            visualFormula: String(
              aiRec.visualFormula ||
                'Direct visual demonstration paired with tight shot changes and high-contrast lighting.'
            ).slice(0, 360),
            whyItTrends: String(
              aiRec.whyItTrends ||
                'High-utility visual craft breakdown that viewers save and replay to copy the technique.'
            ).slice(0, 360),
            voiceFitReason: String(
              aiRec.voiceFitReason ||
                `Fits ${safeBrand}'s practical, visual-first storytelling style in the ${safeNiche} niche.`
            ).slice(0, 360),
            remakeBlueprint: String(
              aiRec.remakeBlueprint ||
                `0:00 Open with the finished visual payoff -> 0:04 Show your own solo BTS setup -> 0:15 Teach the 1 core framing or lighting adjustment -> CTA: Invite viewers to save for their next shoot.`
            ).slice(0, 520),
            ...(shotFrames.length > 0 ? { shotFrames } : {}),
            tags: Array.from(
              new Set([
                'ai-scout',
                'playable',
                effectivePlatform,
                ...(formatMode === 'vertical-short' ? ['vertical', effectivePlatform === 'instagram' ? 'reels' : effectivePlatform === 'tiktok' ? 'tiktok' : 'shorts'] : []),
                ...rawTags,
              ])
            ).slice(0, 8),
            origin: 'ai-scout' as const,
            createdAt: nowIso,
          };
        });

        return res.json({
          videos: mergedVideos,
          citations: liveVerifiedVideos.map((v) => ({
            uri: v.sourceUrl,
            title: `${v.title} (${v.creatorHandle})`,
          })),
          model: PRIMARY_MODEL,
          formatMode,
          platform: outputPlatform,
          instagramPendingCodes,
        });
      }

      // Fallback path if live YouTube search returned 0 candidates: Google Search grounded Gemini scout
      const ai = getGenAIClient();
      const scoutFallbackUiLang = getRequestUiLanguage(req);
      const scoutFallbackLangDirective = buildAiLanguageDirective({
        uiLanguage: scoutFallbackUiLang,
        scope: 'chat_and_coaching',
      });
      const prompt = `${scoutFallbackLangDirective}

You are an Autonomous Viral Video Scout for ${safeBrand}.
Use Google Search to actively discover 6 trending, real reference videos right now on YouTube Shorts / ${safePlatform} in the "${safeNiche}" niche (format focus: ${safeFormat}) that specifically match ${safeBrand}'s Brand Voice DNA below.

ACTIVE BRAND VOICE DNA:
${safeVoice}

Prioritize specific individual watchable YouTube / Shorts / Reel URLs so the user can watch them directly on the site.
Respond ONLY with a valid JSON object inside a \`\`\`json code fence:
{
  "videos": [
    {
      "title": "Specific Reference Video Title (max 95 chars)",
      "creatorHandle": "@real_creator_handle",
      "platform": "youtube | instagram | tiktok",
      "sourceUrl": "Specific watchable video URL from search results",
      "durationLabel": "0:32",
      "niche": "${safeNiche.replace(/"/g, '')}",
      "formatStyle": "Visual Proof / Before-After | Cinematic Storytelling | BTS & Gear Breakdown | Contrarian Hook | Micro-Documentary | Editing & Sound Craft",
      "openingHook": "Exact 0-3 second visual + spoken hook",
      "visualFormula": "Shot rhythm, framing, transitions, lighting, and pacing breakdown",
      "whyItTrends": "Why this reference video earns high saves, shares, and watch time",
      "voiceFitReason": "Explicitly why this video fits ${safeBrand}'s voice, tone, and audience",
      "remakeBlueprint": "Step-by-step original remake idea (0:00, 0:04, 0:15, CTA) tailored for ${safeBrand} to film",
      "shotFrames": [
        {
          "timestamp": "0:00",
          "shotType": "Close-Up / Split Wipe / POV",
          "visualDescription": "What the viewer sees on screen during this beat",
          "onScreenText": "SHORT BOLD HOOK TEXT",
          "lightingCue": "45-deg window key + moody background falloff",
          "colorMood": "#F28C28"
        }
      ],
      "tags": ["youtube", "cinematic", "ai-scout"]
    }
  ]
}`;

      const response = await ai.models.generateContent({
        model: TIER_2_CREATIVE_MODEL,
        __aiTask: 'director-tool',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      } as any);
      const parsed = extractJsonBlockFromText((response.text ?? '').trim());
      const groundingChunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const citations = groundingChunks
        .map((chunk: { web?: { uri?: string; title?: string } }) => ({
          uri: chunk.web?.uri || '',
          title: chunk.web?.title || '',
        }))
        .filter((c: { uri: string }) => Boolean(c.uri))
        .slice(0, 10);

      const rawVideos = Array.isArray(parsed?.videos) ? parsed.videos : [];
      const fallbackIgBatchInputs: Array<{
        shortcode: string;
        url: string;
        kind: 'reel' | 'p';
        username: string;
        isVideo: boolean;
        title: string;
        caption: string;
        likeCount: number;
        commentCount: number;
        durationLabel: string;
        thumbnailUrl: string;
        videoUrl: string;
      }> = [];
      const resolvedFallbackVideos = await Promise.all(
        rawVideos.slice(0, 6).map(async (item: unknown, idx: number) => {
          const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const rawCandidateUrl =
            typeof rec.sourceUrl === 'string' && rec.sourceUrl.startsWith('http')
              ? rec.sourceUrl
              : citations[idx]?.uri || '';
          const candidateUrl = rawCandidateUrl
            ? await resolveGroundingRedirectUrl(rawCandidateUrl)
            : '';
          if (/grounding-api-redirect/i.test(candidateUrl)) {
            return null;
          }
          if (/instagram\.com/i.test(candidateUrl)) {
            // Never accept bare profile links or unavailable 404 Reels
            const igParsed = extractInstagramShortcodeFromUrl(candidateUrl);
            if (!igParsed) {
              return null;
            }
            const verifiedIg = await fetchRealInstagramPostMetadata(candidateUrl);
            if (!verifiedIg) {
              return null;
            }
            fallbackIgBatchInputs.push({
              shortcode: igParsed.shortcode,
              url: verifiedIg.canonicalUrl,
              kind: igParsed.kind,
              username: verifiedIg.creatorHandle.replace(/^@+/, ''),
              isVideo: Boolean(verifiedIg.isVideo),
              title: verifiedIg.title,
              caption: verifiedIg.caption,
              likeCount: verifiedIg.likeCount || 0,
              commentCount: verifiedIg.commentCount || 0,
              durationLabel: verifiedIg.durationLabel || '0:30',
              thumbnailUrl: verifiedIg.thumbnailProxyUrl || verifiedIg.rawThumbnailUrl,
              videoUrl: verifiedIg.videoProxyUrl || '',
            });
            return {
              id: `scout-instagram-${verifiedIg.videoId}-${idx + 1}`,
              _igShortcode: igParsed.shortcode,
              _igBaseStatsLabel: verifiedIg.statsLabel,
              brandId: safeBrandId,
              title: String(verifiedIg.title || rec.title || `Instagram Reel ${idx + 1}`).slice(0, 140),
              creatorHandle: verifiedIg.creatorHandle || String(rec.creatorHandle || '@creator').slice(0, 60),
              platform: 'instagram' as const,
              sourceUrl: verifiedIg.canonicalUrl,
              thumbnailUrl: verifiedIg.thumbnailProxyUrl || verifiedIg.rawThumbnailUrl || undefined,
              ...(verifiedIg.statsLabel ? { viewsLabel: verifiedIg.statsLabel } : {}),
              durationLabel: verifiedIg.durationLabel || String(rec.durationLabel || '0:30').slice(0, 16),
              niche: String(rec.niche || safeNiche).slice(0, 140),
              formatStyle: String(rec.formatStyle || '9:16 Vertical Reel').slice(0, 64),
              openingHook: String(rec.openingHook || '').slice(0, 360),
              visualFormula: String(rec.visualFormula || '').slice(0, 360),
              whyItTrends: String(rec.whyItTrends || '').slice(0, 360),
              voiceFitReason: String(rec.voiceFitReason || '').slice(0, 360),
              remakeBlueprint: String(rec.remakeBlueprint || '').slice(0, 520),
              tags: ['ai-scout', 'instagram'],
              origin: 'ai-scout' as const,
              createdAt: nowIso,
            };
          }
          const resolvedMedia = candidateUrl
            ? await resolvePublicVideoUrlAndPoster(candidateUrl)
            : { resolvedUrl: '', thumbnailUrl: undefined };
          if (/instagram\.com/i.test(resolvedMedia.resolvedUrl || '')) {
            return null;
          }
          const platRaw = String(rec.platform || 'youtube').toLowerCase();
          const normalizedPlat =
            platRaw === 'youtube' || platRaw === 'tiktok' ? platRaw : 'youtube';
          return {
            id: `scout-${Date.now()}-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`,
            brandId: safeBrandId,
            title: String(rec.title || `Trending Reference ${idx + 1}`).slice(0, 140),
            creatorHandle: String(rec.creatorHandle || '@creator').slice(0, 60),
            platform: normalizedPlat,
            sourceUrl: resolvedMedia.resolvedUrl || '',
            ...(resolvedMedia.thumbnailUrl ? { thumbnailUrl: resolvedMedia.thumbnailUrl } : {}),
            durationLabel: String(rec.durationLabel || '0:30').slice(0, 16),
            niche: String(rec.niche || safeNiche).slice(0, 140),
            formatStyle: String(rec.formatStyle || 'Cinematic Storytelling').slice(0, 64),
            openingHook: String(rec.openingHook || '').slice(0, 360),
            visualFormula: String(rec.visualFormula || '').slice(0, 360),
            whyItTrends: String(rec.whyItTrends || '').slice(0, 360),
            voiceFitReason: String(rec.voiceFitReason || '').slice(0, 360),
            remakeBlueprint: String(rec.remakeBlueprint || '').slice(0, 520),
            tags: ['ai-scout', normalizedPlat],
            origin: 'ai-scout' as const,
            createdAt: nowIso,
          };
        })
      );

      // Batch all fallback Instagram URLs into ONE Bright Data call instead of looping 1-by-1
      const fallbackViewsByShortcode = new Map<string, number>();
      if (fallbackIgBatchInputs.length > 0) {
        const { bucketUid } = await resolveEnrichmentBucket(req);
        const { records } = await ingestAndScheduleInstagramVideos({
          bucketUid,
          items: fallbackIgBatchInputs,
        }).catch(() => ({ records: [] as Array<{ shortcode: string; views: number | null }> }));
        for (const r of records) {
          if (typeof r.views === 'number' && r.views > 0) {
            fallbackViewsByShortcode.set(r.shortcode, r.views);
          }
        }
      }

      const normalizedVideos = resolvedFallbackVideos
        .filter((v): v is NonNullable<typeof v> => Boolean(v))
        .map((v: any) => {
          if (!v._igShortcode) return v;
          const sc = v._igShortcode as string;
          const baseStats = (v._igBaseStatsLabel as string) || '';
          const cachedViews = fallbackViewsByShortcode.get(sc);
          const { _igShortcode, _igBaseStatsLabel, ...rest } = v;
          if (typeof cachedViews === 'number' && cachedViews > 0) {
            const combinedStats = [
              `${formatCompactSocialCount(cachedViews)} views`,
              baseStats,
            ]
              .filter(Boolean)
              .join(' · ');
            return { ...rest, viewsLabel: combinedStats };
          }
          return rest;
        });

      return res.json({
        videos: normalizedVideos,
        citations,
        model: PRIMARY_MODEL,
      });
    } catch (err) {
      console.error('[board/scout-videos] error:', err);
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-9. True Multimodal Media Ingestion (PDF documents, Images / Static Ads, Audio files)
  app.post('/api/board/ingest-media', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data, base64, brandName } = req.body ?? {};
      const resolvedBase64 =
        typeof base64Data === 'string' && base64Data.trim()
          ? base64Data.trim()
          : typeof base64 === 'string'
            ? base64.trim()
            : '';
      if (!resolvedBase64 || resolvedBase64.length < 20) {
        return res.status(400).json({ error: 'Uploaded file data is empty.' });
      }
      if (resolvedBase64.length > 14_000_000) {
        return res.status(413).json({ error: 'File exceeds the 10MB board ingestion limit. Try a smaller clip or excerpt.' });
      }

      const safeFileName = typeof fileName === 'string' && fileName.trim() ? fileName.trim().slice(0, 140) : 'Uploaded Media';
      const rawMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : '';
      const safeBrand = typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax';
      const ingestMediaUiLang = getRequestUiLanguage(req);
      const ingestMediaLangDirective = buildAiLanguageDirective({
        uiLanguage: ingestMediaUiLang,
        scope: 'chat_and_coaching',
      });
      const ai = getGenAIClient();

      // Audio transcription branch (MP3 / M4A / WAV / WEBM)
      if (rawMime.startsWith('audio/')) {
        const safeAudioMime = normalizeAudioMimeType(rawMime);
        const contents = {
          parts: [
            { inlineData: { mimeType: safeAudioMime, data: resolvedBase64 } },
            {
              text: `${ingestMediaLangDirective}

Analyze this audio or music track ("${safeFileName}") as creative inspiration for ${safeBrand}'s Strategy Board.
1. If it contains speech/vocals/lyrics, transcribe them cleanly.
2. Describe the sonic mood, estimated tempo/BPM feel, instrumentation, emotional arc, and where cut hits/transitions happen so the creator can pair it with visuals.
3. End with 3 crisp short-form video hook/pacing takeaways.`,
            },
          ],
        };
        const resp = await ai.models.generateContent({
          model: TIER_3_UTILITY_MODEL,
          __aiTask: 'transcribe',
          contents,
        } as any);
        const transcript = (resp.text ?? '').trim();
        return res.json({
          kind: 'voice',
          title: safeFileName.replace(/\.[^.]+$/, ''),
          summary: transcript.slice(0, 5500),
          highlights: transcript
            .split('\n')
            .map((l) => l.replace(/^[\-*•\d.)\s]+/, '').trim())
            .filter((l) => l.length > 16)
            .slice(0, 3),
          model: PRIMARY_MODEL,
        });
      }

      // PDF or Image multimodal vision/document breakdown
      const isPdf = rawMime === 'application/pdf' || safeFileName.toLowerCase().endsWith('.pdf');
      const isImage = rawMime.startsWith('image/');
      if (!isPdf && !isImage) {
        return res.status(400).json({ error: 'Unsupported media type. Upload PDF, PNG/JPG/WebP image, or MP3/M4A/WAV audio.' });
      }

      const analysisPrompt = `${ingestMediaLangDirective}

${
        isPdf
        ? `Read this PDF document ("${safeFileName}") for ${safeBrand}'s Visual AI Board.
Extract the core thesis, frameworks, memorable quotes, and actionable content angles so the creator can wire this PDF into AI Chat.

Return structured JSON with:
- title: Crisp card title (max 80 chars)
- summary: Clear 1-2 paragraph structured synthesis of the document's highest-value ideas (max 1800 chars)
- highlights: 4 to 5 sharp key takeaways or quotable hooks`
        : `Analyze this visual reference / screenshot / static ad ("${safeFileName}") for ${safeBrand}'s Visual AI Board.
Deconstruct its visual hook, typography hierarchy, lighting/composition, psychological trigger, and CTA so the creator can remix the structure originally.

Return structured JSON with:
- title: Crisp visual reference card title (max 80 chars)
- summary: Concrete teardown of visual composition, copy hook, layout structure, and why it stops the scroll (max 1400 chars)
- highlights: 3 to 5 concrete visual/copy techniques to reuse`
      }`;

      const resp = await ai.models.generateContent({
        model: TIER_1_HEAVY_MODEL,
        __aiTask: 'style-analyze',
        contents: {
          parts: [
            { inlineData: { mimeType: isPdf ? 'application/pdf' : rawMime, data: resolvedBase64 } },
            { text: analysisPrompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['title', 'summary', 'highlights'],
          },
        },
      } as any);

      const parsed = JSON.parse((resp.text ?? '{}').trim()) as {
        title?: string;
        summary?: string;
        highlights?: string[];
      };

      return res.json({
        kind: isImage ? 'image' : 'file',
        title: (parsed.title || safeFileName.replace(/\.[^.]+$/, '')).slice(0, 120),
        summary: (parsed.summary || 'Media analyzed and ready for AI Chat synthesis.').slice(0, 5500),
        highlights: Array.isArray(parsed.highlights)
          ? parsed.highlights.map((h) => String(h).slice(0, 220)).filter(Boolean).slice(0, 5)
          : [],
        model: getTrackedModelUsed(resp, TIER_1_HEAVY_MODEL),
      });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  // 22b-10. Poppy-Style AI Prompt Remixer (turns rough creator ask into a reusable /slash prompt)
  app.post('/api/board/remix-prompt', async (req, res) => {
    try {
      const { rawPrompt, brandName, ecoMode } = req.body ?? {};
      const clean = typeof rawPrompt === 'string' ? rawPrompt.trim() : '';
      if (clean.length < 6) {
        return res.status(400).json({ error: 'Enter a short goal or rough prompt to remix.' });
      }
      const safeBrand = typeof brandName === 'string' && brandName.trim() ? brandName.trim().slice(0, 80) : 'YouTuMax';

      const remixPromptUiLang = getRequestUiLanguage(req);
      const remixPromptLangDirective = buildAiLanguageDirective({
        uiLanguage: remixPromptUiLang,
        scope: 'script_and_content',
      });
      const remixed = await generateStructuredJson({
        prompt: `${remixPromptLangDirective}

Upgrade this rough creator prompt into a sharp, reusable Poppy-style slash prompt for ${safeBrand}'s Prompt Library.

ROUGH INPUT:
${clean.slice(0, 1200)}

Return JSON with:
- command: Short slash command slug starting with "/" (lowercase letters and hyphens only, e.g. "/contrarian-hook")
- label: Clean 2-5 word title
- category: One of "Hooks", "Short-Form", "YouTube", "Carousels", "Ads & VSL", "Strategy"
- description: 1 concise sentence explaining what it produces
- promptText: High-craft, specific, reusable prompt template that instructs AI to synthesize wired board sources in the active Brand Voice DNA`,
        task: 'director-tool',
        ecoMode: Boolean(ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            command: { type: Type.STRING },
            label: { type: Type.STRING },
            category: { type: Type.STRING },
            description: { type: Type.STRING },
            promptText: { type: Type.STRING },
          },
          required: ['command', 'label', 'category', 'description', 'promptText'],
        },
      });

      return res.json({ remixed, model: getTrackedModelUsed(remixed, TIER_2_CREATIVE_MODEL) });
    } catch (err) {
      const { status, message, retryAfterSeconds, code } = formatErrorMessage(err);
      if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(status).json({ error: message, code, retryAfterSeconds });
    }
  });

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 135000;

  // 23. True Bidirectional Hands-Free Gemini 3.8 Live Co-Director WebSocket Bridge & Studio Sync WS
  const liveWss = new WebSocketServer({ noServer: true });
  const studioSyncWs = createStudioSyncWebSocketServer();
  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/ws/studio-sync')) {
      studioSyncWs.handleUpgrade(request, socket, head);
    } else if (reqUrl.startsWith('/ws/live-director')) {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
        allowedHosts: true,
      },
      appType: 'spa',
    });

    // Prevent Vite's dev client from opening HMR WebSockets or calling location.reload()
    // behind reverse proxies while preserving full dev CSS injection (updateStyle/removeStyle).
    const STATIC_VITE_CLIENT_STUB = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    if (style.parentNode) style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export class ErrorOverlay {}
`;
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(STATIC_VITE_CLIENT_STUB);
    });

    app.use('/api', (req, res) => {
      return res.status(404).json({
        error: 'API_NOT_FOUND',
        path: req.originalUrl,
      });
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(createProductionStaticRouter(distPath));
  }

  liveWss.on('connection', async (clientWs, request) => {
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let authTimeout: ReturnType<typeof setTimeout> | null = null;
    let sessionStarted = false;
    const bufferedFrames: string[] = [];

    const closeWithError = (message: string, closeCode = 4401) => {
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: message }));
        clientWs.close(closeCode, message.slice(0, 120));
      }
    };

    const forwardClientFrame = (rawStr: string) => {
      if (!liveSession) return;
      try {
        const msg = JSON.parse(rawStr) as {
          type?: string;
          data?: string;
          audio?: string;
          video?: string;
          text?: string;
        };
        if (msg.type === 'auth') return;
        const audioPayload = msg.type === 'audio' ? msg.data : msg.audio;
        const videoPayload = msg.type === 'video' ? msg.data : msg.video;
        if (audioPayload) {
          liveSession.sendRealtimeInput({
            audio: { data: audioPayload, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (videoPayload) {
          liveSession.sendRealtimeInput({
            video: { data: videoPayload, mimeType: 'image/jpeg' },
          });
        } else if (msg.text) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // ignore malformed frames
      }
    };

    const startAuthenticatedLiveSession = async (
      actor: NonNullable<Awaited<ReturnType<typeof verifyActorFromTokenOrHeaders>>['actor']>,
      byokApiKey?: string
    ) => {
      if (sessionStarted) return;
      sessionStarted = true;
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }

      try {
        await refreshServerAiProviderIfStale().catch(() => {});
        const quota = await checkAndIncrementDailyQuota({
          actor,
          scope: 'ai',
          bypassQuota: Boolean(byokApiKey),
        });
        if (!quota.allowed) {
          closeWithError(
            `Daily AI quota reached (${quota.limit}/day). Add your own Gemini API key in Settings to continue.`,
            4429
          );
          return;
        }

        const urlObj = new URL(request.url || '/ws/live-director', 'http://localhost');
        const rolePreset =
          urlObj.searchParams.get('rolePreset') ||
          urlObj.searchParams.get('role') ||
          'script-director';
        const voiceName =
          urlObj.searchParams.get('voiceName') ||
          urlObj.searchParams.get('voice') ||
          'Fenrir';
        const scriptSummary = urlObj.searchParams.get('script') || 'No script open.';
        const allowedVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
        const safeVoice = allowedVoices.has(voiceName) ? voiceName : 'Fenrir';

        const liveResolution = createLiveSessionClient({ byokApiKey: byokApiKey || undefined });
        if (liveResolution.notice && clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ type: 'notice', message: liveResolution.notice }));
        }

        const session = await liveResolution.client.live.connect({
          model: liveResolution.model || LIVE_API_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: safeVoice },
              },
            },
            tools: [{ functionDeclarations: LIVE_VOICE_TOOLS }],
            systemInstruction: `${buildDirectorRoleInstruction(rolePreset)}
Active script context: ${scriptSummary.slice(0, 600)}
You are the creator's hands-free real-time Co-Director inside YouTuMax Studio. Speak concisely (1-3 punchy sentences), naturally, and energetically. Invoke studio tools whenever the creator asks to save a note, update their script, switch tabs, or pitch a brainstorm idea.`,
          },
          callbacks: {
            onopen: () => {
              if (clientWs.readyState === clientWs.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    type: 'ready',
                    voice: safeVoice,
                    model: liveResolution.model,
                  })
                );
              }
            },
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== clientWs.OPEN) return;
              const content = message.serverContent;
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(
                    JSON.stringify({
                      type: 'audio',
                      data: part.inlineData.data,
                    })
                  );
                }
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ type: 'turnComplete' }));
              }
              for (const call of message.toolCall?.functionCalls ?? []) {
                const callId = call.id || `live-call-${Date.now()}`;
                clientWs.send(
                  JSON.stringify({
                    type: 'toolCall',
                    call: {
                      id: callId,
                      name: call.name || '',
                      args: (call.args as Record<string, unknown>) || {},
                    },
                  })
                );
                try {
                  session.sendToolResponse({
                    functionResponses: [
                      {
                        id: callId,
                        name: call.name || '',
                        response: { ok: true, status: 'Executed in YouTuMax Studio' },
                      },
                    ],
                  });
                } catch {
                  // ignore tool response errors on closed session
                }
              }
            },
            onerror: (err: unknown) => {
              if (clientWs.readyState === clientWs.OPEN) {
                clientWs.send(
                  JSON.stringify({
                    type: 'error',
                    error: extractLiveErrorMessage(err),
                  })
                );
              }
            },
            onclose: () => {
              if (clientWs.readyState === clientWs.OPEN) {
                clientWs.send(JSON.stringify({ type: 'closed' }));
              }
            },
          },
        });

        liveSession = session;
        while (bufferedFrames.length > 0) {
          const nextFrame = bufferedFrames.shift();
          if (nextFrame) forwardClientFrame(nextFrame);
        }
      } catch (err) {
        closeWithError(extractLiveErrorMessage(err), 1011);
      }
    };

    clientWs.on('close', () => {
      if (authTimeout) {
        clearTimeout(authTimeout);
        authTimeout = null;
      }
      try {
        liveSession?.close();
      } catch {
        // ignore close errors
      }
      liveSession = null;
    });

    clientWs.on('message', (raw) => {
      const rawStr = raw.toString();
      if (liveSession) {
        forwardClientFrame(rawStr);
        return;
      }
      try {
        const parsed = JSON.parse(rawStr) as {
          type?: string;
          token?: string;
          byokKey?: string;
        };
        if (parsed.type === 'auth' && !sessionStarted) {
          void verifyActorFromTokenOrHeaders({
            bearerToken: parsed.token || null,
            cookieHeader: request.headers.cookie,
          }).then(({ actor }) => {
            if (!actor) {
              closeWithError('Unauthorized: Sign in or start a guest session for Live Voice.', 4401);
              return;
            }
            void startAuthenticatedLiveSession(
              actor,
              typeof parsed.byokKey === 'string' ? parsed.byokKey.trim() : undefined
            );
          });
          return;
        }
      } catch {
        // ignore parse errors
      }
      if (bufferedFrames.length < 16) {
        bufferedFrames.push(rawStr);
      }
    });

    // Check upgrade headers immediately (supports HttpOnly guest cookie or Authorization header)
    const upgradeAuthHeader = String(request.headers.authorization || '');
    const upgradeBearer = upgradeAuthHeader.startsWith('Bearer ')
      ? upgradeAuthHeader.slice('Bearer '.length).trim()
      : null;
    const upgradeByok = String(request.headers[BYOK_GEMINI_KEY_HEADER] || '').trim() || undefined;
    const { actor: upgradeActor } = await verifyActorFromTokenOrHeaders({
      bearerToken: upgradeBearer,
      cookieHeader: request.headers.cookie,
    });

    if (upgradeActor) {
      await startAuthenticatedLiveSession(upgradeActor, upgradeByok);
    } else {
      // Allow browser clients (Firebase JWT in memory / cookie-blocked iframe) 4s to send `{ type: 'auth', token }`
      authTimeout = setTimeout(() => {
        if (!sessionStarted) {
          closeWithError('Unauthorized: Sign in or start a guest session for Live Voice.', 4401);
        }
      }, 4000);
    }
  });

  await loadPersistedServerAiProvider();
  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `YouTuMax server listening on http://0.0.0.0:${PORT} (${PRIMARY_MODEL} · provider=${getActiveServerAiProvider()})`
    );
    // Non-blocking multi-key Doppler sync + credit check for ScrapeCreators pool at boot
    void initScrapeCreatorsPoolOnBoot();
    // Boot single-loop paced 30-video Niche Auto-Learner worker + startup recovery
    startNicheLearnerWorker();
    // Non-blocking auto-bootstrap for empty SFX Vault (4s after boot so startup stays instant)
    setTimeout(() => {
      void maybeAutoBootstrapSfxVault();
    }, 4000).unref();
  });

  // Graceful Cloud Run shutdown handler (SIGTERM / SIGINT within 10s grace window)
  let isShuttingDown = false;
  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    stopNicheLearnerWorker();
    stopScrapeCreatorsBackgroundSync();
    console.log(`[server] Received ${signal} — draining connections and cleaning up resources...`);

    const forceExitTimer = setTimeout(() => {
      console.warn('[server] Forced exit after 8.5s shutdown drain timeout.');
      process.exit(1);
    }, 8500);
    forceExitTimer.unref();

    try {
      // 1. Gracefully close Live Voice & Studio Sync WebSockets
      for (const client of liveWss.clients) {
        try {
          if (client.readyState === client.OPEN || client.readyState === client.CONNECTING) {
            client.close(1001, 'Server shutting down');
          }
        } catch {
          // ignore broken socket errors
        }
      }
      await Promise.allSettled([
        new Promise<void>((resolve) => liveWss.close(() => resolve())),
        studioSyncWs.close(),
      ]);

      // 2. Stop accepting new HTTP connections and drain active requests/streams
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });

      // 3. Clean up any active temporary uploaded video files in os.tmpdir()
      const tempCleanupPromises: Promise<unknown>[] = [];
      for (const [id, job] of videoJobs.entries()) {
        if (job?.tempPath) {
          tempCleanupPromises.push(fs.promises.unlink(job.tempPath).catch(() => {}));
        }
        videoJobs.delete(id);
      }
      await Promise.allSettled(tempCleanupPromises);

      // 4. Close PostgreSQL connection pool cleanly
      await closeDatabasePool();

      clearTimeout(forceExitTimer);
      console.log('[server] Graceful shutdown complete.');
      process.exit(0);
    } catch (shutdownErr) {
      console.error('[server] Error during graceful shutdown:', shutdownErr);
      clearTimeout(forceExitTimer);
      process.exit(1);
    }
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

createServer().catch((err) => {
  console.error('Failed to start YouTuMax server:', err);
  process.exit(1);
});
