import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowRight,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Film,
  Hash,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  Package,
  Repeat2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import { ObsidianSelect } from './ObsidianSelect';
import { STARTER_STUDIO_POSTS } from '../data/aiBoardTemplates';
import {
  AiBoard,
  BrandProfile,
  ContentStudioSubTab,
  CopilotSelectedContext,
  PackagingPlatformId,
  PlatformPackFields,
  RepurposePack,
  StudioPostProject,
} from '../types/aiBoard';
import { CalendarPlanItem, IdeaNote, ScriptBlueprint, StyleDNA } from '../types/script';
import { CarouselDeck } from '../utils/carouselUtils';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import { toLocalDateKey } from '../utils/plannerUtils';
import type { CreatorPersonalization } from '../types/creatorPersonalization';
import { getDefaultCtaItem } from '../utils/creatorProfiles';
import { formatRepurposeBrandVoice } from '../utils/workspaceAuditPolish';
import {
  ActiveRepurposeTab,
  MyContentPlatformFilter,
  MyContentStatusFilter,
  PACKAGING_PLATFORMS,
  PACKAGING_PLATFORM_MAP,
  REPURPOSE_OUTPUT_TARGETS,
  RepurposeOutputTargetId,
  buildImportableSources,
  buildPackagingFieldsFromPost,
  buildRepurposeVoiceAndStyleBlock,
  buildStudioPostFromDesk,
  buildStudioPostFromRepurposePack,
  createEmptyPlatformPacksMap,
  filterStudioPosts,
  formatCopyablePlatformPack,
  formatHashtagsLine,
  formatInstagramLineBreaks,
  formatRepurposeSourceOptionLabel,
  formatScheduledChipDate,
  getPlatformSpacingButtonLabel,
  mapActivePlatformsToPackagingIds,
  normalizeRepurposeTab,
  parseHashtagsInput,
  parseStructuredPlatformPackResponse,
  resolvePrimaryPlatform,
  tightenHookLine,
} from '../utils/repurposePackagingUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatNumber } from '../i18n/formatters';

interface AiBoardContentStudioViewProps {
  activeBrand: BrandProfile;
  boards: AiBoard[];
  activeBoardId?: string;
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  calendarTasks: CalendarPlanItem[];
  ultraEcoMode: boolean;
  studioPosts?: StudioPostProject[];
  ideaNotes?: IdeaNote[];
  styleProfiles?: StyleDNA[];
  referenceBlueprints?: ScriptBlueprint[];
  onSaveStudioPost?: (post: StudioPostProject) => void;
  onUpdateStudioPostStatus?: (id: string, status: StudioPostProject['status']) => void;
  onDeleteStudioPost?: (id: string) => void;
  onOpenBoardById?: (boardId: string) => void;
  initialSubTab?: ContentStudioSubTab;
  initialRepurposeSeed?: { title: string; content: string } | null;
  onConsumeRepurposeSeed?: () => void;
  onSendToScriptStudio: (title: string, content: string) => void;
  onSendToCarouselStudio: (title: string, content: string) => void;
  onScheduleCalendarPost: (params: { dateKey: string; title: string; notes: string }) => void;
  onSaveHooksToVault?: (params: { title: string; hooks: string[] }) => void;
  onOpenTimelineCalendar?: (dateKey?: string) => void;
  onRescheduleCalendarTask?: (taskId: string, nextDateKey: string) => void;
  onDropItemToBoard?: (payload: {
    title: string;
    content: string;
    kind: 'note' | 'output' | 'carousel' | 'calendar';
  }) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
  onOpenExistingScript: (scriptId: string) => void;
  onOpenExistingCarousel: (deckId: string) => void;
  personalization?: CreatorPersonalization | null;
  isHydrating?: boolean;
}

const DEFAULT_SELECTED_TARGETS: RepurposeOutputTargetId[] = [
  'reels',
  'carousel',
  'hooks',
  'newsletter',
];

const STATUS_FILTERS: Array<{ id: MyContentStatusFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Draft' },
  { id: 'ready', label: 'Ready' },
  { id: 'scheduled', label: 'Scheduled' },
];

const PLATFORM_SHORT_MAP: Record<string, string> = {
  instagram: 'IG',
  tiktok: 'TT',
  youtube: 'YT',
  linkedin: 'LI',
  x: 'X',
  facebook: 'FB',
};

export const AiBoardContentStudioView: React.FC<AiBoardContentStudioViewProps> = ({
  activeBrand,
  boards,
  activeBoardId,
  scripts,
  carouselDecks,
  ultraEcoMode,
  studioPosts: externalStudioPosts,
  ideaNotes = [],
  styleProfiles = [],
  referenceBlueprints = [],
  onSaveStudioPost,
  onDeleteStudioPost,
  initialSubTab = 'studio',
  initialRepurposeSeed,
  onConsumeRepurposeSeed,
  onSendToScriptStudio,
  onSendToCarouselStudio,
  onScheduleCalendarPost,
  onSaveHooksToVault,
  onOpenTimelineCalendar,
  onSelectCopilotContext,
  personalization = null,
  isHydrating = false,
}) => {
  useRequireNamespace('board');
  const { t, language } = useLanguage();
  const defaultCtaText = useMemo(
    () => (personalization ? getDefaultCtaItem(personalization)?.text || '' : ''),
    [personalization]
  );
  const activePackagingPlatformIds = useMemo(
    () =>
      personalization?.channelsRhythm.activePlatforms?.length
        ? mapActivePlatformsToPackagingIds(personalization.channelsRhythm.activePlatforms)
        : PACKAGING_PLATFORMS.map((p) => p.id),
    [personalization?.channelsRhythm.activePlatforms]
  );
  const [showAllPlatforms, setShowAllPlatforms] = useState(false);
  const displayedPlatforms = useMemo(() => {
    if (showAllPlatforms) return PACKAGING_PLATFORMS;
    return PACKAGING_PLATFORMS.filter((p) => activePackagingPlatformIds.includes(p.id));
  }, [showAllPlatforms, activePackagingPlatformIds]);
  const [subTab, setSubTab] = useState<ActiveRepurposeTab>(() =>
    normalizeRepurposeTab(initialSubTab)
  );

  // Sync incoming legacy/initial tab cleanly while dropping deprecated Calendar/Performance views
  useEffect(() => {
    setSubTab(normalizeRepurposeTab(initialSubTab));
  }, [initialSubTab]);

  // Fallback internal studioPosts when caller does not supply state (never seed demo posts)
  const [internalPosts, setInternalPosts] = useState<StudioPostProject[]>([]);
  const studioPosts = externalStudioPosts ?? internalPosts;
  const activeSavedPosts = useMemo(
    () => studioPosts.filter((p) => p.status !== 'archived'),
    [studioPosts]
  );

  const upsertStudioPost = (post: StudioPostProject) => {
    if (onSaveStudioPost) {
      onSaveStudioPost(post);
    } else {
      setInternalPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
    }
  };

  const removeStudioPost = (id: string) => {
    if (onDeleteStudioPost) {
      onDeleteStudioPost(id);
    } else {
      setInternalPosts((prev) => prev.filter((p) => p.id !== id));
    }
  };

  // Unified workspace source pool (Script Studio, AI Agent Board, Quick Notes, Carousels)
  const importableSources = useMemo(
    () =>
      buildImportableSources({
        scripts,
        boards,
        ideaNotes,
        carouselDecks,
      }),
    [scripts, boards, ideaNotes, carouselDecks]
  );

  const groupedImportSources = useMemo(() => {
    const groups: Record<string, typeof importableSources> = {
      'Script Studio': [],
      'AI Agent Board': [],
      'Quick Notes': [],
      Carousels: [],
    };
    for (const src of importableSources) {
      if (groups[src.groupLabel]) {
        groups[src.groupLabel].push(src);
      }
    }
    return groups;
  }, [importableSources]);

  // Subtle toast & clipboard feedback state
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const packagingDeskRef = useRef<HTMLElement | null>(null);

  const showToast = (message: string, actionLabel?: string, onAction?: () => void) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ message, actionLabel, onAction });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const copyToClipboard = async (text: string, key: string, toastMsg = 'Copied ✓') => {
    const clean = text.trim();
    if (!clean) {
      showToast('Nothing to copy yet.');
      return;
    }
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedKey(key);
      showToast(toastMsg);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      showToast('Clipboard blocked in this browser frame.');
    }
  };

  // =========================================================================
  // SECTION 1: MULTI-FORMAT REPURPOSE ENGINE STATE
  // =========================================================================
  const [repurposeTitle, setRepurposeTitle] = useState('');
  const [repurposeInput, setRepurposeInput] = useState('');
  const [importedSourceLabel, setImportedSourceLabel] = useState<string | null>(null);
  const [selectedTargets, setSelectedTargets] = useState<RepurposeOutputTargetId[]>(
    DEFAULT_SELECTED_TARGETS
  );
  const [applyVoiceDna, setApplyVoiceDna] = useState(true);
  const [selectedStyleKey, setSelectedStyleKey] = useState<string>('');
  const [isRepurposing, setIsRepurposing] = useState(false);
  const [repurposeError, setRepurposeError] = useState<string | null>(null);
  const [repurposePack, setRepurposePack] = useState<RepurposePack | null>(null);
  const [hooksSavedToVault, setHooksSavedToVault] = useState(false);

  // Absorb incoming repurpose seed from other sections (e.g. Board / Script Studio)
  useEffect(() => {
    if (initialRepurposeSeed) {
      setRepurposeTitle(initialRepurposeSeed.title || '');
      setRepurposeInput(initialRepurposeSeed.content || '');
      setImportedSourceLabel(initialRepurposeSeed.title || 'Workspace Seed');
      setSubTab('studio');
      onConsumeRepurposeSeed?.();
    }
  }, [initialRepurposeSeed, onConsumeRepurposeSeed]);

  const resolvedStyleSelection = useMemo(() => {
    if (!selectedStyleKey) return { styleProfile: null, referenceBlueprint: null };
    if (selectedStyleKey.startsWith('style:')) {
      const id = selectedStyleKey.slice(6);
      return {
        styleProfile: styleProfiles.find((s) => s.id === id) || null,
        referenceBlueprint: null,
      };
    }
    if (selectedStyleKey.startsWith('blueprint:')) {
      const id = selectedStyleKey.slice(10);
      return {
        styleProfile: null,
        referenceBlueprint: referenceBlueprints.find((b) => b.id === id) || null,
      };
    }
    return { styleProfile: null, referenceBlueprint: null };
  }, [selectedStyleKey, styleProfiles, referenceBlueprints]);

  const toggleOutputTarget = (targetId: RepurposeOutputTargetId) => {
    setSelectedTargets((prev) => {
      if (prev.includes(targetId)) {
        if (prev.length === 1) return prev; // always keep at least 1 output target active
        return prev.filter((id) => id !== targetId);
      }
      return [...prev, targetId];
    });
  };

  const handleImportSourceToRepurpose = (sourceId: string) => {
    if (!sourceId) return;
    const found = importableSources.find((s) => s.id === sourceId);
    if (!found) return;
    setRepurposeTitle(found.title);
    setRepurposeInput(found.content);
    setImportedSourceLabel(`${found.groupLabel}: ${found.title}`);
    setRepurposeError(null);
    onSelectCopilotContext?.({
      kind:
        found.kind === 'script'
          ? 'script'
          : found.kind === 'carousel'
            ? 'carousel'
            : found.kind === 'note'
              ? 'note'
              : 'board-card',
      title: found.title,
      subtitle: found.groupLabel,
      snippet: found.content.slice(0, 240),
    });
  };

  const handleRunRepurpose = async () => {
    const cleanContent = repurposeInput.trim();
    if (cleanContent.length < 20) {
      setRepurposeError('Paste or import at least 20 characters of source text to multiply.');
      return;
    }
    setIsRepurposing(true);
    setRepurposeError(null);
    setHooksSavedToVault(false);
    try {
      const voiceAndStyleBlock = buildRepurposeVoiceAndStyleBlock({
        activeBrand,
        applyVoiceDna,
        styleProfile: resolvedStyleSelection.styleProfile,
        referenceBlueprint: resolvedStyleSelection.referenceBlueprint,
        contentOutputLanguage: personalization?.identityVoice.contentOutputLanguage,
        tabooWords: personalization?.identityVoice.tabooWords,
        hashtagStrategy: personalization?.channelsRhythm.hashtagStrategy,
        defaultCta: defaultCtaText,
      });

      const resp = await aiFetch('/api/board/repurpose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceTitle: repurposeTitle.trim() || 'Creator Idea',
          sourceContent: cleanContent,
          brandVoiceBlock: voiceAndStyleBlock,
          applyVoiceDna,
          selectedTargets,
          ecoMode: ultraEcoMode,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.pack) {
        throw new Error(data.error || 'Could not generate repurpose pack right now.');
      }
      setRepurposePack(data.pack as RepurposePack);
      showToast('Content pack generated.');
    } catch (err) {
      setRepurposeError(err instanceof Error ? err.message : 'Repurpose generation failed.');
    } finally {
      setIsRepurposing(false);
    }
  };

  const handleSaveFullRepurposePack = () => {
    if (!repurposePack) return;
    const saved = buildStudioPostFromRepurposePack({
      pack: repurposePack,
      brandId: activeBrand.id,
      boardId: activeBoardId,
      selectedTargets,
    });
    upsertStudioPost(saved);
    showToast('Saved full pack to My Content', 'View My Content', () => setSubTab('my-content'));
  };

  // =========================================================================
  // SECTION 2: PLATFORM PACKAGING DESK STATE
  // =========================================================================
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostCreatedAt, setEditingPostCreatedAt] = useState<string | undefined>(undefined);
  const [deskPlatform, setDeskPlatform] = useState<PackagingPlatformId>(
    () => activePackagingPlatformIds[0] || 'instagram'
  );
  const [platformPacks, setPlatformPacks] = useState<
    Record<PackagingPlatformId, PlatformPackFields>
  >(() => createEmptyPlatformPacksMap());
  const [deskSourceLabel, setDeskSourceLabel] = useState<string>('');
  const [deskSourceContext, setDeskSourceContext] = useState<string>('');
  const [deskSchedDate, setDeskSchedDate] = useState<string>(() => toLocalDateKey());
  const [deskSchedTime, setDeskSchedTime] = useState<string>(
    () => personalization?.channelsRhythm.defaultPostingTime || '11:00'
  );
  const [isGeneratingPack, setIsGeneratingPack] = useState(false);

  useEffect(() => {
    if (!editingPostId && !showAllPlatforms && !activePackagingPlatformIds.includes(deskPlatform)) {
      setDeskPlatform(activePackagingPlatformIds[0] || 'instagram');
    }
  }, [activePackagingPlatformIds, deskPlatform, editingPostId, showAllPlatforms]);

  useEffect(() => {
    if (!editingPostId && personalization?.channelsRhythm.defaultPostingTime) {
      setDeskSchedTime(personalization.channelsRhythm.defaultPostingTime);
    }
  }, [personalization?.channelsRhythm.defaultPostingTime, editingPostId]);

  const activePlatformMeta = PACKAGING_PLATFORM_MAP[deskPlatform];
  const activeDeskFields = platformPacks[deskPlatform];

  const updateActiveDeskField = (field: keyof PlatformPackFields, value: string) => {
    setPlatformPacks((prev) => ({
      ...prev,
      [deskPlatform]: {
        ...prev[deskPlatform],
        [field]: value,
      },
    }));
  };

  const resetPackagingDesk = () => {
    setEditingPostId(null);
    setEditingPostCreatedAt(undefined);
    setPlatformPacks(createEmptyPlatformPacksMap());
    setDeskSourceLabel('');
    setDeskSourceContext('');
    setDeskSchedDate(toLocalDateKey());
    setDeskSchedTime(personalization?.channelsRhythm.defaultPostingTime || '11:00');
  };

  const loadContentIntoPackagingDesk = (params: {
    platform?: PackagingPlatformId;
    coverTitle: string;
    caption: string;
    pinnedComment?: string;
    hashtags?: string;
    sourceLabel: string;
    sourceContext?: string;
  }) => {
    const targetPlatform = params.platform || deskPlatform;
    setEditingPostId(null);
    setEditingPostCreatedAt(undefined);
    setDeskPlatform(targetPlatform);
    setDeskSourceLabel(params.sourceLabel);
    setDeskSourceContext(params.sourceContext || params.caption);
    setPlatformPacks((prev) => ({
      ...prev,
      [targetPlatform]: {
        coverTitle: params.coverTitle,
        caption: params.caption,
        pinnedComment: params.pinnedComment || prev[targetPlatform].pinnedComment || defaultCtaText,
        hashtags: params.hashtags || prev[targetPlatform].hashtags,
      },
    }));
    showToast(`Loaded into ${PACKAGING_PLATFORM_MAP[targetPlatform].label} Packaging Desk`);
    window.requestAnimationFrame(() => {
      packagingDeskRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleAttachSourceToDesk = (sourceId: string) => {
    if (!sourceId) return;
    if (sourceId === 'repurpose:active' && repurposePack) {
      const firstReel = repurposePack.reelsScripts[0];
      loadContentIntoPackagingDesk({
        platform: deskPlatform,
        coverTitle: firstReel?.hook || repurposePack.sourceTitle,
        caption: firstReel
          ? `${firstReel.hook}\n\n${firstReel.body}\n\n${firstReel.cta}`
          : repurposePack.newsletterEmail?.body || '',
        pinnedComment: firstReel?.cta || '',
        sourceLabel: `Repurpose: ${repurposePack.sourceTitle}`,
        sourceContext: JSON.stringify(repurposePack).slice(0, 3500),
      });
      return;
    }
    const found = importableSources.find((s) => s.id === sourceId);
    if (!found) return;
    loadContentIntoPackagingDesk({
      platform: deskPlatform,
      coverTitle: found.title,
      caption: found.content.slice(0, activePlatformMeta.captionLimit),
      sourceLabel: `${found.groupLabel}: ${found.title}`,
      sourceContext: found.content,
    });
  };

  const handleGeneratePlatformPack = async () => {
    const topicHint =
      activeDeskFields.coverTitle.trim() ||
      repurposeTitle.trim() ||
      deskSourceLabel ||
      'Creator Post';
    const rawContext =
      deskSourceContext.trim() ||
      activeDeskFields.caption.trim() ||
      repurposeInput.trim() ||
      topicHint;

    if (rawContext.length < 6) {
      showToast('Add a title, caption draft, or attach a source first.');
      return;
    }

    setIsGeneratingPack(true);
    try {
      const voiceAndStyleBlock = buildRepurposeVoiceAndStyleBlock({
        activeBrand,
        applyVoiceDna,
        styleProfile: resolvedStyleSelection.styleProfile,
        referenceBlueprint: resolvedStyleSelection.referenceBlueprint,
        contentOutputLanguage: personalization?.identityVoice.contentOutputLanguage,
        tabooWords: personalization?.identityVoice.tabooWords,
        hashtagStrategy: personalization?.channelsRhythm.hashtagStrategy,
        defaultCta: defaultCtaText,
      });

      const resp = await aiFetch('/api/agent/composer-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredPack: true,
          platform: deskPlatform,
          platformLabel: activePlatformMeta.label,
          captionLimit: activePlatformMeta.captionLimit,
          coverTitleLimit: activePlatformMeta.coverTitleLimit,
          channels: [activePlatformMeta.label],
          title: topicHint,
          existingText: activeDeskFields.caption,
          sourceContent: rawContext,
          brandVoiceBlock: voiceAndStyleBlock,
          applyVoiceDna,
          hashtagStrategy: personalization?.channelsRhythm.hashtagStrategy,
          contentOutputLanguage: applyVoiceDna
            ? personalization?.identityVoice.contentOutputLanguage
            : undefined,
          tabooWords: applyVoiceDna ? personalization?.identityVoice.tabooWords : undefined,
          defaultCta: applyVoiceDna ? defaultCtaText : undefined,
          promptGoal: `Create a high-retention ${activePlatformMeta.label} packaging pack with hook/cover title, scannable caption, pinned first comment CTA, and discovery hashtags.`,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Platform pack generation failed.');
      }
      const parsed = parseStructuredPlatformPackResponse(data, topicHint);
      setPlatformPacks((prev) => ({
        ...prev,
        [deskPlatform]: {
          coverTitle: parsed.coverTitle || prev[deskPlatform].coverTitle,
          caption: parsed.caption || prev[deskPlatform].caption,
          pinnedComment: parsed.pinnedComment || prev[deskPlatform].pinnedComment,
          hashtags: parsed.hashtags || prev[deskPlatform].hashtags,
        },
      }));
      showToast(`Generated ${activePlatformMeta.label} pack.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not generate platform pack.');
    } finally {
      setIsGeneratingPack(false);
    }
  };

  const handleSaveDeskPost = (status: 'draft' | 'ready' | 'scheduled') => {
    const hasContent =
      activeDeskFields.coverTitle.trim().length > 0 || activeDeskFields.caption.trim().length > 0;
    if (!hasContent) {
      showToast('Add a hook title or caption before saving.');
      return;
    }

    const safeDateKey = deskSchedDate || toLocalDateKey();
    const post = buildStudioPostFromDesk({
      existingPostId: editingPostId,
      existingCreatedAt: editingPostCreatedAt,
      brandId: activeBrand.id,
      boardId: activeBoardId,
      activePlatform: deskPlatform,
      platformPacks,
      status,
      scheduledDateKey: status === 'scheduled' ? safeDateKey : undefined,
      scheduledTime: status === 'scheduled' ? deskSchedTime : undefined,
      sourceLabel: deskSourceLabel || undefined,
    });

    upsertStudioPost(post);
    setEditingPostId(post.id);
    setEditingPostCreatedAt(post.createdAt);

    if (status === 'scheduled') {
      const formattedPack = formatCopyablePlatformPack(deskPlatform, activeDeskFields);
      const timeSuffix = deskSchedTime ? ` (${deskSchedTime})` : '';
      onScheduleCalendarPost({
        dateKey: safeDateKey,
        title: `[${activePlatformMeta.short}] ${post.title}${timeSuffix}`,
        notes: formattedPack || post.postText,
      });
      showToast(
        `Scheduled for ${formatScheduledChipDate(safeDateKey)}${deskSchedTime ? ` at ${deskSchedTime}` : ''} in Timeline & Calendar`,
        onOpenTimelineCalendar ? 'Open Timeline' : 'View My Content',
        () => {
          if (onOpenTimelineCalendar) {
            onOpenTimelineCalendar(safeDateKey);
          } else {
            setSubTab('my-content');
          }
        }
      );
      return;
    }

    showToast(
      status === 'ready' ? 'Marked Ready in My Content' : 'Saved Draft to My Content',
      'View My Content',
      () => setSubTab('my-content')
    );
  };

  // =========================================================================
  // SECTION 3: MY CONTENT LIBRARY FILTERING & INLINE SCHEDULING
  // =========================================================================
  const [statusFilter, setStatusFilter] = useState<MyContentStatusFilter>('all');
  const [platformFilter, setPlatformFilter] = useState<MyContentPlatformFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [inlineSchedulePostId, setInlineSchedulePostId] = useState<string | null>(null);
  const [inlineScheduleDate, setInlineScheduleDate] = useState<string>(() => toLocalDateKey());

  const filteredPosts = useMemo(
    () =>
      filterStudioPosts(activeSavedPosts, {
        statusFilter,
        platformFilter,
        searchQuery,
      }),
    [activeSavedPosts, statusFilter, platformFilter, searchQuery]
  );

  const handleOpenPostInDesk = (post: StudioPostProject) => {
    const hydrated = buildPackagingFieldsFromPost(post);
    setEditingPostId(post.id);
    setEditingPostCreatedAt(post.createdAt);
    setDeskPlatform(hydrated.primaryPlatform);
    setPlatformPacks(hydrated.platformPacks);
    setDeskSourceLabel(post.sourceLabel || post.title);
    setDeskSourceContext(post.postText || '');
    if (post.scheduledDateKey) setDeskSchedDate(post.scheduledDateKey);
    if (post.scheduledTime) setDeskSchedTime(post.scheduledTime);
    setSubTab('studio');
    window.requestAnimationFrame(() => {
      packagingDeskRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleCopySavedPostPack = (post: StudioPostProject) => {
    const hydrated = buildPackagingFieldsFromPost(post);
    const fields = hydrated.platformPacks[hydrated.primaryPlatform];
    const text = formatCopyablePlatformPack(hydrated.primaryPlatform, fields);
    void copyToClipboard(text || post.postText, `post:${post.id}`, 'Copied pack ✓');
  };

  const handleQuickScheduleSavedPost = (post: StudioPostProject, dateKey: string) => {
    const safeDate = dateKey || toLocalDateKey();
    const primary = resolvePrimaryPlatform(post.targetChannels, post.primaryPlatform);
    const hydrated = buildPackagingFieldsFromPost(post);
    const formatted = formatCopyablePlatformPack(primary, hydrated.platformPacks[primary]);

    upsertStudioPost({
      ...post,
      status: 'scheduled',
      scheduledDateKey: safeDate,
      updatedAt: new Date().toISOString(),
    });
    onScheduleCalendarPost({
      dateKey: safeDate,
      title: `[${PACKAGING_PLATFORM_MAP[primary].short}] ${post.title}`,
      notes: formatted || post.postText,
    });
    setInlineSchedulePostId(null);
    showToast(
      `Scheduled for ${formatScheduledChipDate(safeDate)}`,
      onOpenTimelineCalendar ? 'Open Timeline' : undefined,
      onOpenTimelineCalendar ? () => onOpenTimelineCalendar(safeDate) : undefined
    );
  };

  const coverTitleLength = activeDeskFields.coverTitle.length;
  const captionLength = activeDeskFields.caption.length;
  const coverTitleOverLimit = coverTitleLength > activePlatformMeta.coverTitleLimit;
  const captionOverLimit = captionLength > activePlatformMeta.captionLimit;
  const parsedHashtagsPreview = useMemo(
    () => parseHashtagsInput(activeDeskFields.hashtags),
    [activeDeskFields.hashtags]
  );

  const brandVoiceDisplay = formatRepurposeBrandVoice(activeBrand?.name);

  return (
    <div
      data-testid="ai-board-content-studio-view"
      className="w-full min-h-full px-4 sm:px-6 py-6 md:py-8 text-zinc-100"
    >
      {/* Centered Workspace Container */}
      <div className="max-w-5xl mx-auto space-y-6">
        {/* ============================================================
            CENTERED HEADER + 2-TAB SEGMENTED GLASS PILL
            ============================================================ */}
        <header className="flex flex-col items-center text-center space-y-4">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100">{t('board:contentStudio.repurpose')}{' '}</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">{t('board:contentStudio.turnOneIdeaOrScriptInto')}{' '}
              <span className="text-zinc-200 font-medium">{brandVoiceDisplay.phrase}</span>.
            </p>
          </div>

          <div
            role="tablist"
            aria-label={t('board:contentStudio.repurposeWorkspaceTabs')}
            data-testid="repurpose-tab-bar"
            className="inline-flex items-center p-1 rounded-2xl bg-[#111419]/90 border border-white/[0.08] shadow-[0_8px_28px_rgba(0,0,0,0.35)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'studio'}
              data-testid="content-studio-tab-studio"
              onClick={() => setSubTab('studio')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                subTab === 'studio'
                  ? 'bg-[#ffffff] text-black font-semibold shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
              }`}
            >
              <Repeat2 className="w-4 h-4" />
              <span>{t('board:contentStudio.repurposePackage')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'my-content'}
              data-testid="content-studio-tab-my-content"
              onClick={() => setSubTab('my-content')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-all cursor-pointer whitespace-nowrap ${
                subTab === 'my-content'
                  ? 'bg-[#ffffff] text-black font-semibold shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>{t('board:contentStudio.myContent')}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums ${
                  subTab === 'my-content'
                    ? 'bg-black/15 text-black'
                    : 'bg-white/[0.06] text-zinc-300'
                }`}
              >
                {activeSavedPosts.length}
              </span>
            </button>
          </div>
        </header>

        {/* Subtle Floating Toast */}
        {toast && (
          <div
            role="status"
            data-testid="repurpose-toast"
            className="fixed bottom-20 md:bottom-8 right-6 z-[80] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#111419]/95 border border-[#38bdf8]/40 text-zinc-100 text-xs font-medium shadow-[0_14px_36px_rgba(0,0,0,0.55)] backdrop-blur-md"
          >
            <CheckCircle2 className="w-4 h-4 text-[#38bdf8] shrink-0" />
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  setToast(null);
                }}
                className="ml-1 px-2.5 py-1 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 text-[#7dd3fc] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}

        {/* ============================================================
            TAB 1: REPURPOSE & PACKAGE
            ============================================================ */}
        {subTab === 'studio' && (
          <div className="space-y-6">
            {/* ----------------------------------------------------------
                CARD 1: MULTI-FORMAT REPURPOSE ENGINE (PRIMARY STAR CARD)
                ---------------------------------------------------------- */}
            <section
              data-testid="repurpose-engine-card"
              className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.4)] p-5 sm:p-6 space-y-5"
            >
              {/* Card Header + Smart Source Importer */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/30 flex items-center justify-center text-[#38bdf8] shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <h2 className="text-base sm:text-lg font-semibold text-zinc-100">{t('board:contentStudio.multiFormatRepurposeEngine')}{' '}</h2>
                  </div>
                  <p className="text-xs text-zinc-400">{t('board:contentStudio.startFromAnyWorkspaceScriptBoard')}{' '}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-[240px]">
                  <ObsidianSelect
                    ariaLabel={t('board:ariaLabels.importSourceFromWorkspace')}
                    data-testid="repurpose-source-importer"
                    value=""
                    placeholder={t('board:contentStudio.importFromWorkspace')}
                    onChange={(nextVal) => handleImportSourceToRepurpose(nextVal)}
                    options={Object.entries(groupedImportSources).flatMap(([groupName, items]) =>
                      items.map((item) => ({
                        value: item.id,
                        label: formatRepurposeSourceOptionLabel(item),
                        group: groupName,
                      }))
                    )}
                    className="text-xs"
                  />
                </div>
              </div>

              {/* Active imported source badge */}
              {importedSourceLabel && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0B0D11] border border-[#38bdf8]/25 text-xs">
                  <span className="text-zinc-300 truncate">
                    <span className="text-[#38bdf8] font-medium">{t('board:contentStudio.imported')}</span>{' '}
                    {importedSourceLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setImportedSourceLabel(null);
                      setRepurposeTitle('');
                      setRepurposeInput('');
                    }}
                    className="text-[11px] text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0"
                  >{t('board:contentStudio.clear')}{' '}</button>
                </div>
              )}

              {/* Topic & Raw Content Inputs */}
              <div className="space-y-3">
                <input
                  type="text"
                  data-testid="repurpose-topic-input"
                  value={repurposeTitle}
                  onChange={(e) => setRepurposeTitle(e.target.value)}
                  placeholder={t('board:contentStudio.topicOrWorkingTitleEG')}
                  className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D11] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors"
                />

                <AutoResizeTextarea
                  data-testid="repurpose-source-textarea"
                  value={repurposeInput}
                  onChange={(e) => setRepurposeInput(e.target.value)}
                  placeholder={t('board:contentStudio.pasteAScriptRoughIdeaVideo')}
                  rows={4}
                  maxHeight={280}
                  className="w-full px-3.5 py-3 rounded-xl bg-[#0B0D11] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500 leading-relaxed transition-colors"
                />
              </div>

              {/* Output Targets + Voice DNA + Script Style + Primary CTA */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 mr-1">{t('board:contentStudio.outputs')}{' '}</span>
                  {REPURPOSE_OUTPUT_TARGETS.map((target) => {
                    const active = selectedTargets.includes(target.id);
                    return (
                      <button
                        key={target.id}
                        type="button"
                        data-testid={`repurpose-target-${target.id}`}
                        aria-pressed={active}
                        onClick={() => toggleOutputTarget(target.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/45 text-[#7dd3fc]'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{t(`board:repurposeTargets.${target.id}`)}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    {/* Apply Creator Voice DNA Toggle */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={applyVoiceDna}
                      data-testid="repurpose-voice-dna-toggle"
                      onClick={() => setApplyVoiceDna((v) => !v)}
                      className={`inline-flex items-center gap-2.5 h-9 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                        applyVoiceDna
                          ? 'bg-[#38bdf8]/10 border-[#38bdf8]/35 text-zinc-100'
                          : 'bg-[#0B0D11] border-white/[0.10] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span
                        className={`w-7 h-4 rounded-full p-0.5 flex items-center transition-colors ${
                          applyVoiceDna ? 'bg-[#38bdf8] justify-end' : 'bg-zinc-700 justify-start'
                        }`}
                      >
                        <span className="w-3 h-3 rounded-full bg-black shadow-sm" />
                      </span>
                      <span>{t('board:contentStudio.applyCreatorVoiceDna')}</span>
                    </button>

                    {/* Optional D2 Script Style / Blueprint Selector */}
                    {(styleProfiles.length > 0 || referenceBlueprints.length > 0) && (
                      <div className="inline-flex items-center gap-2 text-xs text-zinc-400">
                        <span className="whitespace-nowrap">{t('board:contentStudio.scriptStyle')}</span>
                        <div className="w-[210px] min-w-0">
                          <ObsidianSelect
                            ariaLabel={t('board:ariaLabels.scriptStyle')}
                            data-testid="repurpose-script-style-select"
                            value={selectedStyleKey}
                            onChange={(nextVal) => setSelectedStyleKey(nextVal)}
                            options={[
                              { value: '', label: t('board:auto.defaultVoiceCadence') },
                              ...styleProfiles.map((style) => ({
                                value: `style:${style.id}`,
                                label: style.name,
                                group: 'Creator Style Profiles',
                              })),
                              ...referenceBlueprints.slice(0, 20).map((bp) => ({
                                value: `blueprint:${bp.id}`,
                                label: bp.title.slice(0, 48),
                                group: 'Reference Blueprints',
                              })),
                            ]}
                            className="text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid="repurpose-generate-btn"
                    disabled={isRepurposing || repurposeInput.trim().length < 20}
                    onClick={handleRunRepurpose}
                    className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#ffffff] hover:bg-[#38bdf8]/90 disabled:opacity-45 disabled:cursor-not-allowed text-black text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isRepurposing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t('board:contentStudio.multiplying')}</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4" />
                        <span>{t('board:contentStudio.multiplyContentPack')}</span>
                      </>
                    )}
                  </button>
                </div>

                {repurposeError && (
                  <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3 py-2">
                    {repurposeError}
                  </p>
                )}
              </div>

              {/* ========================================================
                  ACTIONABLE GENERATED OUTPUT CARDS
                  ======================================================== */}
              {repurposePack && (
                <div
                  data-testid="repurpose-results-area"
                  className="pt-5 border-t border-white/[0.08] space-y-5"
                >
                  {/* Top Result Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#38bdf8]">{t('board:contentStudio.generatedContentPack')}{' '}</p>
                      <h3 className="text-base font-semibold text-zinc-100">
                        {repurposePack.sourceTitle}
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="repurpose-save-full-pack-btn"
                      onClick={handleSaveFullRepurposePack}
                      className="inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.10] hover:border-[#38bdf8]/40 text-xs font-semibold text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{t('board:contentStudio.saveFullPackToMyContent')}</span>
                    </button>
                  </div>

                  {/* 1. Short-Form Reel Scripts */}
                  {selectedTargets.includes('reels') && repurposePack.reelsScripts?.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                        <Film className="w-3.5 h-3.5 text-[#38bdf8]" />
                        <span>{t('board:contentStudio.shortFormReelScripts')}{repurposePack.reelsScripts.length})</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {repurposePack.reelsScripts.map((reel, idx) => {
                          const fullScriptText = `HOOK: ${reel.hook}\n\n${reel.body}\n\nCTA: ${reel.cta}\n\nVISUAL DIRECTION: ${reel.visualDirection}`;
                          const copyId = `reel:${idx}`;
                          return (
                            <div
                              key={idx}
                              className="p-4 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] flex flex-col justify-between gap-3.5"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="text-sm font-semibold text-zinc-100 leading-snug">
                                    {reel.title}
                                  </h4>
                                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
                                    0{idx + 1}
                                  </span>
                                </div>
                                <p className="text-xs font-medium text-[#7dd3fc] leading-relaxed">
                                  “{reel.hook}”
                                </p>
                                <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                                  {reel.body}
                                </p>
                                {reel.cta && (
                                  <p className="text-[11px] text-zinc-400">
                                    <span className="text-zinc-500 font-medium">{t('board:contentStudio.cta')}</span> {reel.cta}
                                  </p>
                                )}
                                {reel.visualDirection && (
                                  <p className="text-[11px] text-zinc-500">{t('board:contentStudio.visual')}{' '}{reel.visualDirection}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                                <button
                                  type="button"
                                  data-testid={`repurpose-open-script-${idx}`}
                                  onClick={() => onSendToScriptStudio(reel.title, fullScriptText)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/35 text-[#7dd3fc] text-[11px] font-semibold transition-colors cursor-pointer"
                                >
                                  <span>{t('board:contentStudio.openInScriptStudio')}</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    loadContentIntoPackagingDesk({
                                      platform: 'instagram',
                                      coverTitle: reel.hook || reel.title,
                                      caption: formatInstagramLineBreaks(
                                        `${reel.hook}\n\n${reel.body}\n\n${reel.cta}`
                                      ),
                                      pinnedComment: reel.cta || '',
                                      sourceLabel: `Reel: ${reel.title}`,
                                      sourceContext: fullScriptText,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-200 text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  <Package className="w-3 h-3" />
                                  <span>{t('board:contentStudio.packageForPosting')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void copyToClipboard(fullScriptText, copyId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer ml-auto"
                                >
                                  {copiedKey === copyId ? (
                                    <Check className="w-3 h-3 text-[#38bdf8]" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedKey === copyId ? t('board:auto.copied') : t('board:agentModals.copy')}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. Carousel Outline */}
                  {selectedTargets.includes('carousel') &&
                    repurposePack.carouselOutline?.slides?.length > 0 && (
                      <div className="p-4 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-[#38bdf8]" />
                            <h4 className="text-sm font-semibold text-zinc-100">{t('board:contentStudio.carouselOutline')}{' '}{repurposePack.carouselOutline.title}
                            </h4>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-testid="repurpose-build-carousel-btn"
                              onClick={() => {
                                const outlineText = repurposePack.carouselOutline.slides
                                  .map((s) => `Slide ${s.slideNumber}: ${s.headline}\n${s.body}`)
                                  .join('\n\n');
                                onSendToCarouselStudio(
                                  repurposePack.carouselOutline.title,
                                  outlineText
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/35 text-[#7dd3fc] text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <span>{t('board:contentStudio.buildInCarousels')}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const outlineText = `${repurposePack.carouselOutline.title}\n\n${repurposePack.carouselOutline.slides
                                  .map((s) => `Slide ${s.slideNumber}: ${s.headline} — ${s.body}`)
                                  .join('\n')}`;
                                void copyToClipboard(outlineText, 'carousel-outline');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              {copiedKey === 'carousel-outline' ? (
                                <Check className="w-3 h-3 text-[#38bdf8]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedKey === 'carousel-outline' ? t('board:auto.copied') : t('board:agentModals.copy')}</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {repurposePack.carouselOutline.slides.map((slide) => (
                            <div
                              key={slide.slideNumber}
                              className="p-3 rounded-lg bg-[#111419]/80 border border-white/[0.06] space-y-1"
                            >
                              <div className="text-[10px] font-mono tabular-nums uppercase tracking-wider text-zinc-500">{t('board:contentStudio.slide')}{' '}{String(slide.slideNumber).padStart(2, '0')}
                              </div>
                              <div className="text-xs font-semibold text-zinc-100 leading-snug">
                                {slide.headline}
                              </div>
                              <p className="text-[11px] text-zinc-400 leading-relaxed">
                                {slide.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* 3. 10 Scroll-Stopping Hooks */}
                  {selectedTargets.includes('hooks') &&
                    repurposePack.hookVariations?.length > 0 && (
                      <div className="p-4 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Zap className="w-4 h-4 text-[#38bdf8]" />
                            <h4 className="text-sm font-semibold text-zinc-100">{t('board:contentStudio.hookBank')}{repurposePack.hookVariations.length})
                            </h4>
                          </div>
                          <div className="flex items-center gap-2">
                            {onSaveHooksToVault && (
                              <button
                                type="button"
                                data-testid="repurpose-save-hooks-vault-btn"
                                onClick={() => {
                                  onSaveHooksToVault({
                                    title: `${repurposePack.sourceTitle} · Hooks`,
                                    hooks: repurposePack.hookVariations,
                                  });
                                  setHooksSavedToVault(true);
                                  showToast('Saved hooks to Vault ✓');
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                                  hooksSavedToVault
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border-[#38bdf8]/35 text-[#7dd3fc]'
                                }`}
                              >
                                {hooksSavedToVault ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Bookmark className="w-3 h-3" />
                                )}
                                <span>{hooksSavedToVault ? t('board:auto.savedToVault') : t('board:chatNode.saveToVault')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void copyToClipboard(
                                  repurposePack.hookVariations
                                    .map((h, i) => `${i + 1}. ${h}`)
                                    .join('\n'),
                                  'all-hooks',
                                  'Copied all hooks ✓'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              {copiedKey === 'all-hooks' ? (
                                <Check className="w-3 h-3 text-[#38bdf8]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedKey === 'all-hooks' ? t('board:auto.copied') : t('board:auto.copyAll')}</span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {repurposePack.hookVariations.map((hook, idx) => {
                            const key = `hook:${idx}`;
                            return (
                              <div
                                key={idx}
                                className="group flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg bg-[#111419]/80 border border-white/[0.06] hover:border-[#38bdf8]/30 transition-colors"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <span className="text-[11px] font-mono tabular-nums text-zinc-500 pt-0.5 shrink-0">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <p className="text-xs text-zinc-200 leading-snug">{hook}</p>
                                </div>
                                <button
                                  type="button"
                                  aria-label={t('board:auto.copyHook', { v1: idx + 1 })}
                                  onClick={() => void copyToClipboard(hook, key, 'Hook copied ✓')}
                                  className="px-2 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.09] text-[10px] font-medium text-zinc-300 shrink-0 cursor-pointer transition-colors"
                                >
                                  {copiedKey === key ? t('board:contentStudio.copied') : t('board:agentModals.copy')}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* 4. Newsletter / Thread */}
                  {selectedTargets.includes('newsletter') &&
                    repurposePack.newsletterEmail?.body && (
                      <div className="p-4 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Mail className="w-4 h-4 text-[#38bdf8] shrink-0" />
                            <h4 className="text-sm font-semibold text-zinc-100 truncate">{t('board:contentStudio.newsletterThread')}{' '}{repurposePack.newsletterEmail.subject}
                            </h4>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                loadContentIntoPackagingDesk({
                                  platform: 'linkedin',
                                  coverTitle: repurposePack.newsletterEmail.subject,
                                  caption: formatInstagramLineBreaks(
                                    repurposePack.newsletterEmail.body
                                  ),
                                  pinnedComment: 'Which step are you applying first?',
                                  sourceLabel: `Newsletter: ${repurposePack.newsletterEmail.subject}`,
                                  sourceContext: repurposePack.newsletterEmail.body,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/35 text-[#7dd3fc] text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <Package className="w-3 h-3" />
                              <span>{t('board:contentStudio.loadIntoPackagingDesk')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void copyToClipboard(
                                  `Subject: ${repurposePack.newsletterEmail.subject}\nPreview: ${repurposePack.newsletterEmail.previewText}\n\n${repurposePack.newsletterEmail.body}`,
                                  'newsletter'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              {copiedKey === 'newsletter' ? (
                                <Check className="w-3 h-3 text-[#38bdf8]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{copiedKey === 'newsletter' ? t('board:auto.copied') : t('board:agentModals.copy')}</span>
                            </button>
                          </div>
                        </div>

                        {repurposePack.newsletterEmail.previewText && (
                          <p className="text-xs text-zinc-400">{t('board:contentStudio.preview')}{' '}{repurposePack.newsletterEmail.previewText}
                          </p>
                        )}
                        <p className="text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap">
                          {repurposePack.newsletterEmail.body}
                        </p>
                      </div>
                    )}
                </div>
              )}
            </section>

            {/* ----------------------------------------------------------
                CARD 2: PLATFORM PACKAGING DESK (REPLACES OLD COMPOSER)
                ---------------------------------------------------------- */}
            <section
              ref={packagingDeskRef}
              data-testid="platform-packaging-desk"
              className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.4)] p-5 sm:p-6 space-y-5"
            >
              {/* Desk Header + Source Picker + Generate Platform Pack */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-white/[0.05] border border-white/[0.10] flex items-center justify-center text-[#38bdf8] shrink-0">
                      <Package className="w-4 h-4" />
                    </div>
                    <h2 className="text-base sm:text-lg font-semibold text-zinc-100">{t('board:contentStudio.repurposePostPackaging')}{' '}</h2>
                    {editingPostId && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[11px] font-medium text-[#7dd3fc]">{t('board:contentStudio.editingSavedPack')}{' '}<button
                          type="button"
                          onClick={resetPackagingDesk}
                          title={t('board:contentStudio.startFreshPack')}
                          className="hover:text-white cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400">{t('board:contentStudio.turnOneScriptOrIdeaInto')}{' '}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-[220px] min-w-0">
                    <ObsidianSelect
                      ariaLabel={t('board:ariaLabels.attachSourceToPackagingDesk')}
                      data-testid="packaging-source-picker"
                      value=""
                      placeholder={t('board:contentStudio.attachSource')}
                      onChange={(nextVal) => handleAttachSourceToDesk(nextVal)}
                      options={[
                        ...(repurposePack
                          ? [
                              {
                                value: 'repurpose:active',
                                label: repurposePack.sourceTitle.slice(0, 50),
                                group: 'Current Repurpose Pack',
                              },
                            ]
                          : []),
                        ...Object.entries(groupedImportSources).flatMap(([groupName, items]) =>
                          items.map((item) => ({
                            value: item.id,
                            label: formatRepurposeSourceOptionLabel(item),
                            group: groupName,
                          }))
                        ),
                      ]}
                      className="text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    data-testid="generate-platform-pack-btn"
                    disabled={isGeneratingPack}
                    onClick={handleGeneratePlatformPack}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/40 text-[#7dd3fc] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {isGeneratingPack ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isGeneratingPack ? t('board:auto.packaging') : t('board:auto.generatePlatformPack')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Platform Switcher Pills */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label={t('board:contentStudio.targetPlatformSelector')}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {displayedPlatforms.map((platform) => {
                    const isActive = deskPlatform === platform.id;
                    const slot = platformPacks[platform.id];
                    const hasDraft = Boolean(slot.coverTitle.trim() || slot.caption.trim());
                    return (
                      <button
                        key={platform.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`packaging-platform-${platform.id}`}
                        onClick={() => setDeskPlatform(platform.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#ffffff] border-[#38bdf8] text-black font-semibold'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.10] hover:border-[#38bdf8]/40 text-zinc-200'
                        }`}
                      >
                        <span>{platform.label}</span>
                        {hasDraft && !isActive && (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-[#38bdf8]"
                          />
                        )}
                      </button>
                    );
                  })}
                  {activePackagingPlatformIds.length < PACKAGING_PLATFORMS.length && (
                    <button
                      type="button"
                      data-testid="packaging-platform-show-all-toggle"
                      onClick={() => setShowAllPlatforms((prev) => !prev)}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      {showAllPlatforms ? t('board:auto.activeOnly') : t('board:auto.showAll')}
                    </button>
                  )}
                </div>

                {deskSourceLabel && (
                  <span className="text-[11px] text-zinc-400 truncate max-w-[260px]">{t('board:contentStudio.source')}{' '}<span className="text-zinc-200">{deskSourceLabel}</span>
                  </span>
                )}
              </div>

              {/* 2-Column Calm Desktop Interior */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* LEFT COLUMN: Cover/Hook Title + Platform Caption */}
                <div className="lg:col-span-7 space-y-4">
                  {/* Field 1: Hook / Cover Title Text */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="packaging-cover-title"
                        className="text-xs font-medium text-zinc-300"
                      >
                        {t(`board:packaging.coverTitleLabel.${deskPlatform}`)}
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="packaging-tighten-hook-btn"
                          onClick={() => {
                            const current =
                              activeDeskFields.coverTitle.trim() ||
                              activeDeskFields.caption.split('\n')[0] ||
                              '';
                            if (!current) return;
                            updateActiveDeskField(
                              'coverTitle',
                              tightenHookLine(current, activePlatformMeta.coverTitleLimit)
                            );
                            showToast('Tightened hook line.');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[11px] text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                        >
                          <Zap className="w-3 h-3 text-[#38bdf8]" />
                          <span>{t('board:contentStudio.tightenHook')}</span>
                        </button>
                        <span
                          data-testid="packaging-cover-counter"
                          className={`text-[11px] font-mono tabular-nums ${
                            coverTitleOverLimit ? 'text-red-400 font-semibold' : 'text-zinc-500'
                          }`}
                        >
                          {coverTitleLength}/{activePlatformMeta.coverTitleLimit}
                        </span>
                      </div>
                    </div>

                    <input
                      id="packaging-cover-title"
                      type="text"
                      data-testid="packaging-cover-title-input"
                      value={activeDeskFields.coverTitle}
                      onChange={(e) => updateActiveDeskField('coverTitle', e.target.value)}
                      placeholder={t(`board:packaging.placeholders.${deskPlatform}.coverTitle`)}
                      className={`w-full h-10 px-3.5 rounded-xl bg-[#0B0D11] border text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none transition-colors ${
                        coverTitleOverLimit
                          ? 'border-red-500/60 focus:border-red-500'
                          : 'border-white/[0.10] focus:border-[#38bdf8]/50'
                      }`}
                    />
                  </div>

                  {/* Field 2: Platform Caption / Post Body */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="packaging-caption"
                        className="text-xs font-medium text-zinc-300"
                      >{t('board:contentStudio.platformCaptionPostBody')}{' '}</label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid="packaging-format-breaks-btn"
                          onClick={() => {
                            if (!activeDeskFields.caption.trim()) return;
                            updateActiveDeskField(
                              'caption',
                              formatInstagramLineBreaks(activeDeskFields.caption)
                            );
                            showToast('Formatted scannable line breaks.');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[11px] text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                        >
                          <AlignLeft className="w-3 h-3 text-[#38bdf8]" />
                          <span>{t(`board:packaging.spacing.${deskPlatform}`)}</span>
                        </button>
                        <span
                          data-testid="packaging-caption-counter"
                          className={`text-[11px] font-mono tabular-nums ${
                            captionOverLimit ? 'text-red-400 font-semibold' : 'text-zinc-500'
                          }`}
                        >
                          {formatNumber(captionLength, language)}/
                          {formatNumber(activePlatformMeta.captionLimit, language)}
                        </span>
                      </div>
                    </div>

                    <AutoResizeTextarea
                      id="packaging-caption"
                      data-testid="packaging-caption-textarea"
                      value={activeDeskFields.caption}
                      onChange={(e) => updateActiveDeskField('caption', e.target.value)}
                      placeholder={t(`board:packaging.placeholders.${deskPlatform}.caption`)}
                      rows={7}
                      maxHeight={360}
                      className={`w-full px-3.5 py-3 rounded-xl bg-[#0B0D11] border text-sm text-zinc-100 placeholder:text-zinc-500 leading-relaxed focus:outline-none transition-colors ${
                        captionOverLimit
                          ? 'border-red-500/60 focus:border-red-500'
                          : 'border-white/[0.10] focus:border-[#38bdf8]/50'
                      }`}
                    />
                  </div>
                </div>

                {/* RIGHT COLUMN: Pinned Comment + Hashtags + Real Working Actions */}
                <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    {/* Field 3: Pinned First Comment / CTA */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="packaging-pinned-comment"
                        className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{t('board:contentStudio.pinnedFirstCommentCta')}</span>
                      </label>
                      <AutoResizeTextarea
                        id="packaging-pinned-comment"
                        data-testid="packaging-pinned-comment-input"
                        value={activeDeskFields.pinnedComment}
                        onChange={(e) => updateActiveDeskField('pinnedComment', e.target.value)}
                        placeholder={t(`board:packaging.placeholders.${deskPlatform}.pinnedComment`)}
                        rows={2}
                        maxHeight={140}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0D11] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500 leading-relaxed transition-colors"
                      />
                    </div>

                    {/* Field 4: Hashtags / Discovery Tags */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="packaging-hashtags"
                        className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                      >
                        <Hash className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{t('board:contentStudio.hashtagsDiscoveryTags')}</span>
                      </label>
                      <input
                        id="packaging-hashtags"
                        type="text"
                        data-testid="packaging-hashtags-input"
                        value={activeDeskFields.hashtags}
                        onChange={(e) => updateActiveDeskField('hashtags', e.target.value)}
                        onBlur={() => {
                          if (activeDeskFields.hashtags.trim()) {
                            updateActiveDeskField(
                              'hashtags',
                              formatHashtagsLine(activeDeskFields.hashtags)
                            );
                          }
                        }}
                        placeholder={activePlatformMeta.hashtagsPlaceholder}
                        className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D11] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors"
                      />
                      {parsedHashtagsPreview.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {parsedHashtagsPreview.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] text-[11px] text-zinc-400 font-mono"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Working Action Stack (NO fake Publish button) */}
                  <div className="pt-4 border-t border-white/[0.06] space-y-3">
                    <button
                      type="button"
                      data-testid="copy-platform-pack-btn"
                      onClick={() => {
                        const formatted = formatCopyablePlatformPack(
                          deskPlatform,
                          activeDeskFields
                        );
                        void copyToClipboard(
                          formatted,
                          'desk-pack',
                          `Copied ${activePlatformMeta.label} pack ✓`
                        );
                      }}
                      className="w-full inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#ffffff] hover:bg-[#38bdf8]/90 text-black text-sm font-semibold transition-colors cursor-pointer"
                    >
                      {copiedKey === 'desk-pack' ? (
                        <>
                          <Check className="w-4 h-4" />
                          <span>{t('board:contentStudio.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>{t('board:contentStudio.copyPlatformPack')}</span>
                        </>
                      )}
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="save-draft-pack-btn"
                        onClick={() => handleSaveDeskPost('draft')}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] hover:border-[#38bdf8]/40 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{t('board:contentStudio.saveDraft')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="mark-ready-pack-btn"
                        onClick={() => handleSaveDeskPost('ready')}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] hover:border-[#38bdf8]/40 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                        <span>{t('board:contentStudio.markReady')}</span>
                      </button>
                    </div>

                    {/* Add to Timeline & Calendar (Local YYYY-MM-DD + Time) */}
                    <div className="p-3 rounded-xl bg-[#0B0D11]/90 border border-white/[0.08] space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400">
                        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                          <Calendar className="w-3.5 h-3.5 text-[#38bdf8]" />{t('board:contentStudio.scheduleToTimelineCalendar')}{' '}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          aria-label={t('board:contentStudio.scheduleDate')}
                          data-testid="packaging-schedule-date"
                          value={deskSchedDate}
                          onChange={(e) => setDeskSchedDate(e.target.value)}
                          className="h-8 px-2.5 rounded-lg bg-[#111419] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-xs font-mono tabular-nums text-zinc-200"
                        />
                        <div className="relative flex items-center">
                          <Clock className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                          <input
                            type="time"
                            aria-label={t('board:contentStudio.scheduleTime')}
                            data-testid="packaging-schedule-time"
                            value={deskSchedTime}
                            onChange={(e) => setDeskSchedTime(e.target.value)}
                            className="w-full h-8 pl-8 pr-2 rounded-lg bg-[#111419] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-xs font-mono tabular-nums text-zinc-200"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="add-to-timeline-calendar-btn"
                        onClick={() => handleSaveDeskPost('scheduled')}
                        className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-[#38bdf8]/15 border border-white/[0.10] hover:border-[#38bdf8]/45 text-xs font-semibold text-zinc-100 hover:text-[#7dd3fc] transition-colors cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5 text-[#38bdf8]" />
                        <span>{t('board:contentStudio.addToTimelineCalendar')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ============================================================
            TAB 2: CENTERED MY CONTENT LIBRARY
            ============================================================ */}
        {subTab === 'my-content' && (
          <section data-testid="my-content-library" className="space-y-5">
            {/* Compact Filter Bar */}
            <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Status filter pills */}
                <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0D11] border border-white/[0.08]">
                  {STATUS_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`my-content-status-${f.id}`}
                      onClick={() => setStatusFilter(f.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        statusFilter === f.id
                          ? 'bg-[#ffffff] text-black font-semibold'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Platform filter pills */}
                <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0D11] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setPlatformFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      platformFilter === 'all'
                        ? 'bg-white/[0.10] text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >{t('board:contentStudio.all')}{' '}</button>
                  {PACKAGING_PLATFORMS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      data-testid={`my-content-platform-${p.id}`}
                      onClick={() => setPlatformFilter(p.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-colors cursor-pointer ${
                        platformFilter === p.id
                          ? 'bg-[#38bdf8]/20 text-[#7dd3fc]'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {p.short}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search Input */}
              <div className="relative w-full lg:w-64">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="my-content-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('board:contentStudio.searchSavedPacks')}
                  className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0B0D11] border border-white/[0.10] focus:border-[#38bdf8]/50 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors"
                />
              </div>
            </div>

            {/* Saved Packs Grid or Loading / Empty State */}
            {isHydrating && activeSavedPosts.length === 0 ? (
              <div
                data-testid="my-content-loading-skeleton"
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
              >
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-5 space-y-4 animate-pulse"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-5 w-20 rounded-full bg-white/[0.07]" />
                      <div className="h-5 w-16 rounded-full bg-white/[0.06]" />
                    </div>
                    <div className="space-y-2">
                      <div className="h-4 w-3/4 rounded bg-white/[0.08]" />
                      <div className="h-3 w-full rounded bg-white/[0.05]" />
                      <div className="h-3 w-5/6 rounded bg-white/[0.05]" />
                    </div>
                    <div className="pt-3 border-t border-white/[0.06] flex items-center gap-2">
                      <div className="h-7 w-24 rounded-lg bg-white/[0.07]" />
                      <div className="h-7 w-20 rounded-lg bg-white/[0.06]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : activeSavedPosts.length === 0 ? (
              <div
                data-testid="my-content-empty-state"
                className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-10 text-center space-y-3"
              >
                <div className="w-11 h-11 rounded-2xl bg-[#0B0D11] border border-white/[0.08] mx-auto flex items-center justify-center text-[#38bdf8]">
                  <Package className="w-5 h-5" />
                </div>
                <h3 className="text-base font-semibold text-zinc-100">{t('board:contentStudio.noSavedContentPacksYet')}{' '}</h3>
                <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">{t('board:contentStudio.multiplyAScriptOrRawIdea')}{' '}</p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setSubTab('studio')}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#ffffff] hover:bg-[#38bdf8]/90 text-black text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <span>{t('board:contentStudio.goToRepurposePackage')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-8 text-center space-y-3">
                <p className="text-sm font-medium text-zinc-200">{t('board:contentStudio.noContentPacksMatchYourCurrent')}{' '}</p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setPlatformFilter('all');
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.10] text-xs font-medium text-zinc-200 cursor-pointer"
                >{t('board:contentStudio.resetFilters')}{' '}</button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredPosts.map((post) => {
                  const isScheduled = post.status === 'scheduled' && Boolean(post.scheduledDateKey);
                  const previewLine = post.coverTitle || post.postText || 'No caption yet.';
                  const postCopyId = `post:${post.id}`;
                  const channels =
                    post.targetChannels && post.targetChannels.length > 0
                      ? post.targetChannels
                      : [resolvePrimaryPlatform(post.targetChannels, post.primaryPlatform)];

                  return (
                    <article
                      key={post.id}
                      data-testid={`my-content-card-${post.id}`}
                      className="bg-[#111419]/90 border border-white/[0.08] hover:border-[#38bdf8]/30 rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.32)] p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors"
                    >
                      <div className="space-y-2.5">
                        {/* Top Metadata Row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isScheduled ? (
                              <button
                                type="button"
                                onClick={() => onOpenTimelineCalendar?.(post.scheduledDateKey)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-medium hover:bg-emerald-500/25 transition-colors cursor-pointer"
                              >
                                <Calendar className="w-3 h-3" />
                                <span>{t('board:contentStudio.scheduled')}{' '}{formatScheduledChipDate(post.scheduledDateKey)}
                                </span>
                              </button>
                            ) : post.status === 'ready' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[#7dd3fc] text-[11px] font-medium">{t('board:contentStudio.ready')}{' '}</span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.10] text-zinc-300 text-[11px] font-medium capitalize">
                                {post.status}
                              </span>
                            )}

                            {channels.map((ch) => (
                              <span
                                key={ch}
                                className="px-1.5 py-0.5 rounded-md bg-[#0B0D11] border border-white/[0.08] text-[10px] font-mono text-zinc-400"
                              >
                                {PLATFORM_SHORT_MAP[ch] || ch.toUpperCase()}
                              </span>
                            ))}
                          </div>

                          <button
                            type="button"
                            aria-label={t('board:auto.delete', { v1: post.title })}
                            onClick={() => {
                              removeStudioPost(post.id);
                              if (editingPostId === post.id) resetPackagingDesk();
                              showToast('Deleted content pack.');
                            }}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Title & 2-Line Preview */}
                        <div className="space-y-1">
                          <h3 className="text-sm font-semibold text-zinc-100 leading-snug line-clamp-1">
                            {post.title}
                          </h3>
                          <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                            {previewLine}
                          </p>
                        </div>
                      </div>

                      {/* Inline Quick Schedule Drawer (when toggled) */}
                      {inlineSchedulePostId === post.id && (
                        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[#0B0D11] border border-[#38bdf8]/30">
                          <input
                            type="date"
                            value={inlineScheduleDate}
                            onChange={(e) => setInlineScheduleDate(e.target.value)}
                            className="flex-1 h-8 px-2 rounded-lg bg-[#111419] border border-white/[0.10] text-xs font-mono tabular-nums text-zinc-200 focus:outline-none focus:border-[#38bdf8]/50"
                          />
                          <button
                            type="button"
                            onClick={() => handleQuickScheduleSavedPost(post, inlineScheduleDate)}
                            className="h-8 px-3 rounded-lg bg-[#ffffff] hover:bg-[#38bdf8]/90 text-black text-xs font-semibold cursor-pointer"
                          >{t('board:contentStudio.confirm')}{' '}</button>
                          <button
                            type="button"
                            onClick={() => setInlineSchedulePostId(null)}
                            className="h-8 px-2 rounded-lg text-zinc-400 hover:text-zinc-200 text-xs cursor-pointer"
                          >{t('board:contentStudio.cancel')}{' '}</button>
                        </div>
                      )}

                      {/* Action Footer */}
                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => handleOpenPostInDesk(post)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/35 text-[#7dd3fc] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <span>{t('board:contentStudio.openInDesk')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopySavedPostPack(post)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
                        >
                          {copiedKey === postCopyId ? (
                            <Check className="w-3.5 h-3.5 text-[#38bdf8]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedKey === postCopyId ? t('board:auto.copied') : t('board:auto.copyPack')}</span>
                        </button>

                        {!isScheduled && (
                          <button
                            type="button"
                            onClick={() => {
                              setInlineSchedulePostId(
                                inlineSchedulePostId === post.id ? null : post.id
                              );
                              setInlineScheduleDate(post.scheduledDateKey || toLocalDateKey());
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.10] text-zinc-300 hover:text-zinc-100 text-xs font-medium transition-colors cursor-pointer ml-auto"
                          >
                            <Calendar className="w-3.5 h-3.5 text-[#38bdf8]" />
                            <span>{t('board:contentStudio.schedule')}</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
