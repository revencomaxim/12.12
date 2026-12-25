import type { SupabaseClient } from '@supabase/supabase-js';
import { formatPgErrorMessage, isStudioSyncBackendConfigured } from '../src/db/index.ts';
import {
  getWorkspaceSettingsPayload,
  listStudioRecordsByCollections,
} from '../src/db/studioSyncRepo.ts';
import { getUserProfile } from '../src/db/userProfilesRepo.ts';
import {
  buildAntiFabricationAndGroundingPrompt,
  buildCanonicalRouteManifestPrompt,
  computeSpokenRuntime,
  countSpokenWords,
  sanitizeAgentOutputHygiene,
  sanitizeTabooWordsDeterministic,
  scanTextForTabooWords,
} from './aiPolicyGates.ts';
import {
  retrieveViralPatternContext,
  type RetrieveViralPatternParams,
} from './viralPatternRetriever.ts';
import {
  normalizeNicheAllocationMode,
  sanitizeSecondaryNiches,
  type NicheAllocationMode,
  type NicheLearningItemRow,
  type NichePillarBreakdown,
  type UserNichePlaybookRow,
  type ViralPatternRow,
} from '../src/types/nicheLearning.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import {
  VIDEO_CONTENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS,
  VIDEO_EDITING_STYLES,
  getTaxonomyPromptBlock,
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
  type VideoTaxonomySelection,
} from './videoTaxonomy.ts';
import { getRadarTasteProfile } from '../src/services/radar/radarTasteService.ts';
import {
  formatEpisodicMemoriesPromptBlock,
  listActiveEpisodicMemories,
  type EpisodicMemoryRow,
} from '../src/services/brain/agentMemoryService.ts';
import {
  formatPerformanceRulesPromptBlock,
  listVerifiedPerformanceRules,
} from '../src/services/brain/performanceLearningService.ts';
import {
  formatVoicePlaybookRulesPromptBlock,
  listActiveVoiceStyleRules,
} from './scriptPlaybookService.ts';
import type { ScriptPlaybookRule } from '../src/types/scriptPlaybook.ts';

export type BrainTaskType =
  | 'script_studio'
  | 'brainstorm'
  | 'global_agent'
  | 'agent_board'
  | 'hook_bank'
  | 'carousels'
  | 'ig_stories'
  | 'repurpose'
  | 'storyboard'
  | 'video_analyzer'
  | 'voice_mirror';

export type ViralPatternMode = 'respect_and_debate' | 'strict_lock' | 'full_viral_remix';

export interface BrainDnaSnapshot {
  brandName: string;
  handle: string;
  primaryNiche: string;
  secondaryNiches: string[];
  nicheAllocationMode: NicheAllocationMode;
  subNiches: string[];
  targetAudience: string;
  coreOffers: string;
  toneOfVoice: string;
  gearFormat: string;
  nle: string;
  visualVibe: string;
  contentOutputLanguage: string;
  wpm: number;
  tabooWords: string[];
  viralPatternMode: ViralPatternMode;
  filmingSlots: string[];
  publishingFrequency: string;
  creatorMemoryRules: string[];
  dislikedFormats: string[];
  dislikedStyles: string[];
  dislikedArchetypes: string[];
}

export interface CreatorBrainWorkspaceSummary {
  notesCount?: number;
  scriptsCount?: number;
  recentScriptTitles?: string[];
  upcomingFilmingSlots?: string[];
}

export interface RadarTastePromptSummary {
  topFormats: string[];
  topTopics: string[];
  avoidFormats: string[];
  positiveCount: number;
  negativeCount: number;
}

export interface ChannelPulsePromptReel {
  shortcode: string;
  title: string;
  captionSnippet: string;
  views: number | null;
  likes: number;
  comments: number;
  durationLabel?: string;
  isVideo: boolean;
}

export interface ChannelPulsePromptSummary {
  handle: string;
  followersCount: number;
  medianViews: number | null;
  fetchedAt: string;
  topReels: ChannelPulsePromptReel[];
}

export interface CreatorBrainContext {
  userId: string;
  profileId: string;
  taskType: BrainTaskType;
  dna: BrainDnaSnapshot;
  playbook: UserNichePlaybookRow | null;
  personalWinners: ViralPatternRow[];
  nichePatterns: NicheLearningItemRow[];
  workspaceSummary?: CreatorBrainWorkspaceSummary;
  radarTasteSummary?: RadarTastePromptSummary | null;
  channelPulseSummary?: ChannelPulsePromptSummary | null;
  verifiedPerformanceRules?: EpisodicMemoryRow[];
  episodicMemories?: EpisodicMemoryRow[];
  voicePlaybookRules?: ScriptPlaybookRule[];
  playbookStatus: 'active' | 'empty' | 'unavailable';
  taxonomySelection?: VideoTaxonomySelection;
  topicHint?: string;
}

export interface BuildBrainContextParams {
  userId: string;
  profileId: string;
  taskType: BrainTaskType;
  creatorDna?: Record<string, unknown> | null;
  formatHint?: string;
  goalHint?: string;
  topicHint?: string;
  taxonomySelection?: VideoTaxonomySelection;
  workspaceSummary?: CreatorBrainContext['workspaceSummary'];
  supabaseClient?: SupabaseClient | null;
  bypassCache?: boolean;
  retrieveContextFn?: (params: RetrieveViralPatternParams) => Promise<{
    playbook: UserNichePlaybookRow | null;
    personalWinners: ViralPatternRow[];
    nichePatterns: NicheLearningItemRow[];
  }>;
  loadDbDnaFn?: (
    userId: string,
    profileId: string
  ) => Promise<Record<string, unknown> | null>;
  loadDbWorkspaceFn?: (
    userId: string,
    profileId: string
  ) => Promise<CreatorBrainWorkspaceSummary | null>;
  loadRadarTasteFn?: (
    userId: string,
    profileId: string
  ) => Promise<RadarTastePromptSummary | null>;
  loadChannelPulseFn?: (
    userId: string,
    profileId: string,
    handleHint?: string
  ) => Promise<ChannelPulsePromptSummary | null>;
  loadPerformanceRulesFn?: (
    userId: string,
    profileId: string
  ) => Promise<EpisodicMemoryRow[]>;
  loadEpisodicMemoriesFn?: (
    userId: string,
    profileId: string
  ) => Promise<EpisodicMemoryRow[]>;
  loadVoicePlaybookRulesFn?: (
    userId: string,
    profileId: string
  ) => Promise<ScriptPlaybookRule[]>;
}

export interface CompileBrainPromptBlockOptions {
  skipWorkspaceContext?: boolean;
  skipPerformanceRules?: boolean;
  skipEpisodicMemories?: boolean;
  skipVoicePlaybookRules?: boolean;
  /** Suppress conversational Creative Director Check instructions during strict JSON script generation. */
  structuredJsonMode?: boolean;
  /** Optional turn-resolved language hint used only when Creator DNA has no explicit contentOutputLanguage. */
  resolvedLanguage?: string | null;
}

const MIN_PATTERN_VIEWS_FLOOR = 25_000;
const BRAIN_CACHE_TTL_MS = 45_000;
const BRAIN_CACHE_MAX_ENTRIES = 500;

interface BrainCacheEntry {
  playbook: UserNichePlaybookRow | null;
  personalWinners: ViralPatternRow[];
  nichePatterns: NicheLearningItemRow[];
  playbookStatus: 'active' | 'empty' | 'unavailable';
  dbDnaRaw: Record<string, unknown> | null;
  dbWorkspaceSummary: CreatorBrainWorkspaceSummary | null;
  radarTasteSummary: RadarTastePromptSummary | null;
  channelPulseSummary: ChannelPulsePromptSummary | null;
  verifiedPerformanceRules: EpisodicMemoryRow[];
  episodicMemories: EpisodicMemoryRow[];
  voicePlaybookRules: ScriptPlaybookRule[];
  expiresAt: number;
}

const brainContextCache = new Map<string, BrainCacheEntry>();

function buildBrainCacheKey(userId: string, profileId: string): string {
  return `${userId}:${profileId}`;
}

function setBrainCacheEntry(key: string, entry: BrainCacheEntry): void {
  if (!brainContextCache.has(key) && brainContextCache.size >= BRAIN_CACHE_MAX_ENTRIES) {
    const oldestKey = brainContextCache.keys().next().value;
    if (typeof oldestKey === 'string') {
      brainContextCache.delete(oldestKey);
    }
  }
  brainContextCache.delete(key);
  brainContextCache.set(key, entry);
}

export function invalidateBrainCache(userId: string, profileId?: string): void {
  const cleanUserId = cleanFullString(userId);
  if (!cleanUserId) return;
  const cleanProfileId = profileId !== undefined ? cleanFullString(profileId) : '';
  if (cleanProfileId) {
    brainContextCache.delete(buildBrainCacheKey(cleanUserId, cleanProfileId));
    return;
  }
  const prefix = `${cleanUserId}:`;
  for (const key of brainContextCache.keys()) {
    if (key.startsWith(prefix)) {
      brainContextCache.delete(key);
    }
  }
}

const PROTECTED_JSON_KEYS = new Set<string>([
  'id',
  'job_id',
  'pattern_id',
  'user_id',
  'profile_id',
  'url',
  'sourceUrl',
  'source_url',
  'thumbnailUrl',
  'thumbnail_url',
  'source_shortcode',
  'shortcode',
  'handle',
  'color',
  'hex',
  'primaryColor',
  'secondaryColor',
  'primaryAccentHex',
  'secondaryAccentHex',
  'font',
  'status',
  'platform',
  'format_subtype',
  'analysis_source',
  'timestamp',
  'time',
  'createdAt',
  'created_at',
  'updatedAt',
  'updated_at',
]);

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function cleanFullString(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    const cleaned = cleanFullString(val);
    if (cleaned) return cleaned;
  }
  return '';
}

function normalizeHandle(raw: unknown): string {
  const cleaned = cleanFullString(raw).replace(/^@+/, '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'creator' || lower === 'handle' || lower === 'username') return '';
  return cleaned;
}

function normalizeStringList(raw: unknown, limit = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushItem = (item: unknown) => {
    const cleaned = cleanFullString(item);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        pushItem(entry);
      } else {
        const obj = asRecord(entry);
        if (obj && typeof obj.text === 'string') {
          pushItem(obj.text);
        }
      }
      if (out.length >= limit) break;
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(',')) {
      pushItem(part);
      if (out.length >= limit) break;
    }
  }

  return out.slice(0, limit);
}

function normalizeBrainViralPatternMode(raw: unknown): ViralPatternMode {
  const cleaned = cleanFullString(raw).toLowerCase();
  if (cleaned === 'strict_lock') return 'strict_lock';
  if (cleaned === 'full_viral_remix') return 'full_viral_remix';
  // Accepts both 'respect_and_debate' and legacy 'respect_debate' from CreatorProfileRecord
  return 'respect_and_debate';
}

function extractGearString(
  dnaObj: Record<string, unknown> | null,
  persGear: Record<string, unknown> | null
): string {
  const explicitGear = firstNonEmptyString(
    dnaObj?.gearFormat,
    dnaObj?.cameraGear,
    dnaObj?.gearSetup,
    dnaObj?.equipment
  );
  if (explicitGear) return explicitGear;

  if (!persGear) return '';
  const parts = [
    firstNonEmptyString(persGear.cameraBody),
    firstNonEmptyString(persGear.primaryLens),
    firstNonEmptyString(persGear.secondaryLens),
    firstNonEmptyString(persGear.microphone),
    firstNonEmptyString(persGear.lightingStyle),
  ].filter(Boolean);

  const primaryFormat = firstNonEmptyString(persGear.primaryFormat).replace(/_/g, ' ');
  const summary = parts.join(' · ');
  if (summary && primaryFormat) return `${summary} (${primaryFormat})`;
  return summary || primaryFormat;
}

function extractFilmingSlots(
  dnaObj: Record<string, unknown> | null,
  persChannels: Record<string, unknown> | null
): string[] {
  const candidates: unknown[] = [];
  const rawSlots = dnaObj?.filmingSlots ?? dnaObj?.exactFilmingSlots ?? dnaObj?.upcomingFilmingSlots;
  if (Array.isArray(rawSlots)) {
    for (const slot of rawSlots) {
      if (typeof slot === 'string') {
        candidates.push(slot);
      } else {
        const obj = asRecord(slot);
        if (obj) {
          const label = firstNonEmptyString(
            obj.rawLabel,
            [obj.day, obj.time].filter(Boolean).join(' ').trim()
          );
          if (label) candidates.push(label);
        }
      }
    }
  }
  const preferredDays = dnaObj?.preferredFilmingDays ?? persChannels?.preferredFilmingDays;
  if (candidates.length === 0 && Array.isArray(preferredDays)) {
    for (const day of preferredDays) {
      if (typeof day === 'string') candidates.push(day);
    }
  }
  return normalizeStringList(candidates, 14);
}

function extractCreatorMemoryRules(dnaObj: Record<string, unknown> | null): string[] {
  if (!dnaObj) return [];
  const directRules = normalizeStringList(dnaObj.creatorMemoryRules, 24);
  if (directRules.length > 0) return directRules;

  const memoryObj = asRecord(dnaObj.creatorMemory);
  if (!memoryObj) return [];

  const combined: string[] = [];
  const appendBucket = (items: unknown, prefix: string) => {
    if (!Array.isArray(items)) return;
    for (const entry of items) {
      const text =
        typeof entry === 'string'
          ? cleanFullString(entry)
          : cleanFullString(asRecord(entry)?.text);
      if (text) combined.push(`${prefix}: ${text}`);
    }
  };
  appendBucket(memoryObj.provenPatterns, 'Proven');
  appendBucket(memoryObj.avoidList, 'Avoid');
  appendBucket(memoryObj.activeContext, 'Active');
  return normalizeStringList(combined, 24);
}

export function normalizeBrainDnaSnapshot(
  rawDna?: Record<string, unknown> | null
): BrainDnaSnapshot {
  const dna = asRecord(rawDna);
  const brandIdentity = asRecord(dna?.brandIdentity);
  const voiceDna = asRecord(dna?.voiceDna);
  const brandVoiceStyle = asRecord(dna?.brandVoiceStyle);
  const personalization = asRecord(dna?.personalization);
  const persIdentity = asRecord(personalization?.identityVoice);
  const persGear = asRecord(personalization?.gearFormat);
  const persChannels = asRecord(personalization?.channelsRhythm);
  const persAi = asRecord(personalization?.aiWorkspace);

  const handle = normalizeHandle(
    firstNonEmptyString(
      dna?.handle,
      dna?.instagramHandle,
      dna?.creatorHandle,
      asRecord(dna?.aiContext)?.creatorHandle
    )
  );

  const brandName =
    firstNonEmptyString(
      dna?.brandName,
      brandIdentity?.brandName,
      dna?.name,
      handle
    ) || 'Creator Studio';

  const primaryNiche = firstNonEmptyString(
    dna?.primaryNiche,
    dna?.niche,
    asRecord(dna?.radarProfile)?.nicheLabel
  );

  const secondaryNiches = sanitizeSecondaryNiches(dna?.secondaryNiches, primaryNiche);
  const nicheAllocationMode = normalizeNicheAllocationMode(dna?.nicheAllocationMode);

  const subNiches = normalizeStringList(
    dna?.subNiches ?? dna?.niches ?? dna?.interestTags ?? asRecord(dna?.radarProfile)?.interestTags,
    16
  );

  const targetAudience = firstNonEmptyString(
    dna?.targetAudience,
    brandIdentity?.targetAudience,
    brandVoiceStyle?.targetAudience
  );

  const coreOffers = firstNonEmptyString(
    dna?.coreOffers,
    dna?.coreOffer,
    dna?.offer,
    brandIdentity?.coreOffers
  );

  const toneOfVoice = firstNonEmptyString(
    dna?.toneOfVoice,
    dna?.voiceTone,
    brandIdentity?.toneOfVoice,
    brandVoiceStyle?.tone,
    asRecord(dna?.aiContext)?.voiceDnaSummary
  );

  const gearFormat = extractGearString(dna, persGear);

  const nle = firstNonEmptyString(
    dna?.nle,
    dna?.editingSoftware,
    persGear?.editingSoftware
  );

  const visualVibe = firstNonEmptyString(
    dna?.visualVibe,
    dna?.visualStyle,
    brandIdentity?.visualVibe,
    asRecord(dna?.aiContext)?.visualFramingGuidance
  );

  const contentOutputLanguage = firstNonEmptyString(
    dna?.contentOutputLanguage,
    dna?.outputLanguage,
    persIdentity?.contentOutputLanguage
  );

  const rawWpm = Number(
    dna?.wpm ?? dna?.speakingPaceWpm ?? persGear?.speakingPaceWpm ?? voiceDna?.measuredWpm
  );
  const wpm = Number.isFinite(rawWpm) && rawWpm >= 60 && rawWpm <= 260 ? Math.round(rawWpm) : 150;

  const tabooWords = normalizeStringList(
    [
      ...normalizeStringList(dna?.tabooWords, 30),
      ...normalizeStringList(persIdentity?.tabooWords, 30),
      ...normalizeStringList(voiceDna?.wordsToAvoid, 30),
      ...normalizeStringList(dna?.wordsToAvoid, 30),
    ],
    30
  );

  const viralPatternMode = normalizeBrainViralPatternMode(
    dna?.viralPatternMode ?? persAi?.viralPatternMode
  );

  const filmingSlots = extractFilmingSlots(dna, persChannels);

  const weeklyGoal = Number(dna?.weeklyPostingGoal ?? persChannels?.weeklyPostingGoal);
  const publishingFrequency =
    firstNonEmptyString(dna?.publishingFrequency, dna?.weeklyCadence) ||
    (Number.isFinite(weeklyGoal) && weeklyGoal > 0 ? `${Math.round(weeklyGoal)} posts/week` : '');

  const creatorMemoryRules = extractCreatorMemoryRules(dna);

  const dislikedFormats = Array.from(
    new Set(
      normalizeStringList(
        dna?.dislikedFormats ?? persAi?.dislikedFormats ?? persGear?.dislikedFormats,
        20
      )
        .map((item) => normalizeVideoFormat(item) || item.toLowerCase())
        .filter(Boolean)
    )
  );

  const dislikedStyles = Array.from(
    new Set(
      normalizeStringList(
        dna?.dislikedStyles ?? persAi?.dislikedStyles ?? persGear?.dislikedStyles,
        20
      )
        .map((item) => normalizeEditingStyle(item) || item.toLowerCase())
        .filter(Boolean)
    )
  );

  const dislikedArchetypes = Array.from(
    new Set(
      normalizeStringList(
        dna?.dislikedArchetypes ?? persAi?.dislikedArchetypes ?? persGear?.dislikedArchetypes,
        20
      )
        .map((item) => normalizeContentArchetype(item) || item.toLowerCase())
        .filter(Boolean)
    )
  );

  return {
    brandName,
    handle,
    primaryNiche,
    secondaryNiches,
    nicheAllocationMode,
    subNiches,
    targetAudience,
    coreOffers,
    toneOfVoice,
    gearFormat,
    nle,
    visualVibe,
    contentOutputLanguage,
    wpm,
    tabooWords,
    viralPatternMode,
    filmingSlots,
    publishingFrequency,
    creatorMemoryRules,
    dislikedFormats,
    dislikedStyles,
    dislikedArchetypes,
  };
}

async function loadServerProfileDnaSnapshot(
  userId: string,
  profileId: string
): Promise<Record<string, unknown> | null> {
  if (!userId || !isStudioSyncBackendConfigured()) return null;

  try {
    const [storedSettings, userProfile] = await Promise.all([
      getWorkspaceSettingsPayload(userId).catch(() => null),
      getUserProfile(userId).catch(() => null),
    ]);

    const settingsPayload = asRecord(storedSettings?.payload);
    const profilesCollection = asRecord(settingsPayload?.creatorProfiles);
    const rawProfiles = Array.isArray(profilesCollection?.profiles)
      ? profilesCollection.profiles
      : [];

    const activeProfileIdFromSettings = cleanFullString(profilesCollection?.activeProfileId);
    let matchedProfile: Record<string, unknown> | null = null;
    for (const entry of rawProfiles) {
      const rec = asRecord(entry);
      if (rec && cleanFullString(rec.id) === profileId) {
        matchedProfile = rec;
        break;
      }
    }
    if (!matchedProfile && (profileId === 'default' || profileId === 'profile-primary')) {
      if (activeProfileIdFromSettings) {
        for (const entry of rawProfiles) {
          const rec = asRecord(entry);
          if (rec && cleanFullString(rec.id) === activeProfileIdFromSettings) {
            matchedProfile = rec;
            break;
          }
        }
      }
      if (!matchedProfile && rawProfiles.length > 0) {
        matchedProfile = asRecord(rawProfiles[0]);
      }
    }

    const baseFromUserProfile: Record<string, unknown> = {};
    if (userProfile) {
      if (userProfile.instagramHandle) baseFromUserProfile.instagramHandle = userProfile.instagramHandle;
      if (userProfile.niche) baseFromUserProfile.niche = userProfile.niche;
      if (Array.isArray(userProfile.niches) && userProfile.niches.length > 0) {
        baseFromUserProfile.niches = userProfile.niches;
      }
      if (userProfile.weeklyCadence) baseFromUserProfile.weeklyCadence = userProfile.weeklyCadence;
      if (userProfile.brandVoiceStyle && typeof userProfile.brandVoiceStyle === 'object') {
        baseFromUserProfile.brandVoiceStyle = userProfile.brandVoiceStyle;
      }
      if (userProfile.aiContext && typeof userProfile.aiContext === 'object') {
        baseFromUserProfile.aiContext = userProfile.aiContext;
      }
      if (userProfile.voiceDna) baseFromUserProfile.voiceDna = userProfile.voiceDna;
      if (userProfile.creatorMemory) baseFromUserProfile.creatorMemory = userProfile.creatorMemory;
    }

    const merged: Record<string, unknown> = { ...baseFromUserProfile };
    if (settingsPayload) {
      if (settingsPayload.personalization && typeof settingsPayload.personalization === 'object') {
        merged.personalization = settingsPayload.personalization;
      }
      if (settingsPayload.voiceDna && typeof settingsPayload.voiceDna === 'object') {
        merged.voiceDna = settingsPayload.voiceDna;
      }
      if (settingsPayload.creatorMemory && typeof settingsPayload.creatorMemory === 'object') {
        merged.creatorMemory = settingsPayload.creatorMemory;
      }
    }
    if (matchedProfile) {
      for (const [k, v] of Object.entries(matchedProfile)) {
        if (v !== undefined && v !== null && v !== '') {
          merged[k] = v;
        }
      }
    }

    return Object.keys(merged).length > 0 ? merged : null;
  } catch (err) {
    console.warn(`[creatorBrain] Server DNA hydration skipped: ${formatPgErrorMessage(err)}`);
    return null;
  }
}

async function loadServerWorkspaceSummary(
  userId: string,
  profileId: string
): Promise<CreatorBrainWorkspaceSummary | null> {
  if (!userId || !isStudioSyncBackendConfigured()) return null;

  try {
    const rows = await listStudioRecordsByCollections(
      userId,
      ['scripts', 'notes', 'calendarTasks'],
      120
    );

    if (!rows || rows.length === 0) return null;

    let notesCount = 0;
    let scriptsCount = 0;
    const recentScriptTitles: string[] = [];
    const upcomingFilmingSlots: string[] = [];

    for (const row of rows) {
      const payload = asRecord(row.payload);
      if (!payload) continue;

      const recProfileId = firstNonEmptyString(payload.profileId, payload.ownerProfileId);
      if (
        recProfileId &&
        profileId &&
        profileId !== 'default' &&
        profileId !== 'profile-primary' &&
        recProfileId !== profileId
      ) {
        continue;
      }

      if (row.collection === 'notes') {
        notesCount += 1;
      } else if (row.collection === 'scripts') {
        scriptsCount += 1;
        if (recentScriptTitles.length < 5) {
          const title = firstNonEmptyString(payload.title, payload.topic, payload.name);
          if (title) {
            recentScriptTitles.push(title.slice(0, 80));
          }
        }
      } else if (row.collection === 'calendarTasks') {
        if (upcomingFilmingSlots.length < 3 && payload.completed !== true && payload.status !== 'done') {
          const dateStr = firstNonEmptyString(
            payload.scheduledDateKey,
            payload.dateKey,
            payload.date,
            payload.day
          );
          const timeStr = firstNonEmptyString(payload.scheduledTime, payload.time);
          const title = firstNonEmptyString(payload.title, payload.task, payload.label);
          const slotLabel = [dateStr, timeStr, title].filter(Boolean).join(' · ').trim();
          if (slotLabel) {
            upcomingFilmingSlots.push(slotLabel.slice(0, 80));
          }
        }
      }
    }

    if (
      notesCount === 0 &&
      scriptsCount === 0 &&
      recentScriptTitles.length === 0 &&
      upcomingFilmingSlots.length === 0
    ) {
      return null;
    }

    return {
      notesCount,
      scriptsCount,
      recentScriptTitles,
      upcomingFilmingSlots,
    };
  } catch (err) {
    console.warn('[creatorBrain] Server workspace summary hydration skipped:', err);
    return null;
  }
}

function computeSimpleMedian(values: number[]): number | null {
  const valid = values.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : Math.round((valid[mid - 1] + valid[mid]) / 2);
}

/**
 * Pure extractor turning a stored `instagram_pulse_cache` snapshot into a compact
 * Brain V2 prompt summary grounded strictly in real `play_count` views & merged captions.
 */
export function buildChannelPulsePromptSummaryFromSnapshot(
  rawPayload: unknown
): ChannelPulsePromptSummary | null {
  const rec = asRecord(rawPayload);
  if (!rec) return null;
  const rawPosts = Array.isArray(rec.recentPosts) ? rec.recentPosts : [];
  if (rawPosts.length === 0) return null;

  const handle = normalizeHandle(rec.username ?? rec.handle);
  if (!handle) return null;

  const parsedPosts: ChannelPulsePromptReel[] = [];
  const positiveViews: number[] = [];

  for (const entry of rawPosts) {
    const p = asRecord(entry);
    if (!p) continue;
    const shortcode = cleanFullString(p.shortcode);
    if (!shortcode) continue;
    const rawViews = Number(p.viewCount ?? p.views ?? p.play_count ?? p.playCount);
    const views = Number.isFinite(rawViews) && rawViews > 0 ? Math.round(rawViews) : null;
    if (views !== null) positiveViews.push(views);
    const likes = Math.max(0, Math.round(Number(p.likeCount ?? p.likes) || 0));
    const comments = Math.max(0, Math.round(Number(p.commentCount ?? p.comments) || 0));
    const caption = cleanFullString(p.caption);
    const title = cleanFullString(p.customTitle || p.title || caption).slice(0, 90);
    const durationLabel = cleanFullString(p.durationLabel) || undefined;
    parsedPosts.push({
      shortcode,
      title: title || shortcode,
      captionSnippet: caption.slice(0, 140),
      views,
      likes,
      comments,
      ...(durationLabel ? { durationLabel } : {}),
      isVideo: p.isVideo !== false,
    });
  }

  if (parsedPosts.length === 0) return null;

  parsedPosts.sort((a, b) => {
    const va = a.views ?? 0;
    const vb = b.views ?? 0;
    if (vb !== va) return vb - va;
    return b.likes + b.comments * 3 - (a.likes + a.comments * 3);
  });

  const followersNum = Number(rec.followersCount ?? rec.followers ?? 0);
  return {
    handle,
    followersCount: Number.isFinite(followersNum) && followersNum > 0 ? Math.round(followersNum) : 0,
    medianViews: computeSimpleMedian(positiveViews),
    fetchedAt: cleanFullString(rec.fetchedAt ?? rec.updatedAt),
    topReels: parsedPosts.slice(0, 3),
  };
}

async function loadServerChannelPulseSummary(
  userId: string,
  _profileId: string,
  handleHint?: string
): Promise<ChannelPulsePromptSummary | null> {
  if (!userId || !isStudioSyncBackendConfigured()) return null;

  try {
    const rows = await listStudioRecordsByCollections(userId, ['instagram_pulse_cache'], 10);
    if (!rows || rows.length === 0) return null;

    const normalizedHint = normalizeHandle(handleHint).toLowerCase();
    let bestSummary: ChannelPulsePromptSummary | null = null;
    let bestTs = -1;

    for (const row of rows) {
      const summary = buildChannelPulsePromptSummaryFromSnapshot(row.payload);
      if (!summary) continue;
      if (normalizedHint && summary.handle.toLowerCase() === normalizedHint) {
        return summary;
      }
      const ts =
        Date.parse(summary.fetchedAt || '') ||
        Date.parse(typeof row.clientUpdatedAt === 'string' ? row.clientUpdatedAt : '') ||
        0;
      if (!bestSummary || ts >= bestTs) {
        bestSummary = summary;
        bestTs = ts;
      }
    }

    return bestSummary;
  } catch (err) {
    console.warn('[creatorBrain] Channel Pulse hydration skipped:', err);
    return null;
  }
}

function mergeDnaWithDbBaseline(
  dbDnaRaw: Record<string, unknown> | null,
  reqDnaRaw?: Record<string, unknown> | null
): BrainDnaSnapshot {
  if (!dbDnaRaw) {
    return normalizeBrainDnaSnapshot(reqDnaRaw);
  }

  const dbSnap = normalizeBrainDnaSnapshot(dbDnaRaw);
  if (!reqDnaRaw || Object.keys(reqDnaRaw).length === 0) {
    return dbSnap;
  }

  const reqObj = asRecord(reqDnaRaw);
  const reqPers = asRecord(reqObj?.personalization);
  const reqIdentity = asRecord(reqPers?.identityVoice);
  const reqGear = asRecord(reqPers?.gearFormat);
  const reqAi = asRecord(reqPers?.aiWorkspace);
  const reqVoiceDna = asRecord(reqObj?.voiceDna);
  const reqBrandIdentity = asRecord(reqObj?.brandIdentity);
  const reqSnap = normalizeBrainDnaSnapshot(reqDnaRaw);

  const dbObj = asRecord(dbDnaRaw);
  const dbBrandIdentity = asRecord(dbObj?.brandIdentity);

  const reqHasExplicitBrandName = Boolean(
    firstNonEmptyString(
      reqObj?.brandName,
      reqBrandIdentity?.brandName,
      reqObj?.name,
      reqSnap.handle
    )
  );
  const dbHasExplicitBrandName = Boolean(
    firstNonEmptyString(
      dbObj?.brandName,
      dbBrandIdentity?.brandName,
      dbObj?.name,
      dbSnap.handle
    )
  );
  const reqHasExplicitLang = Boolean(
    firstNonEmptyString(
      reqObj?.contentOutputLanguage,
      reqObj?.outputLanguage,
      reqIdentity?.contentOutputLanguage
    )
  );
  const rawReqWpm = Number(
    reqObj?.wpm ?? reqObj?.speakingPaceWpm ?? reqGear?.speakingPaceWpm ?? reqVoiceDna?.measuredWpm
  );
  const reqHasExplicitWpm = Number.isFinite(rawReqWpm) && rawReqWpm >= 60 && rawReqWpm <= 260;
  const reqHasExplicitViralMode = Boolean(
    firstNonEmptyString(reqObj?.viralPatternMode, reqAi?.viralPatternMode)
  );

  const reqHasExplicitAllocationMode =
    reqObj?.nicheAllocationMode === 'weighted' || reqObj?.nicheAllocationMode === 'balanced';
  const mergedPrimaryNiche = reqSnap.primaryNiche || dbSnap.primaryNiche;
  const mergedSecondaryNiches = sanitizeSecondaryNiches(
    reqSnap.secondaryNiches.length > 0 ? reqSnap.secondaryNiches : dbSnap.secondaryNiches,
    mergedPrimaryNiche
  );

  return {
    brandName: reqHasExplicitBrandName
      ? reqSnap.brandName
      : dbHasExplicitBrandName
        ? dbSnap.brandName
        : reqSnap.brandName,
    handle: reqSnap.handle || dbSnap.handle,
    primaryNiche: mergedPrimaryNiche,
    secondaryNiches: mergedSecondaryNiches,
    nicheAllocationMode: reqHasExplicitAllocationMode
      ? reqSnap.nicheAllocationMode
      : dbSnap.nicheAllocationMode,
    subNiches: reqSnap.subNiches.length > 0 ? reqSnap.subNiches : dbSnap.subNiches,
    targetAudience: reqSnap.targetAudience || dbSnap.targetAudience,
    coreOffers: reqSnap.coreOffers || dbSnap.coreOffers,
    toneOfVoice: reqSnap.toneOfVoice || dbSnap.toneOfVoice,
    gearFormat: reqSnap.gearFormat || dbSnap.gearFormat,
    nle: reqSnap.nle || dbSnap.nle,
    visualVibe: reqSnap.visualVibe || dbSnap.visualVibe,
    contentOutputLanguage: reqHasExplicitLang
      ? reqSnap.contentOutputLanguage
      : dbSnap.contentOutputLanguage,
    wpm: reqHasExplicitWpm ? reqSnap.wpm : dbSnap.wpm,
    tabooWords: normalizeStringList([...dbSnap.tabooWords, ...reqSnap.tabooWords], 30),
    viralPatternMode: reqHasExplicitViralMode
      ? reqSnap.viralPatternMode
      : dbSnap.viralPatternMode,
    filmingSlots: reqSnap.filmingSlots.length > 0 ? reqSnap.filmingSlots : dbSnap.filmingSlots,
    publishingFrequency: reqSnap.publishingFrequency || dbSnap.publishingFrequency,
    creatorMemoryRules: normalizeStringList(
      [...reqSnap.creatorMemoryRules, ...dbSnap.creatorMemoryRules],
      24
    ),
    dislikedFormats: normalizeStringList(
      [...dbSnap.dislikedFormats, ...reqSnap.dislikedFormats],
      20
    ),
    dislikedStyles: normalizeStringList(
      [...dbSnap.dislikedStyles, ...reqSnap.dislikedStyles],
      20
    ),
    dislikedArchetypes: normalizeStringList(
      [...dbSnap.dislikedArchetypes, ...reqSnap.dislikedArchetypes],
      20
    ),
  };
}

function normalizeTaxonomySelection(
  raw?: VideoTaxonomySelection | null
): VideoTaxonomySelection | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const formatId = normalizeVideoFormat(raw.formatId) || undefined;
  const styleId = normalizeEditingStyle(raw.styleId) || undefined;
  const archetypeId = normalizeContentArchetype(raw.archetypeId) || undefined;
  if (!formatId && !styleId && !archetypeId) return undefined;
  return {
    ...(formatId ? { formatId } : {}),
    ...(styleId ? { styleId } : {}),
    ...(archetypeId ? { archetypeId } : {}),
  };
}

export async function buildBrainContext(
  params: BuildBrainContextParams
): Promise<CreatorBrainContext> {
  const userId = cleanFullString(params.userId);
  const profileId = cleanFullString(params.profileId) || 'profile-primary';
  const retrieveFn = params.retrieveContextFn || retrieveViralPatternContext;
  const loadDnaFn = params.loadDbDnaFn || loadServerProfileDnaSnapshot;
  const loadWorkspaceFn = params.loadDbWorkspaceFn || loadServerWorkspaceSummary;
  const loadTasteFn =
    params.loadRadarTasteFn ||
    (async (uid: string, pid: string): Promise<RadarTastePromptSummary | null> => {
      try {
        const taste = await getRadarTasteProfile({
          userId: uid,
          profileId: pid,
          supabase: params.supabaseClient ?? undefined,
        });
        if (!taste || (taste.moreLikeThisCount === 0 && taste.lessLikeThisCount === 0)) return null;
        return {
          topFormats: (taste.summary?.topFormats || []).slice(0, 4),
          topTopics: [...(taste.summary?.topAngles || []), ...(taste.summary?.topClusters || [])].slice(0, 5),
          avoidFormats: Object.entries(taste.tasteVector?.formats || {})
            .filter(([, score]) => typeof score === 'number' && score < 0)
            .sort((a, b) => a[1] - b[1])
            .map(([fmt]) => fmt)
            .slice(0, 4),
          positiveCount: taste.moreLikeThisCount || 0,
          negativeCount: taste.lessLikeThisCount || 0,
        };
      } catch {
        return null;
      }
    });
  const loadPerfRulesFn =
    params.loadPerformanceRulesFn ||
    ((uid: string, pid: string) =>
      listVerifiedPerformanceRules({
        userId: uid,
        profileId: pid,
        limit: 5,
        supabase: params.supabaseClient ?? undefined,
      }));
  const loadEpisodicFn =
    params.loadEpisodicMemoriesFn ||
    ((uid: string, pid: string) =>
      listActiveEpisodicMemories({
        userId: uid,
        profileId: pid,
        limit: 6,
        supabase: params.supabaseClient ?? undefined,
      }));
  const loadVoiceRulesFn =
    params.loadVoicePlaybookRulesFn ||
    ((uid: string, pid: string) =>
      listActiveVoiceStyleRules({
        userId: uid,
        profileId: pid,
        limit: 4,
        supabase: params.supabaseClient ?? undefined,
      }));
  const loadChannelPulseFn =
    params.loadChannelPulseFn || loadServerChannelPulseSummary;
  const taxonomySelection = normalizeTaxonomySelection(params.taxonomySelection);
  const topicHint = cleanFullString(params.topicHint || params.goalHint || '');
  const reqHandleHint = normalizeHandle(
    firstNonEmptyString(
      asRecord(params.creatorDna)?.handle,
      asRecord(params.creatorDna)?.instagramHandle,
      asRecord(params.creatorDna)?.creatorHandle
    )
  );

  const cacheKey = userId ? buildBrainCacheKey(userId, profileId) : '';
  const now = Date.now();
  const cached =
    cacheKey && !params.bypassCache ? brainContextCache.get(cacheKey) : undefined;

  if (cached && cached.expiresAt > now) {
    const dna = mergeDnaWithDbBaseline(cached.dbDnaRaw, params.creatorDna);
    const workspaceSummary = params.workspaceSummary ?? cached.dbWorkspaceSummary ?? undefined;
    return {
      userId,
      profileId,
      taskType: params.taskType,
      dna,
      playbook: cached.playbook,
      personalWinners: cached.personalWinners,
      nichePatterns: cached.nichePatterns,
      ...(workspaceSummary ? { workspaceSummary } : {}),
      ...(cached.radarTasteSummary ? { radarTasteSummary: cached.radarTasteSummary } : {}),
      ...(cached.channelPulseSummary ? { channelPulseSummary: cached.channelPulseSummary } : {}),
      verifiedPerformanceRules: cached.verifiedPerformanceRules,
      episodicMemories: cached.episodicMemories,
      voicePlaybookRules: cached.voicePlaybookRules,
      ...(taxonomySelection ? { taxonomySelection } : {}),
      ...(topicHint ? { topicHint } : {}),
      playbookStatus: cached.playbookStatus,
    };
  }

  if (cached && cached.expiresAt <= now && cacheKey) {
    brainContextCache.delete(cacheKey);
  }

  let dbDnaRaw: Record<string, unknown> | null = null;
  let dbWorkspaceSummary: CreatorBrainWorkspaceSummary | null = null;
  let radarTasteSummary: RadarTastePromptSummary | null = null;
  let channelPulseSummary: ChannelPulsePromptSummary | null = null;
  let verifiedPerformanceRules: EpisodicMemoryRow[] = [];
  let episodicMemories: EpisodicMemoryRow[] = [];
  let voicePlaybookRules: ScriptPlaybookRule[] = [];

  if (userId) {
    const [dnaRes, wsRes, tasteRes, perfRes, episodicRes, voiceRes, pulseRes] = await Promise.all([
      loadDnaFn(userId, profileId).catch(() => null),
      params.workspaceSummary !== undefined
        ? Promise.resolve(null)
        : loadWorkspaceFn(userId, profileId).catch(() => null),
      loadTasteFn(userId, profileId).catch(() => null),
      loadPerfRulesFn(userId, profileId).catch(() => [] as EpisodicMemoryRow[]),
      loadEpisodicFn(userId, profileId).catch(() => [] as EpisodicMemoryRow[]),
      loadVoiceRulesFn(userId, profileId).catch(() => [] as ScriptPlaybookRule[]),
      loadChannelPulseFn(userId, profileId, reqHandleHint || undefined).catch(() => null),
    ]);
    dbDnaRaw = dnaRes;
    dbWorkspaceSummary = wsRes;
    radarTasteSummary = tasteRes;
    verifiedPerformanceRules = Array.isArray(perfRes) ? perfRes : [];
    episodicMemories = Array.isArray(episodicRes) ? episodicRes : [];
    voicePlaybookRules = Array.isArray(voiceRes) ? voiceRes : [];
    channelPulseSummary = pulseRes;
  }

  const dna = mergeDnaWithDbBaseline(dbDnaRaw, params.creatorDna);
  // If userId had a DNA handle in DB that differed from request hint, re-query pulse only when needed
  if (
    userId &&
    !reqHandleHint &&
    dna.handle &&
    channelPulseSummary &&
    channelPulseSummary.handle.toLowerCase() !== dna.handle.toLowerCase()
  ) {
    const matchedPulse = await loadChannelPulseFn(userId, profileId, dna.handle).catch(() => null);
    if (matchedPulse && matchedPulse.handle.toLowerCase() === dna.handle.toLowerCase()) {
      channelPulseSummary = matchedPulse;
    }
  }
  const workspaceSummary = params.workspaceSummary ?? dbWorkspaceSummary ?? undefined;
  const activeNiches = [dna.primaryNiche, ...dna.secondaryNiches].filter(Boolean);

  try {
    const retrieved = await retrieveFn({
      userId,
      profileId,
      formatHint: taxonomySelection?.formatId || params.formatHint,
      goalHint: params.goalHint,
      activeNiches,
      topicHint: topicHint || undefined,
      supabaseClient: params.supabaseClient,
    });

    const playbook = retrieved?.playbook || null;
    const personalWinners = Array.isArray(retrieved?.personalWinners)
      ? retrieved.personalWinners
      : [];
    const rawNichePatterns = Array.isArray(retrieved?.nichePatterns)
      ? retrieved.nichePatterns
      : [];
    const nichePatterns = rawNichePatterns.filter((item) => {
      if (item.views === undefined || item.views === null) return true;
      return Number(item.views) >= MIN_PATTERN_VIEWS_FLOOR;
    });

    const hasLearnedData =
      Boolean(playbook) || personalWinners.length > 0 || nichePatterns.length > 0;
    const playbookStatus: 'active' | 'empty' | 'unavailable' = hasLearnedData ? 'active' : 'empty';

    if (cacheKey) {
      setBrainCacheEntry(cacheKey, {
        playbook,
        personalWinners,
        nichePatterns,
        playbookStatus,
        dbDnaRaw,
        dbWorkspaceSummary,
        radarTasteSummary,
        channelPulseSummary,
        verifiedPerformanceRules,
        episodicMemories,
        voicePlaybookRules,
        expiresAt: Date.now() + BRAIN_CACHE_TTL_MS,
      });
    }

    return {
      userId,
      profileId,
      taskType: params.taskType,
      dna,
      playbook,
      personalWinners,
      nichePatterns,
      ...(workspaceSummary ? { workspaceSummary } : {}),
      ...(radarTasteSummary ? { radarTasteSummary } : {}),
      ...(channelPulseSummary ? { channelPulseSummary } : {}),
      verifiedPerformanceRules,
      episodicMemories,
      voicePlaybookRules,
      ...(taxonomySelection ? { taxonomySelection } : {}),
      ...(topicHint ? { topicHint } : {}),
      playbookStatus,
    };
  } catch (err) {
    console.warn('[creatorBrain] Playbook retrieval failed, degrading gracefully:', err);
    return {
      userId,
      profileId,
      taskType: params.taskType,
      dna,
      playbook: null,
      personalWinners: [],
      nichePatterns: [],
      ...(workspaceSummary ? { workspaceSummary } : {}),
      ...(radarTasteSummary ? { radarTasteSummary } : {}),
      ...(channelPulseSummary ? { channelPulseSummary } : {}),
      verifiedPerformanceRules,
      episodicMemories,
      ...(taxonomySelection ? { taxonomySelection } : {}),
      ...(topicHint ? { topicHint } : {}),
      playbookStatus: 'unavailable',
    };
  }
}

function scrubPromptLine(text: unknown, tabooWords: string[], maxLen = 220): string {
  const plain = stripMarkdownPlainText(typeof text === 'string' ? text : '');
  if (!plain) return '';
  const safe =
    tabooWords.length > 0 ? sanitizeTabooWordsDeterministic(plain, tabooWords).text : plain;
  return safe.slice(0, maxLen).trim();
}

function foldForPillarMatch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/gi, 'ss')
    .toLowerCase()
    .trim();
}

function scorePillarBreakdownMatch(
  breakdown: NichePillarBreakdown,
  topicHint: string
): number {
  const cleanTopic = foldForPillarMatch(topicHint);
  if (!cleanTopic) return 0;

  const pillarLower = foldForPillarMatch(breakdown.niche || '');
  let score = 0;
  if (pillarLower && cleanTopic.includes(pillarLower)) {
    score += 40;
  }

  const STOP = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'about', 'into',
    'how', 'what', 'why', 'when', 'where', 'video', 'reel', 'script', 'hook', 'idea',
    'для', 'как', 'что', 'или', 'про', 'без', 'und', 'der', 'die', 'das', 'für', 'fur',
    'pentru', 'despre', 'para', 'con', 'pour', 'avec', 'per', 'che', 'com',
  ]);
  const topicWords = Array.from(
    new Set(
      cleanTopic
        .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP.has(w))
    )
  );
  if (topicWords.length === 0) return score;

  const nicheWords = pillarLower
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  const metaHaystack = foldForPillarMatch(
    [
      pillarLower,
      ...(breakdown.topFormats || []),
      ...(breakdown.winningHooks || []),
      breakdown.angleNotes || '',
    ].join(' ')
  );

  for (const w of topicWords) {
    if (nicheWords.some((nw) => nw === w || nw.includes(w) || w.includes(nw))) {
      score += 18;
    } else if (metaHaystack.includes(w)) {
      score += 6;
    }
  }
  return score;
}

function rankPillarBreakdownsForTopic(
  breakdowns: NichePillarBreakdown[] | undefined,
  topicHint?: string,
  primaryNiche?: string
): { ordered: NichePillarBreakdown[]; matchedTopPillar: NichePillarBreakdown | null } {
  if (!Array.isArray(breakdowns) || breakdowns.length === 0) {
    return { ordered: [], matchedTopPillar: null };
  }
  const cleanHint = cleanFullString(topicHint || '');
  if (!cleanHint) {
    // Default order: primary niche first, then remaining pillars
    const primaryLower = cleanFullString(primaryNiche || '').toLowerCase();
    const sorted = [...breakdowns].sort((a, b) => {
      const aPrimary = a.niche.toLowerCase() === primaryLower ? 1 : 0;
      const bPrimary = b.niche.toLowerCase() === primaryLower ? 1 : 0;
      if (bPrimary !== aPrimary) return bPrimary - aPrimary;
      return (b.videoCount || 0) - (a.videoCount || 0);
    });
    return { ordered: sorted, matchedTopPillar: null };
  }

  const scored = breakdowns.map((b, idx) => ({
    b,
    idx,
    score: scorePillarBreakdownMatch(b, cleanHint),
  }));
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.idx - b.idx;
  });

  const best = scored[0];
  return {
    ordered: scored.map((s) => s.b),
    matchedTopPillar: best && best.score >= 12 ? best.b : null,
  };
}

function formatPlaybookSliceForTask(context: CreatorBrainContext): string[] {
  const { playbook, personalWinners, nichePatterns, taskType, dna } = context;
  const taboo = dna.tabooWords;
  const lines: string[] = [];

  if (context.playbookStatus !== 'active') {
    lines.push(
      `LEARNED NICHE PLAYBOOK STATUS: ${context.playbookStatus.toUpperCase()} (rely strictly on verified Creator DNA and source facts).`
    );
    return lines;
  }

  const pb = playbook;

  const includeFullFormats =
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'video_analyzer';

  const includeHooks =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'hook_bank' ||
    taskType === 'carousels' ||
    taskType === 'repurpose';

  const includeStructure = taskType === 'script_studio';

  const includeRetention =
    taskType === 'script_studio' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'ig_stories' ||
    taskType === 'storyboard' ||
    taskType === 'video_analyzer';

  const includeVisualRules = taskType === 'carousels' || taskType === 'storyboard';

  const includeDelivery =
    taskType === 'script_studio' ||
    taskType === 'ig_stories' ||
    taskType === 'video_analyzer' ||
    taskType === 'voice_mirror';

  const includeCtas =
    taskType === 'script_studio' ||
    taskType === 'agent_board' ||
    taskType === 'carousels' ||
    taskType === 'ig_stories' ||
    taskType === 'repurpose';

  const includeAntiPatterns =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'hook_bank' ||
    taskType === 'carousels' ||
    taskType === 'repurpose' ||
    taskType === 'video_analyzer';

  const includePersonalWinners =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'hook_bank' ||
    taskType === 'voice_mirror';

  if (pb) {
    const { ordered: rankedPillars, matchedTopPillar } = rankPillarBreakdownsForTopic(
      pb.pillar_breakdowns,
      context.topicHint,
      dna.primaryNiche || pb.niche_label
    );

    if (rankedPillars.length > 0) {
      if (matchedTopPillar) {
        lines.push(
          `MATCHED NICHE PILLAR FOCUS (PRIORITIZE FOR CURRENT TOPIC — "${scrubPromptLine(matchedTopPillar.niche, taboo, 60)}"):`
        );
      } else if (rankedPillars.length > 1) {
        lines.push('ACTIVE NICHE PILLAR BREAKDOWNS (PRIMARY + SECONDARY PILLARS):');
      }

      if (matchedTopPillar || rankedPillars.length > 1) {
        rankedPillars.slice(0, 4).forEach((pillar, idx) => {
          const formatsStr = (pillar.topFormats || []).slice(0, 3).join(', ');
          const hooksStr = (pillar.winningHooks || [])
            .slice(0, 2)
            .map((h) => scrubPromptLine(h, taboo, 90))
            .filter(Boolean)
            .join(' | ');
          const angleStr = scrubPromptLine(pillar.angleNotes, taboo, 140);
          lines.push(
            `${idx + 1}. [${scrubPromptLine(pillar.niche, taboo, 50)} · ${pillar.videoCount} videos]${formatsStr ? ` Formats: ${formatsStr}` : ''}${hooksStr ? ` | Hooks: ${hooksStr}` : ''}${angleStr ? ` | Angle: ${angleStr}` : ''}`
          );
        });
      }
    }

    lines.push(
      `LEARNED ${pb.videos_analyzed || 30}-VIDEO PLAYBOOK SLICE (MECHANICS ONLY — ZERO OTHER-NICHE NOUNS):`
    );

    if (includeFullFormats && pb.top_formats?.length) {
      const formatted = pb.top_formats
        .slice(0, 3)
        .map((f) => `${f.format_subtype} (${scrubPromptLine(f.why_it_wins, taboo, 90)})`)
        .join(' | ');
      if (formatted) lines.push(`- Top Formats: ${formatted}`);
    }

    if (includeStructure && pb.personalized_script_structure?.length) {
      const steps = pb.personalized_script_structure
        .slice(0, 6)
        .map((s) => `${s.time_window} ${s.role}: ${scrubPromptLine(s.instruction, taboo, 100)}`)
        .join(' -> ');
      if (steps) lines.push(`- Script Structure: ${steps}`);
    }

    if (includeHooks && pb.winning_hook_patterns?.length) {
      const hooks = pb.winning_hook_patterns
        .slice(0, 3)
        .map((h) => `[${h.hook_type}] ${scrubPromptLine(h.spoken_template, taboo, 110)}`)
        .join(' | ');
      if (hooks) lines.push(`- Winning Hook Mechanics: ${hooks}`);
    }

    if (includeRetention && pb.retention_rules?.length) {
      const retention = pb.retention_rules
        .slice(0, 4)
        .map((r) => scrubPromptLine(r, taboo, 110))
        .filter(Boolean)
        .join(' ; ');
      if (retention) lines.push(`- Retention Mechanics: ${retention}`);
    }

    if (includeVisualRules && pb.visual_and_text_rules?.length) {
      const visual = pb.visual_and_text_rules
        .slice(0, 4)
        .map((r) => scrubPromptLine(r, taboo, 110))
        .filter(Boolean)
        .join(' ; ');
      if (visual) lines.push(`- Visual & Text Rules: ${visual}`);
    }

    if (includeDelivery && pb.spoken_delivery_profile) {
      const d = pb.spoken_delivery_profile;
      const pacing = [
        d.target_wpm_range ? `WPM ${scrubPromptLine(d.target_wpm_range, taboo, 40)}` : '',
        d.sentence_rhythm ? scrubPromptLine(d.sentence_rhythm, taboo, 90) : '',
        d.tone_alignment ? scrubPromptLine(d.tone_alignment, taboo, 90) : '',
      ]
        .filter(Boolean)
        .join(' | ');
      if (pacing) lines.push(`- Spoken Delivery Profile: ${pacing}`);
    }

    if (includeCtas && pb.cta_playbook?.length) {
      const ctas = pb.cta_playbook
        .slice(0, 3)
        .map((c) => `[${c.cta_type} · ${c.timing}] ${scrubPromptLine(c.pattern, taboo, 100)}`)
        .join(' | ');
      if (ctas) lines.push(`- CTA Playbook: ${ctas}`);
    }

    if (includeAntiPatterns && pb.anti_patterns?.length) {
      const anti = pb.anti_patterns
        .slice(0, 3)
        .map((a) => scrubPromptLine(a, taboo, 100))
        .filter(Boolean)
        .join(' ; ');
      if (anti) lines.push(`- Anti-Patterns to Avoid: ${anti}`);
    }
  }

  if (includePersonalWinners && personalWinners.length > 0) {
    lines.push('PERSONAL WINNERS (CREATOR PROVEN HITS — HIGHEST WEIGHT):');
    personalWinners.slice(0, 2).forEach((w, idx) => {
      const hookLine = scrubPromptLine(
        w.hook_breakdown?.spoken_line_pattern || w.skeleton_title,
        taboo,
        120
      );
      const why = scrubPromptLine(w.why_it_worked, taboo, 120);
      lines.push(`${idx + 1}. [${w.format_subtype}] Hook: ${hookLine} | Why: ${why}`);
    });
  }

  if ((taskType === 'script_studio' || taskType === 'hook_bank') && nichePatterns.length > 0) {
    lines.push('REUSABLE STRUCTURAL SKELETONS (>= 25K VIEWS, MECHANICS ONLY):');
    nichePatterns.slice(0, 2).forEach((item, idx) => {
      const m = item.mechanics_json;
      if (!m) return;
      const hook = scrubPromptLine(m.hook_breakdown?.spoken_line_pattern || '', taboo, 90);
      lines.push(
        `${idx + 1}. [${m.format_subtype}] ${scrubPromptLine(m.skeleton_title, taboo, 80)} | Hook: ${hook} | Payoff: ${m.payoff_timestamp}`
      );
    });
  }

  return lines;
}

function buildTaskBehaviorContract(
  context: CreatorBrainContext,
  options?: CompileBrainPromptBlockOptions
): string {
  const { taskType, dna } = context;
  const modeRule =
    dna.viralPatternMode === 'strict_lock'
      ? 'STYLE LOCK (STRICT LOCK): Follow the creator’s active blueprint/structure verbatim with zero unsolicited structural critique.'
      : dna.viralPatternMode === 'full_viral_remix'
        ? 'STYLE LOCK (FULL VIRAL REMIX): Freely adapt hook timing, beat pacing, and visual resets around top winning structures while obeying saved gear, tone, language, and taboo words.'
        : options?.structuredJsonMode
          ? 'STYLE LOCK (RESPECT & DEBATE — STRUCTURED JSON): Honor the creator’s structure, tone, and gear verbatim inside the JSON payload. Do NOT append any "Creative Director Check" or meta-commentary to title, subtitle, spokenText, or any JSON field.'
          : 'STYLE LOCK (RESPECT & DEBATE): Honor the creator’s structure, tone, and gear first; when useful, append a concise 2–3 sentence Creative Director Check noting one structural improvement option.';

  switch (taskType) {
    case 'script_studio':
      return [
        'TASK CONTRACT — SCRIPT STUDIO:',
        `- ${modeRule}`,
        '- Separate spoken dialogue cleanly from visual/delivery cues so spoken runtime is accurately verifiable.',
        '- Never overwrite creator preferences or inject unowned camera gear.',
      ].join('\n');

    case 'brainstorm':
      return [
        'TASK CONTRACT — BRAINSTORM:',
        '- Match the creator’s exact Tone of Voice and saved gear without forcing aggressive contrarian framing.',
        '- NEVER use clichéd "secret sauce" phrasing or invent unrelated niche concepts.',
      ].join('\n');

    case 'global_agent':
      return [
        'TASK CONTRACT — GLOBAL AI AGENT:',
        `- ${modeRule}`,
        '- Obey exact requested item counts (1 item = 1 item, zero bonus structures/hooks).',
        '- Conversational drafting is READ-ONLY by default unless explicit persistence is triggered.',
        '- Cite ONLY verified workspace items present in WORKSPACE SNAPSHOT.',
        buildCanonicalRouteManifestPrompt(),
      ].join('\n');

    case 'agent_board':
      return [
        'TASK CONTRACT — AI AGENT BOARD:',
        '- Cite ONLY verified workspace titles, notes, and connected board cards.',
        '- Clearly distinguish verified workspace facts from new creative suggestions.',
        buildCanonicalRouteManifestPrompt(),
      ].join('\n');

    case 'hook_bank':
      return [
        'TASK CONTRACT — HOOK BANK:',
        '- Ground every hook adaptation strictly in the creator’s real niche, topic, and Core Offers.',
        '- Never invent transformation metrics, fake ROI percentages, or unverified backstories.',
      ].join('\n');

    case 'carousels':
      return [
        'TASK CONTRACT — CAROUSELS:',
        '- Strictly obey the exact requested slide count.',
        `- Use ONLY the active handle (${dna.handle ? `@${dna.handle}` : 'creator’s active handle'}) in watermarks/footers.`,
        '- Apply non-filmmaking emoji hygiene and never leak camera gear clichés unless relevant.',
      ].join('\n');

    case 'ig_stories':
      return [
        'TASK CONTRACT — STORY STUDIO (INSTAGRAM STORIES):',
        '- Write in native conversational IG Story tap-through pacing (short, natural human frames; max 1–2 scannable on-screen lines per frame).',
        `- STRICT GEAR BOUNDARY: Keep visualDirection strictly filmable with "${dna.gearFormat || 'a smartphone in natural light'}" — NEVER invent unowned cinema cameras, gimbals, drones, or studio lighting rigs.`,
        `- SPOKEN PACING: Only write spokenScript for talking-head frames (~10–15s max at ${dna.wpm || 150} WPM); leave spokenScript empty/null for static photos and silent B-roll frames.`,
        '- RESTRAINED NATIVE STICKERS: Place 1–3 native IG stickers total across the arc where they drive genuine taps/replies — never spam every frame.',
        '- ZERO FABRICATION & ZERO BOILERPLATE: Never invent fake client results, metrics, or spammy DM-funnel hype unless explicitly grounded in Creator DNA or user context.',
      ].join('\n');

    case 'repurpose':
      return [
        'TASK CONTRACT — REPURPOSE:',
        '- STRICT SOURCE GROUNDING: Adapt ONLY facts, steps, claims, and timelines explicitly present in the creator’s source script.',
        '- NEVER invent extra steps, prep/cure times, or unsupported claims when converting across platforms.',
      ].join('\n');

    case 'storyboard':
      return [
        'TASK CONTRACT — STORYBOARD:',
        `- STRICT GEAR & NLE CONSTRAINT: Design shots strictly for "${dna.gearFormat || 'creator’s saved gear'}" and editing workflows for "${dna.nle || 'saved NLE'}".`,
        '- If the setup is phone-only or minimal, keep framing mobile/static—NEVER invent cinema focal lengths, motorized sliders, or unowned cameras.',
      ].join('\n');

    case 'video_analyzer':
      return [
        'TASK CONTRACT — VIDEO ANALYZER:',
        '- Benchmark ONLY real extracted frames, timings, and spoken transcripts against the learned playbook.',
        '- NEVER fabricate scenes, visual cuts, color grading, or lighting when frames or transcript are missing.',
      ].join('\n');

    case 'voice_mirror':
      return [
        'TASK CONTRACT — VOICE MIRROR:',
        '- Match the exact facts, sentence rhythm, and vocabulary of the creator’s pasted sample.',
        '- NEVER shift topics, invent failure stories, or claim a measured WPM without timed audio verification.',
      ].join('\n');
  }
}

export function compileBrainPromptBlock(
  context: CreatorBrainContext,
  options?: CompileBrainPromptBlockOptions
): string {
  const { dna } = context;

  const effectiveOutputLanguage =
    dna.contentOutputLanguage ||
    (options?.resolvedLanguage ? String(options.resolvedLanguage).trim() : '');
  const tabooRuleSuffix =
    dna.tabooWords.length > 0
      ? ` NEVER output any taboo phrase or variant: ${dna.tabooWords.join(', ')}.`
      : '';

  const universalManners = [
    'YOUTUMAX CREATOR BRAIN — UNIVERSAL OPERATING RULES:',
    '1. IMMUTABLE USER TRUTH > PLAYBOOK: Saved Creator DNA (gear, NLE, tone, core offers, output language, filming slots, taboo words) ALWAYS overrides learned playbook heuristics.',
    '2. ZERO OTHER-NICHE LEAKAGE: Transfer ONLY structural pacing, hooks, and retention mechanics from the playbook—never copy external brands, products, or niche nouns.',
    effectiveOutputLanguage
      ? `3. STRICT LANGUAGE & TABOO PURITY: Write strictly in ${effectiveOutputLanguage} (zero unrequested translations).${tabooRuleSuffix}`
      : `3. STRICT LANGUAGE & TABOO PURITY: Match the active language directive and the user's conversation language natively (zero unrequested translations).${tabooRuleSuffix}`,
    buildAntiFabricationAndGroundingPrompt(),
  ].join('\n');

  const dnaLines: string[] = ['ACTIVE CREATOR DNA SNAPSHOT (IMMUTABLE SOURCE OF TRUTH):'];
  if (dna.brandName) dnaLines.push(`- Brand: ${dna.brandName}`);
  if (dna.handle) dnaLines.push(`- Handle: @${dna.handle}`);
  if (dna.primaryNiche) dnaLines.push(`- Primary Niche: ${dna.primaryNiche}`);
  if (dna.secondaryNiches.length > 0) {
    dnaLines.push(
      `- Secondary Niches (${dna.nicheAllocationMode} split): ${dna.secondaryNiches.join(', ')}`
    );
  }
  if (dna.subNiches.length > 0) dnaLines.push(`- Sub-Niches: ${dna.subNiches.join(', ')}`);
  if (dna.targetAudience) dnaLines.push(`- Target Audience: ${dna.targetAudience}`);
  if (dna.coreOffers) dnaLines.push(`- Core Offers: ${dna.coreOffers}`);
  if (dna.toneOfVoice) dnaLines.push(`- Tone of Voice: ${dna.toneOfVoice}`);
  if (dna.gearFormat) dnaLines.push(`- Saved Gear & Format: ${dna.gearFormat}`);
  if (dna.nle) dnaLines.push(`- Editing Software (NLE): ${dna.nle}`);
  if (dna.visualVibe) dnaLines.push(`- Visual Vibe: ${dna.visualVibe}`);
  if (effectiveOutputLanguage) dnaLines.push(`- Output Language: ${effectiveOutputLanguage}`);
  dnaLines.push(`- Speaking Pace: ${dna.wpm} WPM`);
  if (dna.publishingFrequency) dnaLines.push(`- Publishing Cadence: ${dna.publishingFrequency}`);
  if (dna.filmingSlots.length > 0) dnaLines.push(`- Filming Slots: ${dna.filmingSlots.join(', ')}`);
  if (dna.creatorMemoryRules.length > 0) {
    const cleanRules = dna.creatorMemoryRules
      .map((r) => scrubPromptLine(r, dna.tabooWords, 180))
      .filter(Boolean)
      .slice(0, 12);
    if (cleanRules.length > 0) {
      dnaLines.push(`- Creator Memory Rules: ${cleanRules.join(' | ')}`);
    }
  }

  const formatLabelById = new Map<string, string>(
    VIDEO_DELIVERY_FORMATS.map((f) => [f.id, f.label])
  );
  const styleLabelById = new Map<string, string>(
    VIDEO_EDITING_STYLES.map((s) => [s.id, s.label])
  );
  const archetypeLabelById = new Map<string, string>(
    VIDEO_CONTENT_ARCHETYPES.map((a) => [a.id, a.label])
  );

  const selectedFormatId = normalizeVideoFormat(context.taxonomySelection?.formatId);
  const selectedStyleId = normalizeEditingStyle(context.taxonomySelection?.styleId);
  const selectedArchetypeId = normalizeContentArchetype(context.taxonomySelection?.archetypeId);

  const learnedDislikesLines: string[] = [];
  if (
    dna.dislikedFormats.length > 0 ||
    dna.dislikedStyles.length > 0 ||
    dna.dislikedArchetypes.length > 0
  ) {
    learnedDislikesLines.push('LEARNED CREATOR DISLIKES (AVOID UNLESS EXPLICITLY OVERRIDDEN):');
    if (dna.dislikedFormats.length > 0) {
      const labels = dna.dislikedFormats.map((id) => formatLabelById.get(id) || id);
      learnedDislikesLines.push(`- Avoid these video formats: ${labels.join(', ')}.`);
    }
    if (dna.dislikedStyles.length > 0) {
      const labels = dna.dislikedStyles.map((id) => styleLabelById.get(id) || id);
      learnedDislikesLines.push(`- Avoid these editing styles: ${labels.join(', ')}.`);
    }
    if (dna.dislikedArchetypes.length > 0) {
      const labels = dna.dislikedArchetypes.map((id) => archetypeLabelById.get(id) || id);
      learnedDislikesLines.push(`- Avoid these content archetypes: ${labels.join(', ')}.`);
    }

    const overriddenLabels: string[] = [];
    if (selectedFormatId && dna.dislikedFormats.includes(selectedFormatId)) {
      overriddenLabels.push(formatLabelById.get(selectedFormatId) || selectedFormatId);
    }
    if (selectedStyleId && dna.dislikedStyles.includes(selectedStyleId)) {
      overriddenLabels.push(styleLabelById.get(selectedStyleId) || selectedStyleId);
    }
    if (selectedArchetypeId && dna.dislikedArchetypes.includes(selectedArchetypeId)) {
      overriddenLabels.push(archetypeLabelById.get(selectedArchetypeId) || selectedArchetypeId);
    }
    if (overriddenLabels.length > 0) {
      learnedDislikesLines.push(
        `- SINGLE-GENERATION OVERRIDE ACTIVE: The creator manually selected ${overriddenLabels.join(', ')} in the format/style dropdown for this specific generation. Follow that explicit manual dropdown selection for this single generation ONLY, without treating it as a change to their saved dislikes.`
      );
    }
  }

  const tasteLines: string[] = [];
  if (context.radarTasteSummary) {
    const t = context.radarTasteSummary;
    const parts: string[] = [];
    if (t.topFormats.length > 0) parts.push(`Favored Formats: ${t.topFormats.join(', ')}`);
    if (t.topTopics.length > 0) parts.push(`Top Clusters: ${t.topTopics.join(', ')}`);
    if (t.avoidFormats.length > 0) parts.push(`Avoided Formats: ${t.avoidFormats.join(', ')}`);
    if (parts.length > 0) {
      tasteLines.push(
        `RADAR TASTE DNA (${t.positiveCount} likes / ${t.negativeCount} hides): ${parts.join(' | ')}`
      );
    }
  }

  const workspaceLines: string[] = [];
  if (tasteLines.length > 0) {
    workspaceLines.push(...tasteLines);
  }
  if (!options?.skipWorkspaceContext && context.workspaceSummary) {
    const ws = context.workspaceSummary;
    const hasTitles = Boolean(ws.recentScriptTitles && ws.recentScriptTitles.length > 0);
    const hasSlots = Boolean(ws.upcomingFilmingSlots && ws.upcomingFilmingSlots.length > 0);
    const hasCounts = typeof ws.notesCount === 'number' || typeof ws.scriptsCount === 'number';
    if (hasTitles || hasSlots || hasCounts) {
      workspaceLines.push('WORKSPACE CONTEXT:');
      if (hasCounts) {
        workspaceLines.push(
          `- Workspace Totals: Notes=${ws.notesCount ?? 0}, Scripts=${ws.scriptsCount ?? 0}`
        );
      }
      if (hasTitles) {
        workspaceLines.push(
          `- Recent Scripts: ${ws.recentScriptTitles!.slice(0, 5).join(' | ')}`
        );
      }
      if (hasSlots) {
        workspaceLines.push(
          `- Upcoming Filming Slots: ${ws.upcomingFilmingSlots!.slice(0, 3).join(' | ')}`
        );
      }
    }
  }

  const taskContract = buildTaskBehaviorContract(context, options);
  const taxonomyBlock = getTaxonomyPromptBlock(context.taxonomySelection);
  const playbookSlice = formatPlaybookSliceForTask(context).join('\n');

  const perfRulesList = Array.isArray(context.verifiedPerformanceRules)
    ? context.verifiedPerformanceRules
    : [];
  const perfRulesBlock =
    !options?.skipPerformanceRules && perfRulesList.length > 0
      ? formatPerformanceRulesPromptBlock(perfRulesList, 5)
      : '';

  const perfRuleKeys = new Set(
    perfRulesList.map((r) => r.id || r.fact_key).filter(Boolean)
  );
  const nonPerfEpisodicList = (
    Array.isArray(context.episodicMemories) ? context.episodicMemories : []
  ).filter(
    (m) =>
      m.category !== 'winning_pattern' &&
      m.category !== 'flop_guardrail' &&
      !perfRuleKeys.has(m.id || m.fact_key)
  );
  const episodicBlock =
    !options?.skipEpisodicMemories && nonPerfEpisodicList.length > 0
      ? formatEpisodicMemoriesPromptBlock(nonPerfEpisodicList)
      : '';

  const voiceRulesList = Array.isArray(context.voicePlaybookRules)
    ? context.voicePlaybookRules
    : [];
  const voicePlaybookBlock =
    !options?.skipVoicePlaybookRules && voiceRulesList.length > 0
      ? formatVoicePlaybookRulesPromptBlock(voiceRulesList, 4)
      : '';

  const pulseLines: string[] = [];
  const includeChannelPulse =
    context.channelPulseSummary &&
    context.channelPulseSummary.topReels.length > 0 &&
    (context.taskType === 'script_studio' ||
      context.taskType === 'brainstorm' ||
      context.taskType === 'global_agent' ||
      context.taskType === 'agent_board' ||
      context.taskType === 'hook_bank' ||
      context.taskType === 'repurpose' ||
      context.taskType === 'voice_mirror');
  if (includeChannelPulse && context.channelPulseSummary) {
    const cp = context.channelPulseSummary;
    const headerParts = [
      `@${cp.handle}`,
      cp.followersCount > 0 ? `${cp.followersCount.toLocaleString()} followers` : '',
      cp.medianViews !== null ? `median ${cp.medianViews.toLocaleString()} views` : '',
    ].filter(Boolean);
    pulseLines.push(`LATEST CHANNEL PULSE WINNERS (${headerParts.join(' · ')}):`);
    cp.topReels.slice(0, 3).forEach((reel, idx) => {
      const stats = [
        reel.views !== null ? `${reel.views.toLocaleString()} views` : '',
        reel.likes > 0 ? `${reel.likes.toLocaleString()} likes` : '',
        reel.comments > 0 ? `${reel.comments} comments` : '',
        reel.durationLabel || '',
      ]
        .filter(Boolean)
        .join(', ');
      const titleText = scrubPromptLine(reel.title || reel.captionSnippet || reel.shortcode, dna.tabooWords, 100);
      pulseLines.push(`${idx + 1}. "${titleText}"${stats ? ` (${stats})` : ''}`);
    });
  }

  return [
    universalManners,
    dnaLines.join('\n'),
    learnedDislikesLines.join('\n'),
    voicePlaybookBlock,
    perfRulesBlock,
    episodicBlock,
    taskContract,
    taxonomyBlock,
    pulseLines.join('\n'),
    workspaceLines.join('\n'),
    playbookSlice,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function stripResidualMarkdownHeadingLines(rawText: string): string {
  const codeBlocks: string[] = [];
  let protectedText = rawText.replace(/```[\s\S]*?```/g, (block) => {
    const token = `__CB_HEADING_PROTECT_${codeBlocks.length}__`;
    codeBlocks.push(block);
    return token;
  });

  protectedText = protectedText
    .split('\n')
    .map((line) => line.replace(/^\s*#{1,6}\s+/, ''))
    .join('\n');

  return protectedText.replace(
    /__CB_HEADING_PROTECT_(\d+)__/g,
    (_m, idx) => codeBlocks[Number(idx)] || ''
  );
}

export function applyBrainPolicy(
  text: string,
  context: CreatorBrainContext,
  options?: {
    allowTabooRecall?: boolean;
    stripMarkdownHeadings?: boolean;
    targetSeconds?: number;
  }
): {
  text: string;
  tabooHits: string[];
  hygieneApplied: boolean;
  spokenStats?: { words: number; estimatedSeconds: number };
} {
  const original = typeof text === 'string' ? text : '';
  const tabooWords = context.dna.tabooWords || [];
  const shouldEnforceTaboo = !options?.allowTabooRecall && tabooWords.length > 0;

  const tabooHits = shouldEnforceTaboo
    ? scanTextForTabooWords(original, tabooWords)
    : [];

  let current = original;

  if (shouldEnforceTaboo && tabooHits.length > 0) {
    current = sanitizeTabooWordsDeterministic(
      current,
      tabooWords,
      context.dna.contentOutputLanguage || undefined
    ).text;
  }

  const beforeHygiene = current;
  current = sanitizeAgentOutputHygiene(current);

  if (options?.stripMarkdownHeadings) {
    current = stripResidualMarkdownHeadingLines(current);
  }

  // Re-verify taboo purity after hygiene transformations
  if (shouldEnforceTaboo) {
    current = sanitizeTabooWordsDeterministic(
      current,
      tabooWords,
      context.dna.contentOutputLanguage || undefined
    ).text;
  }

  const hygieneApplied = current !== beforeHygiene;

  let spokenStats: { words: number; estimatedSeconds: number } | undefined;
  if (typeof options?.targetSeconds === 'number' && Number.isFinite(options.targetSeconds)) {
    const words = countSpokenWords(current);
    const metrics = computeSpokenRuntime(words, context.dna.wpm);
    spokenStats = {
      words: metrics.spokenWords,
      estimatedSeconds: metrics.actualSeconds,
    };
  }

  return {
    text: current,
    tabooHits,
    hygieneApplied,
    ...(spokenStats ? { spokenStats } : {}),
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    val !== null &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    Object.prototype.toString.call(val) === '[object Object]'
  );
}

export function applyBrainPolicyToJson<T>(
  data: T,
  context: CreatorBrainContext,
  options?: {
    skipKeys?: string[];
    stripMarkdownHeadings?: boolean;
    allowTabooRecall?: boolean;
  }
): { data: T; tabooHits: string[]; hygieneApplied: boolean } {
  const skipSet = new Set<string>(PROTECTED_JSON_KEYS);
  if (Array.isArray(options?.skipKeys)) {
    for (const k of options.skipKeys) {
      if (typeof k === 'string' && k) skipSet.add(k);
    }
  }

  const tabooHitsSet = new Set<string>();
  let hygieneApplied = false;

  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const res = applyBrainPolicy(node, context, {
        stripMarkdownHeadings: options?.stripMarkdownHeadings,
        allowTabooRecall: options?.allowTabooRecall,
      });
      for (const hit of res.tabooHits) tabooHitsSet.add(hit);
      if (res.hygieneApplied) hygieneApplied = true;
      return res.text;
    }

    if (Array.isArray(node)) {
      return node.map((item) => walk(item));
    }

    if (isPlainObject(node)) {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(node)) {
        if (skipSet.has(key)) {
          out[key] = val;
        } else {
          out[key] = walk(val);
        }
      }
      return out;
    }

    return node;
  };

  return {
    data: walk(data) as T,
    tabooHits: Array.from(tabooHitsSet),
    hygieneApplied,
  };
}
