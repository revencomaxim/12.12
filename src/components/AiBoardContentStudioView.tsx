import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  GripVertical,
  Layers,
  LayoutGrid,
  Loader2,
  Mail,
  PenTool,
  Plus,
  Repeat2,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
  Wand2,
  Zap,
} from 'lucide-react';
import { STARTER_STUDIO_POSTS } from '../data/aiBoardTemplates';
import {
  AiBoard,
  BrandProfile,
  ContentStudioSubTab,
  CopilotSelectedContext,
  RepurposePack,
  SocialPlatform,
  StudioPostProject,
} from '../types/aiBoard';
import { CalendarPlanItem, ScriptBlueprint } from '../types/script';
import { CarouselDeck } from '../utils/carouselUtils';
import { aiFetch } from '../utils/aiClientUtils';
import { toLocalDateKey } from '../utils/plannerUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface StudioDragPayload {
  sourceType: 'output' | 'script' | 'carousel' | 'calendar' | 'post';
  id: string;
  title: string;
  content: string;
  dateKey?: string;
}

interface AiBoardContentStudioViewProps {
  activeBrand: BrandProfile;
  boards: AiBoard[];
  activeBoardId?: string;
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  calendarTasks: CalendarPlanItem[];
  ultraEcoMode: boolean;
  studioPosts?: StudioPostProject[];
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
  onRescheduleCalendarTask?: (taskId: string, nextDateKey: string) => void;
  onDropItemToBoard?: (payload: {
    title: string;
    content: string;
    kind: 'note' | 'output' | 'carousel' | 'calendar';
  }) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
  onOpenExistingScript: (scriptId: string) => void;
  onOpenExistingCarousel: (deckId: string) => void;
}

const POST_CHANNELS: Array<{ id: SocialPlatform; label: string; short: string }> = [
  { id: 'instagram', label: 'Instagram', short: 'IG' },
  { id: 'tiktok', label: 'TikTok', short: 'TT' },
  { id: 'youtube', label: 'YouTube', short: 'YT' },
  { id: 'linkedin', label: 'LinkedIn', short: 'LI' },
  { id: 'facebook', label: 'Facebook', short: 'FB' },
  { id: 'x', label: 'X / Twitter', short: 'X' },
];

const STATUS_BADGE_MAP: Record<StudioPostProject['status'], string> = {
  draft: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  ready: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35',
  scheduled: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
  published: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  archived: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

export const AiBoardContentStudioView: React.FC<AiBoardContentStudioViewProps> = ({
  activeBrand,
  boards,
  activeBoardId,
  scripts,
  carouselDecks,
  calendarTasks,
  ultraEcoMode,
  studioPosts: externalStudioPosts,
  onSaveStudioPost,
  onUpdateStudioPostStatus,
  onDeleteStudioPost,
  onOpenBoardById,
  initialSubTab = 'studio',
  initialRepurposeSeed,
  onConsumeRepurposeSeed,
  onSendToScriptStudio,
  onSendToCarouselStudio,
  onScheduleCalendarPost,
  onRescheduleCalendarTask,
  onDropItemToBoard,
  onSelectCopilotContext,
  onOpenExistingScript,
  onOpenExistingCarousel,
}) => {
  const [subTab, setSubTab] = useState<ContentStudioSubTab>(initialSubTab);

  // Fallback internal studioPosts when caller does not supply state
  const [internalPosts, setInternalPosts] = useState<StudioPostProject[]>(() => STARTER_STUDIO_POSTS);
  const studioPosts = externalStudioPosts ?? internalPosts;

  const upsertStudioPost = (post: StudioPostProject) => {
    if (onSaveStudioPost) {
      onSaveStudioPost(post);
    } else {
      setInternalPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
    }
  };

  const changePostStatus = (id: string, status: StudioPostProject['status']) => {
    if (onUpdateStudioPostStatus) {
      onUpdateStudioPostStatus(id, status);
    } else {
      const nowIso = new Date().toISOString();
      setInternalPosts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status, updatedAt: nowIso } : p))
      );
    }
  };

  const removeStudioPost = (id: string) => {
    if (onDeleteStudioPost) {
      onDeleteStudioPost(id);
    } else {
      setInternalPosts((prev) => prev.filter((p) => p.id !== id));
    }
  };

  // Post Composer state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [composerTitle, setComposerTitle] = useState('');
  const [composerText, setComposerText] = useState('');
  const [composerChannels, setComposerChannels] = useState<SocialPlatform[]>(['instagram', 'tiktok']);
  const [composerMediaKind, setComposerMediaKind] = useState<'image' | 'video' | 'script'>('video');
  const [composerSchedDate, setComposerSchedDate] = useState(() => toLocalDateKey());
  const [composerSchedTime, setComposerSchedTime] = useState('09:30');
  const [isAssistingCopy, setIsAssistingCopy] = useState(false);

  // My Content pipeline filter
  const [pipelineFilter, setPipelineFilter] = useState<'all' | StudioPostProject['status']>('all');
  // Verified post metric logger state (no fake/estimated numbers)
  const [loggingMetricsPostId, setLoggingMetricsPostId] = useState<string | null>(null);
  const [metricDraft, setMetricDraft] = useState<{
    views: string;
    likes: string;
    comments: string;
    saves: string;
  }>({ views: '', likes: '', comments: '', saves: '' });

  // Calendar view state
  const [calendarMonthAnchor, setCalendarMonthAnchor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Performance window
  const [perfRange, setPerfRange] = useState<'7d' | '30d' | '90d'>('30d');

  // Repurpose Pack state
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceContent, setSourceContent] = useState('');
  const [isRepurposing, setIsRepurposing] = useState(false);
  const [repurposeError, setRepurposeError] = useState<string | null>(null);
  const [pack, setPack] = useState<RepurposePack | null>(null);

  // Quick calendar schedule form
  const [schedDate, setSchedDate] = useState(() => toLocalDateKey());
  const [schedTitle, setSchedTitle] = useState('');
  const [schedNotes, setSchedNotes] = useState('');

  // Universal cross-studio drag-and-drop state
  const [draggingItem, setDraggingItem] = useState<StudioDragPayload | null>(null);
  const [activeDropZone, setActiveDropZone] = useState<string | null>(null);
  const [dropFeedback, setDropFeedback] = useState<string | null>(null);

  const showDropFeedback = (msg: string) => {
    setDropFeedback(msg);
    window.setTimeout(() => setDropFeedback((cur) => (cur === msg ? null : cur)), 2800);
  };

  useEffect(() => {
    if (initialRepurposeSeed && initialRepurposeSeed.content) {
      setSourceTitle(initialRepurposeSeed.title);
      setSourceContent(initialRepurposeSeed.content);
      setComposerTitle(initialRepurposeSeed.title);
      setComposerText(initialRepurposeSeed.content);
      setSubTab('studio');
      onConsumeRepurposeSeed?.();
    }
  }, [initialRepurposeSeed, onConsumeRepurposeSeed]);

  const boardOutputs = useMemo(() => {
    const out: Array<{ id: string; boardId: string; boardTitle: string; title: string; content: string; updatedAt: string }> = [];
    for (const b of boards) {
      if (b.deletedAt) continue;
      for (const n of b.nodes) {
        if ((n.kind === 'output' || n.kind === 'content-project') && (n.content.trim() || n.contentProjectData?.postText)) {
          out.push({
            id: n.id,
            boardId: b.id,
            boardTitle: b.title,
            title: n.title,
            content: n.contentProjectData?.postText || n.content,
            updatedAt: n.updatedAt,
          });
        }
      }
    }
    return out;
  }, [boards]);

  const formatScriptContent = (s: ScriptBlueprint) =>
    s.timeline.map((b) => `${b.section}: ${b.spokenScript}`).join('\n\n') || s.title;

  const formatCarouselContent = (d: CarouselDeck) =>
    d.slides
      .map((sl, i) => `Slide ${i + 1}: ${sl.headline || ''}\n${sl.bodyCopy || ''}`.trim())
      .join('\n\n') || d.title;

  const toggleChannel = (ch: SocialPlatform) => {
    setComposerChannels((prev) =>
      prev.includes(ch) ? (prev.length > 1 ? prev.filter((c) => c !== ch) : prev) : [...prev, ch]
    );
  };

  const handleComposerAiAssist = async () => {
    if (isAssistingCopy) return;
    setIsAssistingCopy(true);
    try {
      const brandVoiceBlock = `Brand: ${activeBrand.name} (${activeBrand.handle})\nVoice: ${activeBrand.voiceSummary}\nStyle: ${activeBrand.speakingStyle}\nOffer: ${activeBrand.coreOffer}`;
      const resp = await aiFetch('/api/agent/composer-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: composerTitle.trim() || `${activeBrand.name} Content Post`,
          existingText: composerText.trim(),
          channels: composerChannels,
          brandVoiceBlock,
          promptGoal: 'Write crisp, scroll-stopping, native platform copy with a strong 1-line hook and clear save/comment CTA.',
        }),
      });
      const data = (await resp.json()) as { postText?: string; error?: string };
      if (!resp.ok || !data.postText) throw new Error(data.error || 'Assist failed');
      setComposerText(data.postText);
      showDropFeedback(`Refined post copy in ${activeBrand.name}'s voice`);
    } catch (err) {
      showDropFeedback(err instanceof Error ? err.message : 'Unable to assist copy');
    } finally {
      setIsAssistingCopy(false);
    }
  };

  const handleSavePostAction = (status: StudioPostProject['status']) => {
    const title = composerTitle.trim() || `${activeBrand.name} Post`;
    const postText = composerText.trim();
    if (!postText) {
      showDropFeedback('Write or assist your post copy before saving.');
      return;
    }
    const nowIso = new Date().toISOString();
    const post: StudioPostProject = {
      id: editingPostId || `post-${Date.now()}`,
      brandId: activeBrand.id,
      ...(activeBoardId ? { boardId: activeBoardId } : {}),
      title,
      postText,
      status,
      targetChannels: composerChannels,
      ...(status === 'scheduled'
        ? { scheduledDateKey: composerSchedDate, scheduledTime: composerSchedTime }
        : {}),
      mediaKind: composerMediaKind,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    upsertStudioPost(post);

    if (status === 'scheduled') {
      onScheduleCalendarPost({
        dateKey: composerSchedDate,
        title,
        notes: `[${composerChannels.map((c) => c.toUpperCase()).join(' + ')} @ ${composerSchedTime}] ${postText.slice(0, 180)}`,
      });
      showDropFeedback(`Scheduled "${title}" for ${composerSchedDate} at ${composerSchedTime}`);
    } else if (status === 'published') {
      showDropFeedback(`Marked "${title}" as Published!`);
    } else if (status === 'ready') {
      showDropFeedback(`Moved "${title}" to Ready-to-Post queue`);
    } else {
      showDropFeedback(`Saved "${title}" as Draft`);
    }

    setEditingPostId(null);
    setComposerTitle('');
    setComposerText('');
  };

  const loadIntoComposer = (post: StudioPostProject) => {
    setEditingPostId(post.id);
    setComposerTitle(post.title);
    setComposerText(post.postText);
    setComposerChannels(post.targetChannels.length > 0 ? post.targetChannels : ['instagram']);
    if (post.scheduledDateKey) setComposerSchedDate(post.scheduledDateKey);
    if (post.scheduledTime) setComposerSchedTime(post.scheduledTime);
    setSubTab('studio');
  };

  const serializeDragStart = (e: React.DragEvent, payload: StudioDragPayload) => {
    setDraggingItem(payload);
    try {
      e.dataTransfer.setData('application/x-mr-content', JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', `${payload.title}\n\n${payload.content}`);
      e.dataTransfer.effectAllowed = 'copyMove';
    } catch {
      // ignore synthetic DragEvent limitations
    }
  };

  const readDropPayload = (e: React.DragEvent): StudioDragPayload | null => {
    try {
      const raw = e.dataTransfer?.getData('application/x-mr-content');
      if (raw) {
        const parsed = JSON.parse(raw) as StudioDragPayload;
        if (parsed && parsed.title) return parsed;
      }
    } catch {
      // fallback
    }
    return draggingItem;
  };

  const handleDropToTarget = (
    target: 'ai-board' | 'scripts' | 'carousels' | 'calendar',
    e: React.DragEvent
  ) => {
    e.preventDefault();
    setActiveDropZone(null);
    const payload = readDropPayload(e);
    setDraggingItem(null);
    if (!payload) return;

    if (target === 'ai-board') {
      onDropItemToBoard?.({
        title: payload.title,
        content: payload.content,
        kind:
          payload.sourceType === 'carousel'
            ? 'carousel'
            : payload.sourceType === 'calendar'
              ? 'calendar'
              : payload.sourceType === 'output'
                ? 'output'
                : 'note',
      });
      showDropFeedback(`Moved "${payload.title}" to YouTuMax AI Agent Board`);
    } else if (target === 'scripts') {
      if (payload.sourceType === 'script') {
        showDropFeedback(`"${payload.title}" is already in Studio Scripts`);
        return;
      }
      onSendToScriptStudio(payload.title, payload.content);
      showDropFeedback(`Created Script Studio draft from "${payload.title}"`);
    } else if (target === 'carousels') {
      if (payload.sourceType === 'carousel') {
        showDropFeedback(`"${payload.title}" is already in Carousel Decks`);
        return;
      }
      onSendToCarouselStudio(payload.title, payload.content);
      showDropFeedback(`Created Carousel Deck from "${payload.title}"`);
    } else if (target === 'calendar') {
      if (payload.sourceType === 'calendar' && onRescheduleCalendarTask) {
        onRescheduleCalendarTask(payload.id, schedDate);
        showDropFeedback(`Rescheduled "${payload.title}" to ${schedDate}`);
      } else {
        onScheduleCalendarPost({
          dateKey: schedDate,
          title: payload.title,
          notes: `[${payload.sourceType.toUpperCase()}] ${payload.content.slice(0, 260)}`,
        });
        showDropFeedback(`Scheduled "${payload.title}" on ${schedDate}`);
      }
    }
  };

  const renderDropDock = () => (
    <div
      data-testid="content-studio-drop-dock"
      className="rounded-2xl border border-dashed border-[var(--ab-border)] p-3.5 space-y-2.5"
      style={{ backgroundColor: 'var(--ab-surface)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium flex items-center gap-2">
          <GripVertical className="w-3.5 h-3.5 text-[var(--ab-accent)]" />
          <span>
            Drag any Post, Carousel, Script, Board Output, or Calendar Task onto a target:
          </span>
        </div>
        {dropFeedback && (
          <span
            data-testid="content-studio-drop-feedback"
            className="text-xs font-semibold text-[var(--ab-accent)]"
          >
            {dropFeedback}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div
          data-testid="drop-target-ai-board"
          onDragOver={(e) => {
            e.preventDefault();
            setActiveDropZone('ai-board');
          }}
          onDragLeave={() => setActiveDropZone((z) => (z === 'ai-board' ? null : z))}
          onDrop={(e) => handleDropToTarget('ai-board', e)}
          className={`rounded-xl border-2 border-dashed px-3 py-2.5 transition-colors flex items-center gap-2 text-xs font-semibold ${
            activeDropZone === 'ai-board'
              ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
              : 'border-[var(--ab-border)] text-[var(--ab-text)]'
          }`}
          style={activeDropZone === 'ai-board' ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          <LayoutGrid className="w-4 h-4 text-[var(--ab-accent)] shrink-0" />
          <div className="min-w-0">
            <div className="truncate">YouTuMax AI Agent Board</div>
            <div className="text-[10px] font-normal text-[var(--ab-muted)] truncate">
              Drop to wire into Chat
            </div>
          </div>
        </div>

        <div
          data-testid="drop-target-scripts"
          onDragOver={(e) => {
            e.preventDefault();
            setActiveDropZone('scripts');
          }}
          onDragLeave={() => setActiveDropZone((z) => (z === 'scripts' ? null : z))}
          onDrop={(e) => handleDropToTarget('scripts', e)}
          className={`rounded-xl border-2 border-dashed px-3 py-2.5 transition-colors flex items-center gap-2 text-xs font-semibold ${
            activeDropZone === 'scripts'
              ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
              : 'border-[var(--ab-border)] text-[var(--ab-text)]'
          }`}
          style={activeDropZone === 'scripts' ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          <Film className="w-4 h-4 text-[var(--ab-accent)] shrink-0" />
          <div className="min-w-0">
            <div className="truncate">Studio Scripts</div>
            <div className="text-[10px] font-normal text-[var(--ab-muted)] truncate">
              Drop to adapt into script
            </div>
          </div>
        </div>

        <div
          data-testid="drop-target-carousels"
          onDragOver={(e) => {
            e.preventDefault();
            setActiveDropZone('carousels');
          }}
          onDragLeave={() => setActiveDropZone((z) => (z === 'carousels' ? null : z))}
          onDrop={(e) => handleDropToTarget('carousels', e)}
          className={`rounded-xl border-2 border-dashed px-3 py-2.5 transition-colors flex items-center gap-2 text-xs font-semibold ${
            activeDropZone === 'carousels'
              ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
              : 'border-[var(--ab-border)] text-[var(--ab-text)]'
          }`}
          style={activeDropZone === 'carousels' ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          <Layers className="w-4 h-4 text-[var(--ab-accent)] shrink-0" />
          <div className="min-w-0">
            <div className="truncate">Carousel Decks</div>
            <div className="text-[10px] font-normal text-[var(--ab-muted)] truncate">
              Drop to turn into slides
            </div>
          </div>
        </div>

        <div
          data-testid="drop-target-calendar"
          onDragOver={(e) => {
            e.preventDefault();
            setActiveDropZone('calendar');
          }}
          onDragLeave={() => setActiveDropZone((z) => (z === 'calendar' ? null : z))}
          onDrop={(e) => handleDropToTarget('calendar', e)}
          className={`rounded-xl border-2 border-dashed px-3 py-2 transition-colors flex items-center justify-between gap-2 text-xs font-semibold ${
            activeDropZone === 'calendar'
              ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
              : 'border-[var(--ab-border)] text-[var(--ab-text)]'
          }`}
          style={activeDropZone === 'calendar' ? undefined : { backgroundColor: 'var(--ab-surface-subtle)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-4 h-4 text-[var(--ab-accent)] shrink-0" />
            <div className="min-w-0">
              <div className="truncate">Calendar</div>
              <input
                type="date"
                aria-label="Target calendar drop date"
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                className="bg-transparent text-[10px] font-mono text-[var(--ab-muted)] focus:outline-none cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const filteredPosts = useMemo(() => {
    if (pipelineFilter === 'all') return studioPosts;
    return studioPosts.filter((p) => p.status === pipelineFilter);
  }, [studioPosts, pipelineFilter]);

  const readyPosts = useMemo(
    () => studioPosts.filter((p) => p.status === 'ready' || p.status === 'draft'),
    [studioPosts]
  );

  // Month calendar matrix
  const monthDays = useMemo(() => {
    const year = calendarMonthAnchor.getFullYear();
    const month = calendarMonthAnchor.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateKey: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ dateKey: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ dateKey: `${year}-${mm}-${dd}`, dayNum: d });
    }
    return cells;
  }, [calendarMonthAnchor]);

  const todayKey = toLocalDateKey();

  const performanceStats = useMemo(() => {
    const cutoffDays = perfRange === '7d' ? 7 : perfRange === '30d' ? 30 : 90;
    const cutoffTs = Date.now() - cutoffDays * 86400000;

    const publishedPosts = studioPosts.filter(
      (p) =>
        p.status === 'published' &&
        (new Date(p.updatedAt).getTime() >= cutoffTs || Number.isNaN(new Date(p.updatedAt).getTime()))
    );
    const loggedScripts = scripts.filter((s) => Boolean(s.performanceLog));

    const postViews = publishedPosts.reduce((acc, p) => acc + (p.views || 0), 0);
    const postLikes = publishedPosts.reduce((acc, p) => acc + (p.likes || 0), 0);
    const postComments = publishedPosts.reduce((acc, p) => acc + (p.comments || 0), 0);
    const postSaves = publishedPosts.reduce((acc, p) => acc + (p.saves || 0), 0);

    const scriptViews = loggedScripts.reduce((acc, s) => acc + (s.performanceLog?.views || 0), 0);
    const scriptSaves = loggedScripts.reduce((acc, s) => acc + (s.performanceLog?.saves || 0), 0);
    const scriptFollowers = loggedScripts.reduce((acc, s) => acc + (s.performanceLog?.followersGained || 0), 0);

    const hasVerifiedPostMetrics = publishedPosts.some(
      (p) =>
        (typeof p.views === 'number' && p.views > 0) ||
        (typeof p.likes === 'number' && p.likes > 0) ||
        (typeof p.comments === 'number' && p.comments > 0) ||
        (typeof p.saves === 'number' && p.saves > 0)
    );
    const hasVerifiedMetrics = hasVerifiedPostMetrics || loggedScripts.length > 0;

    return {
      publishedPosts,
      loggedScripts,
      hasVerifiedMetrics,
      totalViews: postViews + scriptViews,
      totalLikesComments: postLikes + postComments,
      totalSaves: postSaves + scriptSaves,
      totalFollowers: scriptFollowers,
    };
  }, [studioPosts, scripts, perfRange]);

  const startLoggingPostMetrics = (p: StudioPostProject) => {
    setLoggingMetricsPostId(p.id);
    setMetricDraft({
      views: typeof p.views === 'number' && p.views > 0 ? String(p.views) : '',
      likes: typeof p.likes === 'number' && p.likes > 0 ? String(p.likes) : '',
      comments: typeof p.comments === 'number' && p.comments > 0 ? String(p.comments) : '',
      saves: typeof p.saves === 'number' && p.saves > 0 ? String(p.saves) : '',
    });
  };

  const saveLoggedPostMetrics = (p: StudioPostProject) => {
    const parseNonNeg = (raw: string): number | undefined => {
      const cleaned = raw.replace(/,/g, '').trim();
      if (!cleaned) return undefined;
      const n = Math.max(0, Math.round(Number(cleaned)));
      return Number.isFinite(n) ? n : undefined;
    };
    upsertStudioPost({
      ...p,
      views: parseNonNeg(metricDraft.views),
      likes: parseNonNeg(metricDraft.likes),
      comments: parseNonNeg(metricDraft.comments),
      saves: parseNonNeg(metricDraft.saves),
      updatedAt: new Date().toISOString(),
    });
    setLoggingMetricsPostId(null);
    showDropFeedback(`Saved verified metrics for "${p.title}"`);
  };

  const handleGenerateRepurpose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sourceContent.trim().length < 20 || isRepurposing) return;
    setRepurposeError(null);
    setIsRepurposing(true);
    try {
      const brandVoiceBlock = `Brand: ${activeBrand.name} (${activeBrand.handle})\nVoice: ${activeBrand.voiceSummary}\nStyle: ${activeBrand.speakingStyle}\nAudience: ${activeBrand.targetAudience}\nOffer: ${activeBrand.coreOffer}`;
      const resp = await aiFetch('/api/board/repurpose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceTitle: sourceTitle.trim() || `${activeBrand.name} Content Idea`,
          sourceContent: sourceContent.trim(),
          brandVoiceBlock,
          ecoMode: ultraEcoMode,
        }),
      });
      const data = (await resp.json()) as { pack?: RepurposePack; error?: string };
      if (!resp.ok || !data.pack) {
        throw new Error(data.error || 'Repurpose Pack generation failed.');
      }
      setPack(data.pack);
    } catch (err) {
      setRepurposeError(err instanceof Error ? err.message : 'Unable to generate Repurpose Pack.');
    } finally {
      setIsRepurposing(false);
    }
  };

  const handleScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedTitle.trim()) return;
    onScheduleCalendarPost({
      dateKey: schedDate,
      title: schedTitle.trim(),
      notes: schedNotes.trim(),
    });
    showDropFeedback(`Scheduled "${schedTitle.trim()}" for ${schedDate}`);
    setSchedTitle('');
    setSchedNotes('');
  };

  return (
    <div
      data-testid="ai-board-content-studio-view"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header + 4-Tab Studio Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">Content Studio</h1>
            <p className="text-xs sm:text-sm text-[var(--ab-muted)] mt-0.5">
              Compose posts, repurpose scripts in {activeBrand.name}&apos;s voice, manage your pipeline, and schedule across channels.
            </p>
          </div>
          <div
            className="flex flex-wrap sm:inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)] max-w-full"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            {(
              [
                ['studio', 'Studio Composer'],
                ['my-content', 'My Content'],
                ['calendar', 'Calendar'],
                ['performance', 'Performance'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-testid={`content-studio-tab-${id}`}
                onClick={() => setSubTab(id)}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  subTab === id
                    ? 'text-white'
                    : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                }`}
                style={subTab === id ? { backgroundColor: 'var(--ab-accent)' } : undefined}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* 1. STUDIO COMPOSER + MULTI-FORMAT REPURPOSE */}
        {subTab === 'studio' && (
          <div className="space-y-5">
            {dropFeedback && (
              <div className="rounded-xl border border-[var(--ab-accent)]/40 bg-[var(--ab-accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--ab-accent)]">
                {dropFeedback}
              </div>
            )}

            {/* Post Composer Card */}
            <section
              data-testid="content-studio-post-composer"
              className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PenTool className="w-4 h-4 text-[var(--ab-accent)]" />
                  <h2 className="text-sm font-semibold">
                    {editingPostId ? 'Edit Studio Post' : 'Post Composer'}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(boardOutputs.length > 0 || scripts.length > 0) && (
                    <select
                      aria-label="Pull draft from Board Output or Script"
                      defaultValue=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const bo = boardOutputs.find((o) => `bo:${o.id}` === val);
                        if (bo) {
                          setComposerTitle(bo.title);
                          setComposerText(bo.content);
                          return;
                        }
                        const sc = scripts.find((s) => `sc:${s.id}` === val);
                        if (sc) {
                          setComposerTitle(sc.title);
                          setComposerText(formatScriptContent(sc));
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs cursor-pointer max-w-[230px]"
                    >
                      <option value="">Attach Board Output or Script...</option>
                      {boardOutputs.slice(0, 8).map((o) => (
                        <option key={o.id} value={`bo:${o.id}`}>
                          Board · {o.title}
                        </option>
                      ))}
                      {scripts.slice(0, 8).map((s) => (
                        <option key={s.id} value={`sc:${s.id}`}>
                          Script · {s.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    data-testid="composer-help-me-write-btn"
                    disabled={isAssistingCopy}
                    onClick={() => void handleComposerAiAssist()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--ab-accent)]/50 bg-[var(--ab-accent-soft)] text-[var(--ab-accent)] text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {isAssistingCopy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    {isAssistingCopy ? 'Writing...' : 'Help me write'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 space-y-3">
                  <AutoResizeTextarea
                    minHeight={38}
                    maxHeight={120}
                    rows={1}
                    value={composerTitle}
                    onChange={(e) => setComposerTitle(e.target.value)}
                    placeholder="Post title or campaign headline..."
                    className="w-full px-3.5 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs font-semibold focus:outline-none focus:border-[var(--ab-accent)]"
                  />
                  <AutoResizeTextarea
                    minHeight={120}
                    maxHeight={460}
                    rows={5}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    placeholder={`Write your caption, LinkedIn post, or spoken hook script in ${activeBrand.name}'s voice — or click "Help me write"...`}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs leading-relaxed focus:outline-none focus:border-[var(--ab-accent)]"
                  />
                </div>

                <div className="lg:col-span-4 space-y-3 rounded-xl border border-[var(--ab-border)] p-3.5" style={{ backgroundColor: 'var(--ab-surface-subtle)' }}>
                  <div>
                    <div className="text-[11px] font-semibold text-[var(--ab-muted)] mb-1.5">Post To Channels</div>
                    <div className="flex flex-wrap gap-1.5">
                      {POST_CHANNELS.map((ch) => {
                        const active = composerChannels.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => toggleChannel(ch.id)}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                              active
                                ? 'border-[var(--ab-accent)] text-white'
                                : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                            }`}
                            style={active ? { backgroundColor: 'var(--ab-accent)' } : undefined}
                          >
                            {ch.short} · {ch.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-[var(--ab-muted)] mb-1">Media Format</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['video', 'image', 'script'] as const).map((mk) => (
                        <button
                          key={mk}
                          type="button"
                          onClick={() => setComposerMediaKind(mk)}
                          className={`py-1 rounded-md border text-[11px] font-medium capitalize cursor-pointer ${
                            composerMediaKind === mk
                              ? 'border-[var(--ab-accent)] text-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                              : 'border-[var(--ab-border)] text-[var(--ab-muted)]'
                          }`}
                        >
                          {mk}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-semibold text-[var(--ab-muted)] mb-1">Schedule Slot</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        aria-label="Schedule post date"
                        value={composerSchedDate}
                        onChange={(e) => setComposerSchedDate(e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                      />
                      <input
                        type="time"
                        aria-label="Schedule post time"
                        value={composerSchedTime}
                        onChange={(e) => setComposerSchedTime(e.target.value)}
                        className="px-2 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleSavePostAction('draft')}
                      className="py-2 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs font-semibold hover:border-[var(--ab-accent)] cursor-pointer"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSavePostAction('ready')}
                      className="py-2 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-300 text-xs font-semibold hover:bg-cyan-500/25 cursor-pointer"
                    >
                      Mark Ready
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSavePostAction('scheduled')}
                      className="py-2 rounded-lg text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1"
                      style={{ backgroundColor: 'var(--ab-accent)' }}
                    >
                      <Clock className="w-3 h-3" /> Schedule
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSavePostAction('published')}
                      className="py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1"
                    >
                      <Send className="w-3 h-3" /> Publish
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Multi-Format Repurpose Engine */}
            <form
              onSubmit={handleGenerateRepurpose}
              className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Repeat2 className="w-4 h-4 text-[var(--ab-accent)]" />
                    Multi-Format Repurpose Engine
                  </h2>
                  <p className="text-xs text-[var(--ab-muted)] mt-0.5">
                    Multiply one raw voice spark, script, or board summary into 2 Reels, 1 Carousel, 1 Newsletter, and 10 Hooks.
                  </p>
                </div>
                {scripts.length > 0 && (
                  <select
                    aria-label="Load an existing studio script"
                    defaultValue=""
                    onChange={(e) => {
                      const s = scripts.find((item) => item.id === e.target.value);
                      if (!s) return;
                      setSourceTitle(s.title);
                      setSourceContent(formatScriptContent(s));
                    }}
                    className="px-3 py-2 sm:py-1.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs cursor-pointer max-w-full sm:max-w-[240px]"
                  >
                    <option value="">Import from Script Studio...</option>
                    {scripts.slice(0, 15).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <AutoResizeTextarea
                minHeight={38}
                maxHeight={120}
                rows={1}
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                placeholder="Core topic or working title..."
                className="w-full px-3.5 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
              <AutoResizeTextarea
                minHeight={104}
                maxHeight={420}
                rows={4}
                required
                value={sourceContent}
                onChange={(e) => setSourceContent(e.target.value)}
                placeholder="Paste your raw idea, voice note transcript, winning video breakdown, or script draft..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs leading-relaxed focus:outline-none focus:border-[var(--ab-accent)]"
              />

              {repurposeError && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
                  {repurposeError}
                </div>
              )}

              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={isRepurposing || sourceContent.trim().length < 20}
                  className="min-h-[44px] sm:min-h-0 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--ab-accent)' }}
                >
                  {isRepurposing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {isRepurposing ? 'Multiplying Across Formats...' : 'Generate Multi-Format Repurpose Pack'}
                </button>
              </div>
            </form>

            {pack && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-3"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Film className="w-4 h-4 text-[var(--ab-accent)]" />
                    Reels / TikTok Scripts ({pack.reelsScripts.length})
                  </h3>
                  {pack.reelsScripts.map((reel, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[var(--ab-border)] p-3.5 space-y-2"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold">{reel.title}</div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setComposerTitle(reel.title);
                              setComposerText(`${reel.hook}\n\n${reel.body}\n\n${reel.cta}`);
                            }}
                            className="text-[11px] font-semibold text-cyan-400 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Load in Composer
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSendToScriptStudio(
                                reel.title,
                                `${reel.hook}\n\n${reel.body}\n\n${reel.cta}\n\nVisual: ${reel.visualDirection}`
                              )
                            }
                            className="text-[11px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Script Studio
                          </button>
                        </div>
                      </div>
                      <p className="text-xs font-medium">Hook: {reel.hook}</p>
                      <p className="text-xs text-[var(--ab-muted)] whitespace-pre-wrap">{reel.body}</p>
                      <p className="text-[11px] text-[var(--ab-muted)]">CTA: {reel.cta}</p>
                    </div>
                  ))}
                </div>

                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-3"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[var(--ab-accent)]" />
                      Carousel Outline ({pack.carouselOutline.slides.length} Slides)
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        onSendToCarouselStudio(
                          pack.carouselOutline.title,
                          pack.carouselOutline.slides
                            .map((s) => `Slide ${s.slideNumber}: ${s.headline}\n${s.body}`)
                            .join('\n\n')
                        )
                      }
                      className="text-[11px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Open in Carousel Designer
                    </button>
                  </div>
                  <div className="space-y-2">
                    {pack.carouselOutline.slides.map((s) => (
                      <div
                        key={s.slideNumber}
                        className="rounded-xl border border-[var(--ab-border)] px-3 py-2 text-xs"
                        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        <div className="font-semibold">
                          <span className="font-mono text-[var(--ab-accent)] mr-1.5">0{s.slideNumber}</span>
                          {s.headline}
                        </div>
                        <div className="text-[var(--ab-muted)] mt-0.5">{s.body}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-2.5"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[var(--ab-accent)]" />
                    Newsletter Dispatch
                  </h3>
                  <div className="text-xs font-semibold">Subject: {pack.newsletterEmail.subject}</div>
                  <div className="text-[11px] text-[var(--ab-muted)]">
                    Preview: {pack.newsletterEmail.previewText}
                  </div>
                  <p className="text-xs leading-relaxed whitespace-pre-wrap pt-1">
                    {pack.newsletterEmail.body}
                  </p>
                </div>

                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-2.5"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <h3 className="text-sm font-semibold flex items-center gap-2">
                    <Zap className="w-4 h-4 text-[var(--ab-accent)]" />
                    10 Hook Variations
                  </h3>
                  <ol className="space-y-1.5 text-xs">
                    {pack.hookVariations.map((h, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="font-mono text-[var(--ab-muted)] tabular-nums w-5 shrink-0">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span>{h}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. MY CONTENT (Pipeline Posts + Cross-Studio Library) */}
        {subTab === 'my-content' && (
          <div className="space-y-5">
            {renderDropDock()}

            {/* Studio Posts Pipeline */}
            <section
              className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-4"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'draft', 'ready', 'scheduled', 'published', 'archived'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPipelineFilter(st)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer border transition-colors ${
                        pipelineFilter === st
                          ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)] text-[var(--ab-accent)]'
                          : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                      }`}
                    >
                      {st === 'all' ? `All Posts (${studioPosts.length})` : st}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('studio')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--ab-accent)' }}
                >
                  <Plus className="w-3.5 h-3.5" /> New Post
                </button>
              </div>

              {filteredPosts.length === 0 ? (
                <p className="text-xs text-[var(--ab-muted)] py-3">
                  No posts match this pipeline filter yet. Compose a new post in Studio Composer or send a script card here.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredPosts.map((post) => (
                    <article
                      key={post.id}
                      draggable
                      onDragStart={(e) =>
                        serializeDragStart(e, {
                          sourceType: 'post',
                          id: post.id,
                          title: post.title,
                          content: post.postText,
                        })
                      }
                      className="rounded-xl border border-[var(--ab-border)] p-3.5 flex flex-col justify-between gap-3 hover:border-[var(--ab-accent)] cursor-grab active:cursor-grabbing"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                              STATUS_BADGE_MAP[post.status]
                            }`}
                          >
                            {post.status}
                          </span>
                          <div className="flex items-center gap-1">
                            {post.targetChannels.slice(0, 4).map((ch) => (
                              <span
                                key={ch}
                                className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[var(--ab-surface)] border border-[var(--ab-border)] text-[var(--ab-muted)]"
                              >
                                {ch.slice(0, 2)}
                              </span>
                            ))}
                          </div>
                        </div>
                        <h3 className="text-xs font-bold leading-snug">{post.title}</h3>
                        <p className="text-[11px] text-[var(--ab-muted)] line-clamp-3 whitespace-pre-wrap">
                          {post.postText}
                        </p>
                        {post.scheduledDateKey && (
                          <div className="text-[10px] font-mono text-indigo-300">
                            Scheduled: {post.scheduledDateKey} {post.scheduledTime || ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-[var(--ab-border)] text-[11px]">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => loadIntoComposer(post)}
                            className="text-[var(--ab-accent)] font-semibold hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          {post.status !== 'published' && (
                            <button
                              type="button"
                              onClick={() => changePostStatus(post.id, 'published')}
                              className="text-emerald-400 hover:underline cursor-pointer"
                            >
                              Publish
                            </button>
                          )}
                          {post.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={() => changePostStatus(post.id, 'archived')}
                              aria-label={`Archive ${post.title}`}
                              className="text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                            >
                              <Archive className="w-3 h-3 inline" />
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {post.boardId && onOpenBoardById && (
                            <button
                              type="button"
                              onClick={() => onOpenBoardById(post.boardId!)}
                              className="text-[10px] font-mono text-cyan-400 hover:underline cursor-pointer"
                            >
                              Board →
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete ${post.title}`}
                            onClick={() => removeStudioPost(post.id)}
                            className="text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Existing 3-Column Cross-Studio Assets */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section
                data-testid="my-content-col-outputs"
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('col-board');
                }}
                onDragLeave={() => setActiveDropZone((z) => (z === 'col-board' ? null : z))}
                onDrop={(e) => handleDropToTarget('ai-board', e)}
                className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                  activeDropZone === 'col-board'
                    ? 'border-[var(--ab-accent)] ring-1 ring-[var(--ab-accent)]'
                    : 'border-[var(--ab-border)]'
                }`}
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                  <span>Board Outputs ({boardOutputs.length})</span>
                  <span className="text-[10px]">Drop → Board</span>
                </div>
                {boardOutputs.length === 0 ? (
                  <p className="text-xs text-[var(--ab-muted)]">
                    Click &ldquo;Card&rdquo; on any YouTuMax Agent reply or drag a Carousel/Script here.
                  </p>
                ) : (
                  boardOutputs.slice(0, 12).map((o) => (
                    <div
                      key={o.id}
                      draggable
                      data-testid={`draggable-output-${o.id}`}
                      onDragStart={(e) =>
                        serializeDragStart(e, {
                          sourceType: 'output',
                          id: o.id,
                          title: o.title,
                          content: o.content,
                        })
                      }
                      onDragEnd={() => {
                        setDraggingItem(null);
                        setActiveDropZone(null);
                      }}
                      onClick={() =>
                        onSelectCopilotContext?.({
                          kind: 'board-card',
                          id: o.id,
                          title: o.title,
                          subtitle: `Strategy Board Output · ${o.boardTitle}`,
                          snippet: o.content.slice(0, 500),
                        })
                      }
                      className="rounded-xl border border-[var(--ab-border)] p-3 space-y-1.5 cursor-grab active:cursor-grabbing hover:border-[var(--ab-accent)] transition-colors"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold truncate">{o.title}</div>
                        <GripVertical className="w-3.5 h-3.5 text-[var(--ab-muted)] shrink-0" />
                      </div>
                      <div className="text-[11px] text-[var(--ab-muted)] truncate">{o.boardTitle}</div>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setComposerTitle(o.title);
                            setComposerText(o.content);
                            setSubTab('studio');
                          }}
                          className="text-cyan-400 hover:underline cursor-pointer"
                        >
                          Composer
                        </button>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSendToScriptStudio(o.title, o.content);
                          }}
                          className="text-[var(--ab-accent)] hover:underline cursor-pointer"
                        >
                          To Script
                        </button>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSendToCarouselStudio(o.title, o.content);
                          }}
                          className="text-[var(--ab-accent)] hover:underline cursor-pointer"
                        >
                          To Carousel
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </section>

              <section
                data-testid="my-content-col-scripts"
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('col-scripts');
                }}
                onDragLeave={() => setActiveDropZone((z) => (z === 'col-scripts' ? null : z))}
                onDrop={(e) => handleDropToTarget('scripts', e)}
                className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                  activeDropZone === 'col-scripts'
                    ? 'border-[var(--ab-accent)] ring-1 ring-[var(--ab-accent)]'
                    : 'border-[var(--ab-border)]'
                }`}
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                  <span>Studio Scripts ({scripts.length})</span>
                  <span className="text-[10px]">Draggable</span>
                </div>
                {scripts.slice(0, 12).map((s) => {
                  const scriptText = formatScriptContent(s);
                  return (
                    <div
                      key={s.id}
                      draggable
                      data-testid={`draggable-script-${s.id}`}
                      onDragStart={(e) =>
                        serializeDragStart(e, {
                          sourceType: 'script',
                          id: s.id,
                          title: s.title,
                          content: scriptText,
                        })
                      }
                      onDragEnd={() => {
                        setDraggingItem(null);
                        setActiveDropZone(null);
                      }}
                      className="rounded-xl border border-[var(--ab-border)] p-3 hover:border-[var(--ab-accent)] cursor-grab active:cursor-grabbing transition-colors space-y-1.5"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenExistingScript(s.id)}
                          className="text-left text-xs font-semibold truncate hover:text-[var(--ab-accent)] cursor-pointer"
                        >
                          {s.title}
                        </button>
                        <GripVertical className="w-3.5 h-3.5 text-[var(--ab-muted)] shrink-0" />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--ab-muted)]">
                        <span className="truncate">
                          {s.category} · {s.productionStage || 'scripted'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0 font-sans">
                          {onDropItemToBoard && (
                            <button
                              type="button"
                              onClick={() => {
                                onDropItemToBoard({
                                  title: s.title,
                                  content: scriptText,
                                  kind: 'note',
                                });
                                showDropFeedback(`Sent "${s.title}" to Strategy Board`);
                              }}
                              className="text-[10px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer"
                            >
                              → Board
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>

              <section
                data-testid="my-content-col-carousels"
                onDragOver={(e) => {
                  e.preventDefault();
                  setActiveDropZone('col-carousels');
                }}
                onDragLeave={() => setActiveDropZone((z) => (z === 'col-carousels' ? null : z))}
                onDrop={(e) => handleDropToTarget('carousels', e)}
                className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                  activeDropZone === 'col-carousels'
                    ? 'border-[var(--ab-accent)] ring-1 ring-[var(--ab-accent)]'
                    : 'border-[var(--ab-border)]'
                }`}
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                  <span>Carousel Decks ({carouselDecks.length})</span>
                  <span className="text-[10px]">Draggable</span>
                </div>
                {carouselDecks.slice(0, 12).map((d) => {
                  const carouselText = formatCarouselContent(d);
                  return (
                    <div
                      key={d.id}
                      draggable
                      data-testid={`draggable-carousel-${d.id}`}
                      onDragStart={(e) =>
                        serializeDragStart(e, {
                          sourceType: 'carousel',
                          id: d.id,
                          title: d.title,
                          content: carouselText,
                        })
                      }
                      onDragEnd={() => {
                        setDraggingItem(null);
                        setActiveDropZone(null);
                      }}
                      className="rounded-xl border border-[var(--ab-border)] p-3 hover:border-[var(--ab-accent)] cursor-grab active:cursor-grabbing transition-colors space-y-1.5"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenExistingCarousel(d.id)}
                          className="text-left text-xs font-semibold truncate hover:text-[var(--ab-accent)] cursor-pointer"
                        >
                          {d.title}
                        </button>
                        <GripVertical className="w-3.5 h-3.5 text-[var(--ab-muted)] shrink-0" />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--ab-muted)]">
                        <span>
                          {d.slides.length} slides · {d.aspectRatio || '4:5'}
                        </span>
                        {onDropItemToBoard && (
                          <button
                            type="button"
                            onClick={() => {
                              onDropItemToBoard({
                                title: d.title,
                                content: carouselText,
                                kind: 'carousel',
                              });
                              showDropFeedback(`Sent "${d.title}" to Strategy Board`);
                            }}
                            className="text-[10px] font-semibold text-[var(--ab-accent)] hover:underline cursor-pointer font-sans"
                          >
                            → Board
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            </div>
          </div>
        )}

        {/* 3. CALENDAR (Month Grid + Ready-to-Post Queue + Synced Form) */}
        {subTab === 'calendar' && (
          <div className="space-y-4">
            {renderDropDock()}

            {/* Month Grid + Ready-to-Post Queue */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div
                className="lg:col-span-8 rounded-2xl border border-[var(--ab-border)] p-4 space-y-3"
                style={{ backgroundColor: 'var(--ab-surface)' }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[var(--ab-accent)]" />
                    {calendarMonthAnchor.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                  </h2>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() =>
                        setCalendarMonthAnchor(
                          (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        setCalendarMonthAnchor(new Date(now.getFullYear(), now.getMonth(), 1));
                        setSchedDate(todayKey);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-[var(--ab-border)] text-xs font-medium cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() =>
                        setCalendarMonthAnchor(
                          (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-mono uppercase text-[var(--ab-muted)]">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d} className="py-1">
                      {d}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {monthDays.map((cell, idx) => {
                    if (!cell.dateKey) {
                      return <div key={`empty-${idx}`} className="min-h-[68px] rounded-lg opacity-30" />;
                    }
                    const isToday = cell.dateKey === todayKey;
                    const isSelected = cell.dateKey === schedDate;
                    const itemsForDay = [
                      ...calendarTasks
                        .filter((t) => t.dateKey === cell.dateKey)
                        .map((t) => ({ id: t.id, title: t.title, kind: 'task' as const })),
                      ...studioPosts
                        .filter((p) => p.scheduledDateKey === cell.dateKey)
                        .map((p) => ({ id: p.id, title: p.title, kind: 'post' as const })),
                    ];
                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => setSchedDate(cell.dateKey!)}
                        className={`min-h-[72px] p-1.5 rounded-lg border text-left flex flex-col gap-1 transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[var(--ab-accent)] bg-[var(--ab-accent-soft)]'
                            : isToday
                              ? 'border-cyan-400/60 bg-cyan-500/10'
                              : 'border-[var(--ab-border)] hover:border-[var(--ab-muted)]'
                        }`}
                      >
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            isToday ? 'text-cyan-400 font-bold' : 'text-[var(--ab-muted)]'
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                        {itemsForDay.slice(0, 2).map((item) => (
                          <span
                            key={item.id}
                            className="text-[10px] leading-tight truncate px-1 py-0.5 rounded bg-[var(--ab-surface-subtle)] text-[var(--ab-text)] w-full"
                          >
                            {item.title}
                          </span>
                        ))}
                        {itemsForDay.length > 2 && (
                          <span className="text-[9px] text-[var(--ab-accent)] font-mono">
                            +{itemsForDay.length - 2} more
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Ready to Post Queue + Quick Form */}
              <div className="lg:col-span-4 space-y-4">
                <div
                  className="rounded-2xl border border-[var(--ab-border)] p-4 space-y-2.5"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                      Ready to Post ({readyPosts.length})
                    </h3>
                    <span className="text-[10px] text-[var(--ab-muted)] font-mono">Target: {schedDate}</span>
                  </div>
                  {readyPosts.length === 0 ? (
                    <p className="text-xs text-[var(--ab-muted)]">
                      No ready posts queued yet. Create one in Studio Composer.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {readyPosts.map((post) => (
                        <div
                          key={post.id}
                          className="rounded-xl border border-[var(--ab-border)] p-2.5 flex items-center justify-between gap-2 text-xs"
                          style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{post.title}</div>
                            <div className="text-[10px] text-[var(--ab-muted)] uppercase font-mono">
                              {post.targetChannels.join(' · ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              upsertStudioPost({
                                ...post,
                                status: 'scheduled',
                                scheduledDateKey: schedDate,
                                updatedAt: new Date().toISOString(),
                              });
                              onScheduleCalendarPost({
                                dateKey: schedDate,
                                title: post.title,
                                notes: post.postText.slice(0, 180),
                              });
                              showDropFeedback(`Scheduled "${post.title}" on ${schedDate}`);
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                            style={{ backgroundColor: 'var(--ab-accent)' }}
                          >
                            Schedule
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleScheduleSubmit}
                  className="rounded-2xl border border-[var(--ab-border)] p-4 space-y-3"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ab-muted)]">
                    Quick Add Slot ({activeBrand.name})
                  </h2>
                  <input
                    type="date"
                    value={schedDate}
                    onChange={(e) => setSchedDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                  <input
                    required
                    value={schedTitle}
                    onChange={(e) => setSchedTitle(e.target.value)}
                    placeholder="e.g. Top 3 Mistakes Holding Beginners Back"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                  <textarea
                    rows={2}
                    value={schedNotes}
                    onChange={(e) => setSchedNotes(e.target.value)}
                    placeholder="IG Reels + TikTok cross-post, pinned CTA..."
                    className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-xs"
                  />
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--ab-accent)' }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add to Studio Calendar
                  </button>
                </form>
              </div>
            </div>

            {/* Upcoming Synced Task Stream */}
            <section
              data-testid="calendar-drop-list"
              onDragOver={(e) => {
                e.preventDefault();
                setActiveDropZone('calendar-list');
              }}
              onDragLeave={() => setActiveDropZone((z) => (z === 'calendar-list' ? null : z))}
              onDrop={(e) => handleDropToTarget('calendar', e)}
              className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                activeDropZone === 'calendar-list'
                  ? 'border-[var(--ab-accent)] ring-1 ring-[var(--ab-accent)]'
                  : 'border-[var(--ab-border)]'
              }`}
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                <span>Upcoming Scheduled Posts &amp; Tasks ({calendarTasks.length})</span>
                <span className="text-[10px]">Drag to Strategy Board / Scripts / Carousels</span>
              </div>
              {calendarTasks.length === 0 ? (
                <p className="text-xs text-[var(--ab-muted)]">
                  No posts scheduled yet. Click any day on the calendar or schedule a ready post above.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto pr-1">
                  {[...calendarTasks]
                    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
                    .slice(0, 16)
                    .map((task) => (
                      <div
                        key={task.id}
                        draggable
                        data-testid={`draggable-calendar-${task.id}`}
                        onDragStart={(e) =>
                          serializeDragStart(e, {
                            sourceType: 'calendar',
                            id: task.id,
                            title: task.title,
                            content: `${task.title}\nScheduled Date: ${task.dateKey}\n${task.notes || ''}`.trim(),
                            dateKey: task.dateKey,
                          })
                        }
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--ab-border)] px-3 py-2 cursor-grab active:cursor-grabbing hover:border-[var(--ab-accent)]"
                        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          <GripVertical className="w-3.5 h-3.5 text-[var(--ab-muted)] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold flex items-center gap-1.5">
                              {task.completed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                              <span className={task.completed ? 'line-through text-[var(--ab-muted)] truncate' : 'truncate'}>
                                {task.title}
                              </span>
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-[var(--ab-muted)] shrink-0">
                          {task.dateKey}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* 4. PERFORMANCE DASHBOARD */}
        {subTab === 'performance' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ab-muted)]">
                <TrendingUp className="w-4 h-4 text-[var(--ab-accent)]" />
                <span>Cross-Channel Performance Analytics</span>
              </div>
              <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--ab-border)]" style={{ backgroundColor: 'var(--ab-surface)' }}>
                {(['7d', '30d', '90d'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPerfRange(r)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      perfRange === r ? 'text-white' : 'text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                    }`}
                    style={perfRange === r ? { backgroundColor: 'var(--ab-accent)' } : undefined}
                  >
                    Last {r}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Verified Views',
                  value: performanceStats.hasVerifiedMetrics
                    ? performanceStats.totalViews.toLocaleString()
                    : '—',
                },
                {
                  label: 'Likes & Comments',
                  value: performanceStats.hasVerifiedMetrics
                    ? performanceStats.totalLikesComments.toLocaleString()
                    : '—',
                },
                {
                  label: 'Saves & Shares',
                  value: performanceStats.hasVerifiedMetrics
                    ? performanceStats.totalSaves.toLocaleString()
                    : '—',
                },
                {
                  label: 'Logged Followers Gained',
                  value:
                    performanceStats.loggedScripts.length > 0
                      ? `+${performanceStats.totalFollowers.toLocaleString()}`
                      : '—',
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-[var(--ab-border)] p-4"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--ab-muted)]">
                    {stat.label}
                  </div>
                  <div className="text-2xl font-display font-bold tabular-nums mt-1">{stat.value}</div>
                </div>
              ))}
            </div>

            {!performanceStats.hasVerifiedMetrics && (
              <div
                className="rounded-xl border border-dashed border-[var(--ab-border)] px-4 py-3 text-xs text-[var(--ab-muted)] flex flex-wrap items-center justify-between gap-2"
                style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
              >
                <span>
                  Connect your Instagram handle in Today HQ or log verified post metrics below to track real views—we never display estimated or placeholder counts.
                </span>
              </div>
            )}

            <div
              className="rounded-2xl border border-[var(--ab-border)] p-5 space-y-3"
              style={{ backgroundColor: 'var(--ab-surface)' }}
            >
              <h2 className="text-sm font-semibold">Published Posts &amp; Verified Script Logs</h2>
              {performanceStats.publishedPosts.length === 0 && performanceStats.loggedScripts.length === 0 ? (
                <p className="text-xs text-[var(--ab-muted)] leading-relaxed">
                  Connect account or log post metrics to track real views. Mark a post as Published in Studio Composer or log real Insights numbers in Script Studio.
                </p>
              ) : (
                <div className="space-y-2">
                  {performanceStats.publishedPosts.map((p) => {
                    const isEditing = loggingMetricsPostId === p.id;
                    const hasPostStats =
                      (typeof p.views === 'number' && p.views > 0) ||
                      (typeof p.likes === 'number' && p.likes > 0) ||
                      (typeof p.saves === 'number' && p.saves > 0);
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl border border-[var(--ab-border)] px-3.5 py-2.5 text-xs space-y-2"
                        style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{p.title}</div>
                            <div className="text-[11px] text-[var(--ab-muted)] truncate">
                              Channels: {p.targetChannels.join(', ').toUpperCase()}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="font-mono text-[11px] tabular-nums text-[var(--ab-muted)]">
                              {hasPostStats ? (
                                <>
                                  {(p.views || 0).toLocaleString()} views · {(p.likes || 0).toLocaleString()} likes ·{' '}
                                  {(p.saves || 0).toLocaleString()} saves
                                </>
                              ) : (
                                <span>No verified metrics logged yet</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? setLoggingMetricsPostId(null) : startLoggingPostMetrics(p)
                              }
                              className="px-2.5 py-1 rounded-lg border border-[var(--ab-border)] text-[11px] font-semibold hover:border-[var(--ab-accent)] cursor-pointer"
                            >
                              {isEditing ? 'Cancel' : hasPostStats ? 'Edit Stats' : 'Log Real Stats'}
                            </button>
                          </div>
                        </div>

                        {isEditing && (
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-[var(--ab-border)]">
                            <input
                              type="number"
                              min={0}
                              placeholder="Views"
                              value={metricDraft.views}
                              onChange={(e) => setMetricDraft((d) => ({ ...d, views: e.target.value }))}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Likes"
                              value={metricDraft.likes}
                              onChange={(e) => setMetricDraft((d) => ({ ...d, likes: e.target.value }))}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Comments"
                              value={metricDraft.comments}
                              onChange={(e) => setMetricDraft((d) => ({ ...d, comments: e.target.value }))}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Saves"
                              value={metricDraft.saves}
                              onChange={(e) => setMetricDraft((d) => ({ ...d, saves: e.target.value }))}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--ab-border)] bg-[var(--ab-surface)] text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => saveLoggedPostMetrics(p)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                              style={{ backgroundColor: 'var(--ab-accent)' }}
                            >
                              Save Verified
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {performanceStats.loggedScripts.map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ab-border)] px-3.5 py-2.5 text-xs"
                      style={{ backgroundColor: 'var(--ab-surface-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{s.title}</div>
                        <div className="text-[11px] text-[var(--ab-muted)] truncate">
                          {s.performanceLog?.lesson || 'Logged script outcome'}
                        </div>
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-[var(--ab-muted)] shrink-0">
                        {(s.performanceLog?.views || 0).toLocaleString()} views ·{' '}
                        {(s.performanceLog?.saves || 0).toLocaleString()} saves · +
                        {(s.performanceLog?.followersGained || 0).toLocaleString()} followers
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
