import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  BellRing,
  CalendarDays,
  CalendarPlus,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ArrowRight,
  Image as ImageIcon,
  Maximize2,
  Pin,
  Plus,
  Search,
  Trash2,
  Pencil,
  Check,
  X,
  RotateCcw,
  Mic,
  Loader2,
  AlertCircle,
  Smartphone,
  Tablet,
  Laptop,
  Monitor,
  Layers,
  Flag,
  Hash,
  SlidersHorizontal,
  Sparkles,
  BookmarkPlus,
} from 'lucide-react';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ObsidianSelect } from './ObsidianSelect';
import { QuickNoteTemplatesBar } from './QuickNoteTemplatesBar';
import {
  applyNoteTemplateToDraft,
  BUILT_IN_NOTE_TEMPLATES,
  buildNoteProductionSprintTasks,
  createCustomNoteTemplateFromNote,
  loadCustomNoteTemplates,
  saveCustomNoteTemplates,
  type InstantiatedCalendarTaskPayload,
  type QuickNoteTemplate,
} from '../utils/notesCalendarTemplates';
import {
  stripMarkdownMultilineDisplay,
  stripMarkdownPlainText,
} from '../utils/markdownDisplay';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNoteImageAttachment,
  IdeaNotePriority,
  NoteCaptureDevice,
  ReminderPreset,
} from '../types/script';
import {
  canSaveQuickNote,
  collectNoteHashtagCounts,
  computeReminderPreset,
  deriveNoteTitle,
  formatIsoForDateTimeLocal,
  formatRelativeAge,
  formatReminderStatus,
  generateNoteHashtags,
  getDueReminderNotes,
  getNoteImages,
  getNotePriority,
  getResurfacedNote,
  IDEA_NOTE_CATEGORY_LABELS,
  IDEA_NOTE_PRIORITY_LABELS,
  isNoteReminderDue,
  MAX_NOTE_IMAGES,
  mergeNoteHashtags,
  normalizeHashtag,
  sanitizeNoteHashtags,
  sortNotesForDisplay,
} from '../utils/notesUtils';
import { uploadQuickNoteImage } from '../utils/noteImageUtils';
import { lockWorkspaceBackgroundScroll } from '../utils/videoDetailsSheetUtils';
import {
  addDaysToDateKey,
  CALENDAR_CATEGORY_META,
  CALENDAR_PLAN_CATEGORIES,
  formatRelativeDayBadge,
  getScheduledDatesForNote,
  inferCalendarCategoryFromNoteCategory,
  toLocalDateKey,
} from '../utils/plannerUtils';
import {
  DeviceOverrideOption,
  formatCaptureDeviceLabel,
  NOTE_CAPTURE_DEVICE_LABELS,
} from '../utils/deviceUtils';
import { DictationStatus, mergeTranscriptText } from '../utils/dictationUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

function DeviceIcon({ device, className = 'w-3 h-3' }: { device?: NoteCaptureDevice; className?: string }) {
  if (device === 'iphone' || device === 'phone') {
    return <Smartphone className={className} aria-hidden="true" />;
  }
  if (device === 'ipad' || device === 'tablet') {
    return <Tablet className={className} aria-hidden="true" />;
  }
  if (device === 'laptop') {
    return <Laptop className={className} aria-hidden="true" />;
  }
  return <Monitor className={className} aria-hidden="true" />;
}

interface IdeaNotesViewProps {
  notes: IdeaNote[];
  calendarTasks?: CalendarPlanItem[];
  nowMs: number;
  activeCaptureDevice: NoteCaptureDevice;
  deviceOverride: DeviceOverrideOption;
  onChangeDeviceOverride: (next: DeviceOverrideOption) => void;
  browserAlertsEnabled: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  onToggleBrowserAlerts: () => Promise<void>;
  autoTagEnabled?: boolean;
  onToggleAutoTag?: (nextEnabled: boolean) => void;
  untaggedNotesCount?: number;
  onBatchAutoTagNotes?: (mode?: 'untagged' | 'all') => number;
  creatorNiche?: string;
  onOpenStudioSettings?: () => void;
  onCreateNote: (payload: {
    title?: string;
    content: string;
    category: IdeaNoteCategory;
    priority?: IdeaNotePriority;
    remindAt: string | null;
    pinned?: boolean;
    hashtags?: string[];
    imageUrl?: string;
    images?: IdeaNoteImageAttachment[];
  }) => void;
  onUpdateNote: (noteId: string, patch: Partial<IdeaNote>) => void;
  onSnoozeNote: (noteId: string, preset: ReminderPreset, customIso?: string | null) => void;
  onDeleteNote: (noteId: string) => void;
  onSendToBrainstorm: (note: IdeaNote) => void;
  onSendToCarousel: (note: IdeaNote) => void;
  onBuildInStudio?: (note: IdeaNote) => void;
  onOpenQuickNoteModal?: () => void;
  onOpenPhotoCapture?: (files: File[]) => void;
  onAttachNoteToCalendar?: (
    note: IdeaNote,
    dateKey: string,
    category?: CalendarPlanCategory
  ) => void;
  onScheduleNoteSprint?: (tasks: InstantiatedCalendarTaskPayload[]) => void;
  onOpenCalendarDate?: (dateKey: string) => void;
  focusedNoteId?: string | null;
  onConsumeFocusedNoteId?: () => void;
}

type StatusFilter = 'active' | 'important' | 'low' | 'due' | 'pinned' | 'implemented' | 'all';

const CATEGORIES: IdeaNoteCategory[] = ['film-idea', 'hook', 'b-roll', 'gear-edit', 'spark'];
const PRIORITIES: IdeaNotePriority[] = ['important', 'normal', 'low'];

const QUICK_REMINDERS: Array<{ id: ReminderPreset | 'custom'; label: string }> = [
  { id: 'auto_24h', label: 'Auto (24h)' },
  { id: '1h', label: 'In 1h' },
  { id: '3h', label: 'In 3h' },
  { id: 'tomorrow_9am', label: 'Tomorrow 9 AM' },
  { id: '3d', label: 'In 3 days' },
  { id: 'custom', label: 'Pick time' },
  { id: 'none', label: 'No reminder' },
];

export const IdeaNotesView: React.FC<IdeaNotesViewProps> = ({
  notes,
  calendarTasks = [],
  nowMs,
  activeCaptureDevice,
  deviceOverride,
  onChangeDeviceOverride,
  browserAlertsEnabled,
  notificationPermission,
  onToggleBrowserAlerts,
  autoTagEnabled = true,
  onToggleAutoTag,
  untaggedNotesCount = 0,
  onBatchAutoTagNotes,
  creatorNiche = '',
  onOpenStudioSettings,
  onCreateNote,
  onUpdateNote,
  onSnoozeNote,
  onDeleteNote,
  onSendToBrainstorm,
  onSendToCarousel,
  onBuildInStudio,
  onOpenQuickNoteModal,
  onOpenPhotoCapture,
  onAttachNoteToCalendar,
  onScheduleNoteSprint,
  onOpenCalendarDate,
  focusedNoteId = null,
  onConsumeFocusedNoteId,
}) => {
  useRequireNamespace('explore');
  const { t, language } = useLanguage();
  const todayKey = useMemo(() => toLocalDateKey(nowMs), [nowMs]);

  // Reusable Quick Note templates (built-in + custom saved in localStorage)
  const [customTemplates, setCustomTemplates] = useState<QuickNoteTemplate[]>(() =>
    loadCustomNoteTemplates()
  );
  const [lastAppliedTemplateId, setLastAppliedTemplateId] = useState<string | null>(null);
  const [savedTemplateFeedbackNoteId, setSavedTemplateFeedbackNoteId] = useState<string | null>(
    null
  );

  // Idea Notes Settings panel state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [batchTagFeedback, setBatchTagFeedback] = useState<string | null>(null);

  // Quick-capture inline composer state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftCategory, setDraftCategory] = useState<IdeaNoteCategory>('film-idea');
  const [draftPriority, setDraftPriority] = useState<IdeaNotePriority>('normal');
  const [draftReminder, setDraftReminder] = useState<ReminderPreset | 'custom'>('auto_24h');
  const [draftCustomTime, setDraftCustomTime] = useState('');
  const [draftCustomTags, setDraftCustomTags] = useState<string[]>([]);
  const [draftTagInput, setDraftTagInput] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [dictationStatus, setDictationStatus] = useState<DictationStatus>('idle');
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [inlineDraftImages, setInlineDraftImages] = useState<
    Array<{
      id: string;
      file: File;
      previewUrl: string;
      status: 'uploading' | 'ready' | 'error';
      uploaded?: IdeaNoteImageAttachment;
      error?: string;
    }>
  >([]);

  // List filter & editing state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [categoryFilter, setCategoryFilter] = useState<IdeaNoteCategory | 'all'>('all');
  const [deviceFilter, setDeviceFilter] = useState<NoteCaptureDevice | 'all'>('all');
  const [activeTagFilter, setActiveTagFilter] = useState<string | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<IdeaNoteCategory>('film-idea');
  const [editPriority, setEditPriority] = useState<IdeaNotePriority>('normal');
  const [editHashtags, setEditHashtags] = useState<string[]>([]);
  const [editTagInput, setEditTagInput] = useState('');
  const [editRemindAt, setEditRemindAt] = useState<string | null>(null);
  const [editCustomReminderInput, setEditCustomReminderInput] = useState('');
  const [reminderMenuNoteId, setReminderMenuNoteId] = useState<string | null>(null);
  const [customEditReminder, setCustomEditReminder] = useState('');
  const [calendarMenuNoteId, setCalendarMenuNoteId] = useState<string | null>(null);
  const [calendarPickDate, setCalendarPickDate] = useState<string>(() => toLocalDateKey(nowMs));
  const [calendarPickCategory, setCalendarPickCategory] = useState<CalendarPlanCategory>('film');
  const [lastAttachedFeedback, setLastAttachedFeedback] = useState<{
    noteId: string;
    dateKey: string;
    isSprint?: boolean;
  } | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    note: IdeaNote;
    index: number;
  } | null>(null);

  const handleApplyNoteTemplate = (tpl: QuickNoteTemplate) => {
    const applied = applyNoteTemplateToDraft(tpl, {
      title: draftTitle,
      content: draftContent,
      customTags: draftCustomTags,
    });
    setDraftTitle(applied.title);
    setDraftContent(applied.content);
    setDraftCategory(applied.category);
    setDraftPriority(applied.priority);
    setDraftReminder(applied.reminder);
    setDraftCustomTags(applied.customTags);
    setDraftError(null);
    setLastAppliedTemplateId(tpl.id);
    requestAnimationFrame(() => {
      draftTextareaRef.current?.focus();
    });
  };

  const handleSaveNoteAsTemplate = (note: IdeaNote) => {
    const nextTpl = createCustomNoteTemplateFromNote(note, Date.now());
    setCustomTemplates((prev) => {
      const updated = [nextTpl, ...prev].slice(0, 20);
      saveCustomNoteTemplates(updated);
      return updated;
    });
    setSavedTemplateFeedbackNoteId(note.id);
    window.setTimeout(() => {
      setSavedTemplateFeedbackNoteId((curr) => (curr === note.id ? null : curr));
    }, 3000);
  };

  const handleDeleteCustomTemplate = (templateId: string) => {
    setCustomTemplates((prev) => {
      const updated = prev.filter((item) => item.id !== templateId);
      saveCustomNoteTemplates(updated);
      return updated;
    });
    if (lastAppliedTemplateId === templateId) {
      setLastAppliedTemplateId(null);
    }
  };

  const vaultCameraInputRef = useRef<HTMLInputElement | null>(null);
  const vaultLibraryInputRef = useRef<HTMLInputElement | null>(null);
  const inlinePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const inlineMountedRef = useRef(true);
  const inlineDraftImagesRef = useRef(inlineDraftImages);
  inlineDraftImagesRef.current = inlineDraftImages;

  useEffect(() => {
    inlineMountedRef.current = true;
    return () => {
      inlineMountedRef.current = false;
      for (const item of inlineDraftImagesRef.current) {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleGlobalNoteCreated = () => {
      setStatusFilter((prev) => (prev === 'all' ? 'all' : 'active'));
      setCategoryFilter('all');
      setDeviceFilter('all');
      setActiveTagFilter('all');
      setSearchQuery('');
    };
    window.addEventListener('youtumax:note-created', handleGlobalNoteCreated);
    return () => window.removeEventListener('youtumax:note-created', handleGlobalNoteCreated);
  }, []);

  useEffect(() => {
    if (!focusedNoteId) return;
    const targetNote = notes.find((n) => n.id === focusedNoteId);
    setStatusFilter(targetNote?.status === 'implemented' ? 'all' : 'active');
    setCategoryFilter('all');
    setDeviceFilter('all');
    setActiveTagFilter('all');
    setSearchQuery('');
    const timer = window.setTimeout(() => {
      const cardEl = document.querySelector(`[data-note-id="${focusedNoteId}"]`);
      if (cardEl && typeof (cardEl as HTMLElement).scrollIntoView === 'function') {
        (cardEl as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onConsumeFocusedNoteId?.();
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusedNoteId, notes, onConsumeFocusedNoteId]);

  const lightboxImages = useMemo(
    () => (lightboxState ? getNoteImages(lightboxState.note) : []),
    [lightboxState]
  );

  useEffect(() => {
    if (!lightboxState) return;
    const unlock = lockWorkspaceBackgroundScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxState(null);
      } else if (e.key === 'ArrowRight' && lightboxImages.length > 1) {
        setLightboxState((curr) =>
          curr ? { ...curr, index: (curr.index + 1) % lightboxImages.length } : null
        );
      } else if (e.key === 'ArrowLeft' && lightboxImages.length > 1) {
        setLightboxState((curr) =>
          curr
            ? { ...curr, index: (curr.index - 1 + lightboxImages.length) % lightboxImages.length }
            : null
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [lightboxState, lightboxImages.length]);

  const handleVaultPhotoPicked = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    if (onOpenPhotoCapture) {
      onOpenPhotoCapture(picked);
    } else if (onOpenQuickNoteModal) {
      onOpenQuickNoteModal();
    }
  };

  const uploadSingleInlineImage = async (id: string, file: File) => {
    setInlineDraftImages((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: 'uploading', error: undefined } : item
      )
    );
    try {
      const attachment = await uploadQuickNoteImage(file);
      if (!inlineMountedRef.current) return;
      setInlineDraftImages((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: 'ready', uploaded: attachment, error: undefined }
            : item
        )
      );
      setDraftError(null);
    } catch (err) {
      if (!inlineMountedRef.current) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Upload failed. Tap Retry to try again.';
      setInlineDraftImages((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'error', error: message } : item
        )
      );
    }
  };

  const handleInlinePhotoPicked = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files).filter(
      (f) =>
        f &&
        (f.type.startsWith('image/') ||
          /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name || ''))
    );
    if (incoming.length === 0) {
      setDraftError('Please pick an image or screenshot (JPG, PNG, WebP, HEIC).');
      return;
    }
    const remainingSlots = Math.max(0, MAX_NOTE_IMAGES - inlineDraftImagesRef.current.length);
    if (remainingSlots <= 0) {
      setDraftError(`You can attach up to ${MAX_NOTE_IMAGES} images per note.`);
      return;
    }
    const accepted = incoming.slice(0, remainingSlots);
    const newItems = accepted.map((file, idx) => ({
      id: `inline-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      status: 'uploading' as const,
    }));
    setDraftError(null);
    setInlineDraftImages((prev) => [...prev, ...newItems]);
    for (const item of newItems) {
      void uploadSingleInlineImage(item.id, item.file);
    }
  };

  const removeInlineDraftImage = (id: string) => {
    setInlineDraftImages((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const dueNotes = useMemo(() => getDueReminderNotes(notes, nowMs), [notes, nowMs]);
  const resurfacedNote = useMemo(() => getResurfacedNote(notes, nowMs), [notes, nowMs]);

  const counts = useMemo(() => {
    const active = notes.filter((n) => n.status !== 'implemented').length;
    const important = notes.filter(
      (n) => n.status !== 'implemented' && getNotePriority(n) === 'important'
    ).length;
    const low = notes.filter(
      (n) => n.status !== 'implemented' && getNotePriority(n) === 'low'
    ).length;
    const pinned = notes.filter((n) => n.pinned && n.status !== 'implemented').length;
    const implemented = notes.filter((n) => n.status === 'implemented').length;
    return { active, important, low, due: dueNotes.length, pinned, implemented, all: notes.length };
  }, [notes, dueNotes]);

  const previewAutoTags = useMemo(() => {
    const cleanCustom = sanitizeNoteHashtags(draftCustomTags);
    if (!autoTagEnabled) return cleanCustom;
    if (!draftTitle.trim() && !draftContent.trim() && cleanCustom.length === 0) return [];
    const generated = generateNoteHashtags({
      title: draftTitle,
      content: draftContent,
      category: draftCategory,
      niche: creatorNiche,
    });
    return mergeNoteHashtags(cleanCustom, generated);
  }, [autoTagEnabled, draftTitle, draftContent, draftCategory, creatorNiche, draftCustomTags]);

  const hashtagCounts = useMemo(() => {
    const scoped =
      statusFilter === 'implemented'
        ? notes.filter((n) => n.status === 'implemented')
        : statusFilter === 'all'
          ? notes
          : notes.filter((n) => n.status !== 'implemented');
    return collectNoteHashtagCounts(scoped);
  }, [notes, statusFilter]);

  const visibleNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = notes.filter((note) => {
      if (statusFilter === 'active' && note.status === 'implemented') return false;
      if (
        statusFilter === 'important' &&
        (note.status === 'implemented' || getNotePriority(note) !== 'important')
      ) {
        return false;
      }
      if (
        statusFilter === 'low' &&
        (note.status === 'implemented' || getNotePriority(note) !== 'low')
      ) {
        return false;
      }
      if (statusFilter === 'due' && !isNoteReminderDue(note, nowMs)) return false;
      if (statusFilter === 'pinned' && (!note.pinned || note.status === 'implemented')) return false;
      if (statusFilter === 'implemented' && note.status !== 'implemented') return false;
      if (categoryFilter !== 'all' && note.category !== categoryFilter) return false;
      if (deviceFilter !== 'all' && note.createdDevice !== deviceFilter) return false;
      if (activeTagFilter !== 'all') {
        const noteTags = sanitizeNoteHashtags(note.hashtags);
        if (!noteTags.includes(activeTagFilter)) return false;
      }
      if (q) {
        const deviceName = formatCaptureDeviceLabel(note.createdDevice);
        const priorityName = IDEA_NOTE_PRIORITY_LABELS[getNotePriority(note)];
        const tagList = sanitizeNoteHashtags(note.hashtags).join(' ');
        const hay = `${note.title} ${note.content} ${tagList} ${IDEA_NOTE_CATEGORY_LABELS[note.category]} ${priorityName} ${deviceName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return sortNotesForDisplay(filtered, nowMs);
  }, [notes, statusFilter, categoryFilter, deviceFilter, activeTagFilter, searchQuery, nowMs]);

  const addDraftCustomTag = () => {
    const normalized = normalizeHashtag(draftTagInput);
    if (!normalized) {
      setDraftTagInput('');
      return;
    }
    setDraftCustomTags((prev) => sanitizeNoteHashtags([...prev, normalized]));
    setDraftTagInput('');
  };

  const addEditTag = () => {
    const normalized = normalizeHashtag(editTagInput);
    if (!normalized) {
      setEditTagInput('');
      return;
    }
    setEditHashtags((prev) => sanitizeNoteHashtags([...prev, normalized]));
    setEditTagInput('');
  };

  const inlineUploadedImages = useMemo(
    () =>
      inlineDraftImages
        .filter((item) => item.status === 'ready' && item.uploaded)
        .map((item) => item.uploaded!),
    [inlineDraftImages]
  );
  const isInlineUploading = inlineDraftImages.some((item) => item.status === 'uploading');
  const hasInlineUploadError = inlineDraftImages.some((item) => item.status === 'error');
  const canSubmitInline = canSaveQuickNote({
    title: draftTitle,
    content: draftContent,
    uploadedImageCount: inlineUploadedImages.length,
    isUploading: isInlineUploading,
  });

  const handleQuickSave = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedTitle = draftTitle.trim();
    const trimmed = draftContent.trim();
    if (isInlineUploading) {
      setDraftError('Uploading your photo—wait a moment before saving.');
      return;
    }
    if (
      !canSaveQuickNote({
        title: trimmedTitle,
        content: trimmed,
        uploadedImageCount: inlineUploadedImages.length,
        isUploading: isInlineUploading,
      })
    ) {
      setDraftError(
        hasInlineUploadError
          ? 'Photo upload failed. Tap Retry on the photo or write an idea first.'
          : 'Type, dictate, or attach a photo first so we can lock it in.'
      );
      return;
    }

    let remindAt: string | null = null;
    if (draftReminder === 'custom') {
      if (!draftCustomTime) {
        setDraftError('Pick a reminder date and time, or choose a preset.');
        return;
      }
      const parsed = new Date(draftCustomTime);
      if (Number.isNaN(parsed.getTime())) {
        setDraftError('Enter a valid reminder date and time.');
        return;
      }
      remindAt = parsed.toISOString();
    } else {
      remindAt = computeReminderPreset(draftReminder, nowMs);
    }

    const pendingTag = normalizeHashtag(draftTagInput);
    const customTags = sanitizeNoteHashtags(
      pendingTag ? [...draftCustomTags, pendingTag] : draftCustomTags
    );

    onCreateNote({
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
      content: trimmed,
      category: draftCategory,
      priority: draftPriority,
      remindAt,
      ...(customTags.length > 0 ? { hashtags: customTags } : {}),
      ...(inlineUploadedImages.length > 0
        ? {
            imageUrl: inlineUploadedImages[0].url,
            images: inlineUploadedImages,
          }
        : {}),
    });
    for (const item of inlineDraftImages) {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // ignore
      }
    }
    setInlineDraftImages([]);
    setDraftTitle('');
    setDraftContent('');
    setDraftCustomTime('');
    setDraftCustomTags([]);
    setDraftTagInput('');
    setDraftError(null);
    if (statusFilter === 'implemented') {
      setStatusFilter('active');
    }
  };

  const draftTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = draftTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.max(92, Math.min(320, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > 320 ? 'auto' : 'hidden';
  }, [draftContent]);

  useLayoutEffect(() => {
    if (!editingNoteId) return;
    const el = editTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.max(104, Math.min(360, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > 360 ? 'auto' : 'hidden';
  }, [editContent, editingNoteId]);

  const startEditing = (note: IdeaNote) => {
    setEditingNoteId(note.id);
    setEditTitle(note.title);
    setEditContent(note.content);
    setEditCategory(note.category);
    setEditPriority(getNotePriority(note));
    setEditHashtags(sanitizeNoteHashtags(note.hashtags));
    setEditTagInput('');
    setEditRemindAt(note.remindAt || null);
    setEditCustomReminderInput(formatIsoForDateTimeLocal(note.remindAt));
    setReminderMenuNoteId(null);
  };

  const commitEdit = (noteId: string) => {
    const existing = notes.find((n) => n.id === noteId);
    const hasImages = existing ? getNoteImages(existing).length > 0 : false;
    const trimmedContent = editContent.trim();
    const cleanTitle = deriveNoteTitle(trimmedContent, editTitle, { hasImages });
    const pendingTag = normalizeHashtag(editTagInput);
    const cleanHashtags = sanitizeNoteHashtags(
      pendingTag ? [...editHashtags, pendingTag] : editHashtags
    );
    let resolvedRemindAt: string | null = editRemindAt;
    if (editCustomReminderInput.trim()) {
      const parsed = new Date(editCustomReminderInput);
      if (!Number.isNaN(parsed.getTime())) {
        resolvedRemindAt = parsed.toISOString();
      }
    }
    onUpdateNote(noteId, {
      title: cleanTitle,
      content: trimmedContent,
      category: editCategory,
      priority: editPriority,
      hashtags: cleanHashtags,
      remindAt: resolvedRemindAt,
    });
    setEditingNoteId(null);
    setEditTagInput('');
    setEditRemindAt(null);
    setEditCustomReminderInput('');
  };

  return (
    <main className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">
      {/* Header Row */}
      <header className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-white/[0.08] pb-6">
        <div className="space-y-1.5 max-w-2xl min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono text-[#38bdf8] tabular-nums">
            <span className="whitespace-nowrap">{t('explore:ideaNotes.quickNotesReusablePatterns')}</span>
            <span className="whitespace-nowrap text-[#8a8f98]">· {counts.active}{' '}{t('explore:ideaNotes.active')}</span>
            <span className="whitespace-nowrap text-[#8a8f98]">· {counts.due}{' '}{t('explore:ideaNotes.dueNow')}</span>
            <span className="whitespace-nowrap text-[#8a8f98]">· {counts.implemented}{' '}{t('explore:ideaNotes.built')}</span>
          </p>
          <h1 className="font-display text-3xl sm:text-4xl xl:text-5xl font-bold text-[#F8FAFC] leading-[1.06] [text-wrap:balance]">{t('explore:ideaNotes.captureSparksReuseWinningPatterns')}{' '}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Hidden native camera & library triggers for 1-tap photo notes */}
          <input
            ref={vaultCameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            data-testid="vault-notes-camera-input"
            className="hidden"
            onChange={(e) => {
              handleVaultPhotoPicked(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={vaultLibraryInputRef}
            type="file"
            accept="image/*"
            multiple
            data-testid="vault-notes-library-input"
            className="hidden"
            onChange={(e) => {
              handleVaultPhotoPicked(e.target.files);
              e.target.value = '';
            }}
          />

          {onOpenQuickNoteModal && (
            <button
              type="button"
              data-testid="vault-quick-note-open-btn"
              onClick={onOpenQuickNoteModal}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('explore:ideaNotes.quickNote')}</span>
            </button>
          )}

          {(onOpenPhotoCapture || onOpenQuickNoteModal) && (
            <>
              <button
                type="button"
                data-testid="vault-take-photo-btn"
                title={t('explore:ideaNotes.takePhotoNote')}
                onClick={() => vaultCameraInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#F1F5F6] bg-[#111419] border border-white/[0.12] hover:border-[#38bdf8]/60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>{t('explore:ideaNotes.photo')}</span>
              </button>
              <button
                type="button"
                data-testid="vault-pick-library-btn"
                title={t('explore:ideaNotes.addScreenshotOrPhotoFromLibrary')}
                onClick={() => vaultLibraryInputRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] hover:text-[#F1F5F6] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>{t('explore:ideaNotes.library')}</span>
              </button>
            </>
          )}

          {onToggleAutoTag && (
            <button
              type="button"
              data-testid="notes-settings-toggle-btn"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                settingsOpen
                  ? 'bg-[#12242B] border-[#2BB3C0] text-[#7DE3ED]'
                  : 'bg-[#0D1418] border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
              <span>{t('explore:ideaNotes.notesSettings')}</span>
              <span aria-hidden="true" className="font-mono text-[11px] text-[#8CA0AB]">·</span>
              <span className="font-mono text-[11px] text-[#8CA0AB]">
                {autoTagEnabled ? t('explore:auto.autoTagOn') : t('explore:auto.autoTagOff')}
              </span>
            </button>
          )}
          {notificationPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void onToggleBrowserAlerts()}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                browserAlertsEnabled && notificationPermission === 'granted'
                  ? 'bg-[#12242B] border-[#2BB3C0] text-[#7DE3ED]'
                  : 'bg-[#0D1418] border-[#24353F] text-[#A2B3BC] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
              }`}
            >
              {browserAlertsEnabled && notificationPermission === 'granted' ? (
                <>
                  <BellRing className="w-3.5 h-3.5 text-[#2BB3C0]" />
                  <span>{t('explore:ideaNotes.browserAlertsOn')}</span>
                </>
              ) : (
                <>
                  <BellOff className="w-3.5 h-3.5 text-[#7D939E]" />
                  <span>
                    {notificationPermission === 'denied'
                      ? t('explore:auto.browserAlertsOff')
                      : t('explore:auto.enableBrowserAlerts')}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Idea Notes Settings Panel */}
      {settingsOpen && onToggleAutoTag && (
        <section
          aria-label={t('explore:ideaNotes.ideaNotesSettings')}
          data-testid="notes-settings-panel"
          className="bg-[#0D1418] border border-[#24353F] rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#1A2830] pb-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#F1F5F6]">{t('explore:ideaNotes.ideaNotesSettings2')}</h2>
            </div>
            <button
              type="button"
              aria-label={t('explore:ideaNotes.closeIdeaNotesSettings')}
              onClick={() => setSettingsOpen(false)}
              className="p-1 text-[#8CA0AB] hover:text-[#F1F5F6] rounded cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Hash className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span className="text-sm font-medium text-[#F1F5F6]">{t('explore:ideaNotes.autoTaggingHashtags')}{' '}</span>
              </div>
              <p className="text-xs text-[#8CA0AB] leading-relaxed">
                {autoTagEnabled
                  ? t('explore:auto.onAutomaticallyAddsRelevantHashtags')
                  : t('explore:auto.offNewNotesSaveCleanly')}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoTagEnabled}
              data-testid="notes-auto-tag-toggle"
              onClick={() => onToggleAutoTag(!autoTagEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                autoTagEnabled
                  ? 'bg-[#2BB3C0] border-[#2BB3C0]'
                  : 'bg-[#111B21] border-[#2C404C]'
              }`}
            >
              <span className="sr-only">{t('explore:ideaNotes.toggleAutoTagging')}</span>
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                  autoTagEnabled ? 'translate-x-5.5 bg-[#070B0E]' : 'translate-x-1 bg-[#8CA0AB]'
                }`}
              />
            </button>
          </div>

          <div className="pt-3 border-t border-[#1A2830] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs text-[#A2B3BC]">
                {untaggedNotesCount > 0
                  ? t('explore:ideaNotes.untaggedNotesCount', { count: untaggedNotesCount })
                  : t('explore:ideaNotes.allNotesTagged')}
              </p>
              {batchTagFeedback && (
                <p data-testid="notes-autotag-feedback" className="text-xs text-[#6EE7B7]">
                  {batchTagFeedback}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onBatchAutoTagNotes && (
                <button
                  type="button"
                  data-testid="notes-autotag-existing-btn"
                  onClick={() => {
                    const updated = onBatchAutoTagNotes(
                      untaggedNotesCount > 0 ? 'untagged' : 'all'
                    );
                    setBatchTagFeedback(
                      updated > 0
                        ? t('explore:ideaNotes.addedHashtagsCount', { count: updated })
                        : t('explore:ideaNotes.allActiveNotesTagged')
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {untaggedNotesCount > 0
                      ? t('explore:ideaNotes.autoTagCount', { count: untaggedNotesCount })
                      : t('explore:ideaNotes.refreshAllActiveTags')}
                  </span>
                </button>
              )}

              {onOpenStudioSettings && (
                <button
                  type="button"
                  onClick={onOpenStudioSettings}
                  className="px-3 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#090F13] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >{t('explore:ideaNotes.openStudioSettings')}{' '}</button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Zero-Friction Inline Quick-Dump Composer + Reusable Templates */}
      <section
        aria-label={t('explore:ideaNotes.captureANewIdeaNote')}
        className="bg-[#111419] border border-white/[0.08] rounded-2xl p-4 sm:p-6 space-y-4"
      >
        <QuickNoteTemplatesBar
          builtInTemplates={BUILT_IN_NOTE_TEMPLATES}
          customTemplates={customTemplates}
          lastAppliedTemplateId={lastAppliedTemplateId}
          onApplyTemplate={handleApplyNoteTemplate}
          onDeleteCustomTemplate={handleDeleteCustomTemplate}
        />

        <form onSubmit={handleQuickSave} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <label
              htmlFor="notes-inline-input"
              className="text-sm font-semibold text-[#F8FAFC]"
            >{t('explore:ideaNotes.dropAnIdeaRightNow')}{' '}</label>
            <div className="flex items-center gap-2">
              <input
                ref={inlinePhotoInputRef}
                type="file"
                accept="image/*"
                multiple
                data-testid="notes-inline-photo-input"
                className="hidden"
                onChange={(e) => {
                  handleInlinePhotoPicked(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                data-testid="notes-inline-photo-shortcut"
                onClick={() => inlinePhotoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#111419] border border-white/[0.12] hover:border-[#38bdf8]/60 rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>{t('explore:ideaNotes.addPhoto')}</span>
              </button>
              <VoiceDictationButton
                label={t('explore:auto.dictateIdea')}
                compact
                hideInlineError
                onStatusChange={(nextStatus, detail) => {
                  setDictationStatus(nextStatus);
                  if (nextStatus === 'error') {
                    setDictationError(detail || 'Could not capture microphone audio.');
                  } else if (nextStatus !== 'idle') {
                    setDictationError(null);
                  }
                }}
                onTranscript={(text) => {
                  setDraftContent((prev) => mergeTranscriptText(prev, text));
                  setDraftError(null);
                }}
              />
            </div>
          </div>

          {dictationStatus === 'listening' && (
            <div
              role="status"
              className="flex items-center gap-2 px-3 py-2 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-md"
            >
              <Mic className="w-3.5 h-3.5 shrink-0 text-[#F87171]" />
              <span>{t('explore:ideaNotes.listeningSpeakNaturallyThenClickThe')}</span>
            </div>
          )}

          {dictationStatus === 'transcribing' && (
            <div
              role="status"
              className="flex items-center gap-2 px-3 py-2 text-xs text-[#7DE3ED] bg-[#2BB3C0]/10 border border-[#2BB3C0]/35 rounded-md"
            >
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#2BB3C0]" />
              <span>{t('explore:ideaNotes.transcribingYourVoiceNote')}</span>
            </div>
          )}

          {dictationError && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-md"
            >
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F87171]" />
              <span className="flex-1">{dictationError}</span>
              <button
                type="button"
                aria-label={t('explore:ideaNotes.dismissMicrophoneError')}
                onClick={() => setDictationError(null)}
                className="text-[#FCA5A5] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-2">
            <input
              id="notes-inline-title-input"
              type="text"
              data-testid="idea-note-title-input"
              aria-label={t('explore:ideaNotes.noteTitleOptional')}
              value={draftTitle}
              onChange={(e) => {
                setDraftTitle(e.target.value);
                if (draftError) setDraftError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleQuickSave();
                }
              }}
              placeholder={t('explore:ideaNotes.titleOptionalEGSpringBouquet')}
              className="w-full px-3.5 py-2.5 text-base sm:text-sm font-semibold text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded-md focus:outline-none transition-colors"
            />
            <AutoResizeTextarea
              ref={draftTextareaRef}
              id="notes-inline-input"
              rows={3}
              minHeight={88}
              maxHeight={420}
              value={draftContent}
              onChange={(e) => {
                setDraftContent(e.target.value);
                if (draftError) setDraftError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleQuickSave();
                }
              }}
              placeholder={t('explore:ideaNotes.writeARawHookContentAngle')}
              className={`w-full px-3.5 py-3 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border rounded-md leading-relaxed focus:outline-none transition-colors ${
                dictationStatus === 'listening'
                  ? 'border-[#EF4444]/60'
                  : dictationStatus === 'transcribing'
                    ? 'border-[#2BB3C0]/60'
                    : 'border-[#24353F] focus:border-[#2BB3C0]'
              }`}
            />
          </div>

          {inlineDraftImages.length > 0 && (
            <div
              data-testid="notes-inline-photo-strip"
              className="flex flex-wrap items-center gap-2.5 pt-1"
            >
              {inlineDraftImages.map((item) => (
                <div
                  key={item.id}
                  data-testid="notes-inline-photo-preview"
                  className="relative w-24 h-24 rounded-lg overflow-hidden border border-[#24353F] bg-[#07090C] shrink-0"
                >
                  <img
                    src={item.uploaded?.url || item.previewUrl}
                    alt={item.file.name || t('explore:auto.attachedPhoto')}
                    className="w-full h-full object-cover"
                  />
                  {item.status === 'uploading' && (
                    <div className="absolute inset-0 bg-black/65 flex flex-col items-center justify-center gap-1 text-[10px] font-mono text-[#7DE3ED]">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('explore:ideaNotes.uploading')}</span>
                    </div>
                  )}
                  {item.status === 'error' && (
                    <div className="absolute inset-0 bg-black/80 p-1.5 flex flex-col items-center justify-center gap-1 text-center">
                      <span className="text-[10px] text-[#FCA5A5] leading-tight line-clamp-2">
                        {item.error || t('explore:auto.uploadFailed')}
                      </span>
                      <button
                        type="button"
                        onClick={() => void uploadSingleInlineImage(item.id, item.file)}
                        className="px-2 py-0.5 text-[10px] font-semibold bg-[#38bdf8] text-[#070B0E] rounded cursor-pointer"
                      >{t('explore:ideaNotes.retry')}{' '}</button>
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={t('explore:ideaNotes.removeAttachedPhoto')}
                    onClick={() => removeInlineDraftImage(item.id)}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 hover:bg-black text-white inline-flex items-center justify-center border border-white/20 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-4 space-y-1.5">
              <span className="block text-xs text-[#8CA0AB]">{t('explore:ideaNotes.category')}</span>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setDraftCategory(cat)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      draftCategory === cat
                        ? 'bg-[#172832] border-[#2BB3C0] text-[#F1F5F6]'
                        : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {t(`explore:noteCategories.${cat}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-3 space-y-1.5">
              <span className="block text-xs text-[#8CA0AB]">{t('explore:ideaNotes.importance')}</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('explore:ideaNotes.noteImportance')}>
                {PRIORITIES.map((prio) => (
                  <button
                    key={prio}
                    type="button"
                    onClick={() => setDraftPriority(prio)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      draftPriority === prio
                        ? prio === 'important'
                          ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                          : prio === 'low'
                            ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                            : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                        : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {t(`explore:notePriorities.${prio}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-3 space-y-1.5">
              <span className="block text-xs text-[#8CA0AB]">{t('explore:ideaNotes.automaticReminder')}</span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REMINDERS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDraftReminder(opt.id);
                      setDraftError(null);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      draftReminder === opt.id
                        ? 'bg-[#38bdf8] border-[#38bdf8] text-[#070B0E] font-semibold'
                        : 'bg-[#090F13] border-[#1E2E37] text-[#A2B3BC] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {t(`explore:noteReminders.${opt.id}`)}
                  </button>
                ))}
              </div>
              {draftReminder === 'custom' && (
                <input
                  type="datetime-local"
                  aria-label={t('explore:ideaNotes.customReminderDateAndTime')}
                  value={draftCustomTime}
                  onChange={(e) => setDraftCustomTime(e.target.value)}
                  className="mt-2 w-full min-h-[40px] px-3 py-1.5 text-xs font-mono text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              )}
            </div>

            <div className="lg:col-span-2 flex justify-end">
              <button
                type="submit"
                data-testid="notes-inline-save-btn"
                disabled={isInlineUploading}
                className={`w-full lg:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                  isInlineUploading
                    ? 'bg-[#38bdf8]/60 text-[#070B0E] cursor-wait'
                    : canSubmitInline
                      ? 'bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#070B0E] cursor-pointer'
                      : 'bg-[#38bdf8]/85 hover:bg-[#7dd3fc] text-[#070B0E] cursor-pointer'
                }`}
              >
                {isInlineUploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('explore:ideaNotes.uploading2')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{t('explore:ideaNotes.saveIdea')}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Auto-Tagging & Manual #Hashtag Row */}
          {(previewAutoTags.length > 0 || draftCustomTags.length > 0 || draftContent.trim().length > 0) && (
            <div
              data-testid="notes-composer-tag-preview"
              className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#090F13] border border-[#1A2830] rounded-md"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2BB3C0]">
                <Hash className="w-3 h-3" aria-hidden="true" />
                <span>{autoTagEnabled ? t('explore:auto.autoTags') : t('explore:auto.manualTags')}</span>
              </span>

              {previewAutoTags.map((tag) => {
                const isCustom = draftCustomTags.includes(tag);
                return isCustom ? (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setDraftCustomTags((prev) => prev.filter((item) => item !== tag))
                    }
                    title={t('explore:ideaNotes.removeCustomTag')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono text-[#F1F5F6] bg-[#172832] border border-[#2BB3C0]/60 rounded-md cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-2.5 h-2.5 text-[#8CA0AB]" aria-hidden="true" />
                  </button>
                ) : (
                  <span
                    key={tag}
                    className="px-1.5 py-0.5 text-[11px] font-mono text-[#7DE3ED]"
                  >
                    {tag}
                  </span>
                );
              })}

              <div className="inline-flex items-center gap-1 ml-auto">
                <input
                  type="text"
                  aria-label={t('explore:ideaNotes.addCustomHashtagBeforeSaving')}
                  value={draftTagInput}
                  onChange={(e) => setDraftTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addDraftCustomTag();
                    }
                  }}
                  placeholder={t('explore:ideaNotes.tag')}
                  className="w-24 px-2 py-1 text-[11px] font-mono text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                />
                {draftTagInput.trim() && (
                  <button
                    type="button"
                    onClick={addDraftCustomTag}
                    className="px-2 py-1 text-[11px] font-medium text-[#070B0E] bg-[#2BB3C0] rounded cursor-pointer"
                  >{t('explore:ideaNotes.add')}{' '}</button>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1A2830]">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 text-xs text-[#8CA0AB]">
                <DeviceIcon device={activeCaptureDevice} className="w-3.5 h-3.5 text-[#2BB3C0]" />
                <span>{t('explore:ideaNotes.taggingNewNotesAs')}</span>
                <div className="w-40 min-w-0">
                  <ObsidianSelect
                    size="sm"
                    ariaLabel={t('explore:ideaNotes.thisDeviceLabel')}
                    data-testid="note-device-selector"
                    value={deviceOverride}
                    onChange={(val) => onChangeDeviceOverride(val as DeviceOverrideOption)}
                    options={[
                      {
                        value: 'auto',
                        label: t('explore:noteDevices.auto', {
                          device: t(`explore:noteDevices.${activeCaptureDevice}`),
                        }),
                      },
                      { value: 'iphone', label: 'iPhone' },
                      { value: 'phone', label: t('explore:noteDevices.phone') },
                      { value: 'ipad', label: 'iPad' },
                      { value: 'laptop', label: t('explore:noteDevices.laptop') },
                      { value: 'desktop', label: t('explore:noteDevices.desktop') },
                    ]}
                  />
                </div>
              </div>

              {onToggleAutoTag && (
                <button
                  type="button"
                  data-testid="notes-composer-autotag-toggle"
                  aria-pressed={autoTagEnabled}
                  onClick={() => onToggleAutoTag(!autoTagEnabled)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    autoTagEnabled
                      ? 'bg-[#10242A] border-[#2BB3C0]/60 text-[#7DE3ED]'
                      : 'bg-[#090F13] border-[#24353F] text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  <Hash className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                  <span>{autoTagEnabled ? t('explore:auto.autoTagOn2') : t('explore:auto.autoTagOff2')}</span>
                </button>
              )}
            </div>
            <span className="text-[11px] font-mono text-[#6D828D]">{t('explore:ideaNotes.savedAutomaticallyOnEveryNote')}{' '}</span>
          </div>

          {draftError && (
            <p role="alert" className="text-xs text-[#FCA5A5]">
              {draftError}
            </p>
          )}
        </form>
      </section>

      {/* Automatic Forgotten-Spark Resurfacer (for stale active notes >48h without a scheduled reminder) */}
      {resurfacedNote && (
        <section
          aria-label={t('explore:ideaNotes.resurfacedForgottenIdea')}
          className="bg-[#0F1A20] border border-[#2BB3C0]/40 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#2BB3C0]">
              <span className="font-semibold">{t('explore:ideaNotes.resurfacedIdea')}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#A2B3BC] font-mono tabular-nums">{t('explore:ideaNotes.saved')}{' '}{formatRelativeAge(resurfacedNote.createdAt, nowMs, { uiLanguage: language, t })}{' '}{t('explore:ideaNotes.withoutAReminder')}{' '}</span>
              {formatCaptureDeviceLabel(resurfacedNote.createdDevice) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#A2B3BC]">
                    <DeviceIcon device={resurfacedNote.createdDevice} className="w-3 h-3 text-[#2BB3C0]" />
                    <span>{formatCaptureDeviceLabel(resurfacedNote.createdDevice)}</span>
                  </span>
                </>
              )}
            </div>
            <h2 className="text-base font-semibold text-[#F1F5F6]">
              {stripMarkdownPlainText(resurfacedNote.title) || resurfacedNote.title}
            </h2>
            {resurfacedNote.content &&
              stripMarkdownPlainText(resurfacedNote.content) !==
                stripMarkdownPlainText(resurfacedNote.title) && (
                <p className="text-sm text-[#A2B3BC] line-clamp-2">
                  {stripMarkdownPlainText(resurfacedNote.content)}
                </p>
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSendToBrainstorm(resurfacedNote)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{t('explore:ideaNotes.buildInBrainstorm')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="resurfaced-send-carousel-btn"
              onClick={() => onSendToCarousel(resurfacedNote)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 text-[#2BB3C0]" />
              <span>{t('explore:ideaNotes.sendToCarouselIdeas')}</span>
            </button>
            <button
              type="button"
              onClick={() => onSnoozeNote(resurfacedNote.id, 'tomorrow_9am')}
              className="px-3 py-2 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer whitespace-nowrap"
            >{t('explore:ideaNotes.remindTomorrow')}{' '}</button>
          </div>
        </section>
      )}

      {/* Segmented Status Filter + Search Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('explore:ideaNotes.filterIdeaNotes')}
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0D1418] border border-[#1E2E37] rounded-lg"
        >
          {(
            [
              { id: 'active', label: t('explore:auto.statusActiveCount', { v1: counts.active }) },
              { id: 'important', label: t('explore:auto.statusImportantCount', { v1: counts.important }) },
              { id: 'low', label: t('explore:auto.statusLowCount', { v1: counts.low }) },
              { id: 'due', label: t('explore:auto.statusDueCount', { v1: counts.due }) },
              { id: 'pinned', label: t('explore:auto.statusPinnedCount', { v1: counts.pinned }) },
              { id: 'implemented', label: t('explore:auto.statusBuiltCount', { v1: counts.implemented }) },
              { id: 'all', label: t('explore:auto.allCount', { v1: counts.all }) },
            ] as Array<{ id: StatusFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                statusFilter === tab.id
                  ? 'bg-[#172832] text-[#F1F5F6]'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search
              className="w-4 h-4 text-[#6D828D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label={t('explore:ideaNotes.searchIdeaNotes')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('explore:ideaNotes.searchNotes')}
              className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-1.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#1E2E37] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>

          <div className="w-full sm:w-40 shrink-0">
            <ObsidianSelect
              ariaLabel={t('explore:auto.filterByCategory')}
              value={categoryFilter}
              onChange={(val) => setCategoryFilter(val as IdeaNoteCategory | 'all')}
              options={[
                { value: 'all', label: t('explore:auto.allCategoriesPlain') },
                ...CATEGORIES.map((cat) => ({
                  value: cat,
                  label: t(`explore:noteCategories.${cat}`),
                })),
              ]}
            />
          </div>

          <div className="w-full sm:w-36 shrink-0">
            <ObsidianSelect
              ariaLabel={t('explore:noteDevices.filterByDevice')}
              value={deviceFilter}
              onChange={(val) => setDeviceFilter(val as NoteCaptureDevice | 'all')}
              options={[
                { value: 'all', label: t('explore:noteDevices.all') },
                { value: 'iphone', label: 'iPhone' },
                { value: 'phone', label: t('explore:noteDevices.phone') },
                { value: 'ipad', label: 'iPad' },
                { value: 'laptop', label: t('explore:noteDevices.laptop') },
                { value: 'desktop', label: t('explore:noteDevices.desktop') },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Hashtag Filter Strip */}
      {(hashtagCounts.length > 0 || activeTagFilter !== 'all') && (
        <div
          data-testid="notes-hashtag-filter-bar"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8CA0AB] mr-1">
            <Hash className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{t('explore:ideaNotes.tags')}</span>
          </span>
          <button
            type="button"
            aria-pressed={activeTagFilter === 'all'}
            onClick={() => setActiveTagFilter('all')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              activeTagFilter === 'all'
                ? 'bg-[#172832] border-[#2BB3C0] text-[#F1F5F6]'
                : 'bg-[#0D1418] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
            }`}
          >{t('explore:ideaNotes.allTags')}{' '}</button>
          {hashtagCounts.slice(0, 14).map(({ tag, count }) => {
            const active = activeTagFilter === tag;
            return (
              <button
                key={tag}
                type="button"
                data-testid={`notes-filter-tag-${tag.slice(1)}`}
                aria-pressed={active}
                onClick={() => setActiveTagFilter((curr) => (curr === tag ? 'all' : tag))}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#12242B] border-[#2BB3C0] text-[#7DE3ED]'
                    : 'bg-[#0D1418] border-[#1E2E37] text-[#A2B3BC] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
                }`}
              >
                <span>{tag}</span>
                <span className="text-[10px] text-[#6D828D] tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Notes List */}
      {visibleNotes.length === 0 ? (
        <div className="bg-[#0D1418] border border-[#1E2E37] rounded-xl p-8 sm:p-12 text-center space-y-2">
          <p className="text-base font-semibold text-[#F1F5F6]">
            {notes.length === 0
              ? t('explore:auto.yourIdeaVaultIsReady')
              : t('explore:auto.noNotesMatchThisFilter')}
          </p>
          <p className="text-sm text-[#8CA0AB] max-w-md mx-auto">
            {notes.length === 0
              ? t('explore:auto.typeOrDictateAThought')
              : t('explore:auto.trySwitchingBackToActive')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleNotes.map((note) => {
            const isDue = isNoteReminderDue(note, nowMs);
            const isDone = note.status === 'implemented';
            const isEditing = editingNoteId === note.id;
            const reminderOpen = reminderMenuNoteId === note.id;
            const calendarOpen = calendarMenuNoteId === note.id;
            const reminderLabel = formatReminderStatus(note, nowMs, { uiLanguage: language, t });
            const scheduledDates = getScheduledDatesForNote(calendarTasks, note.id);
            const tomorrowKey = addDaysToDateKey(todayKey, 1);
            const in3DaysKey = addDaysToDateKey(todayKey, 3);

            return (
              <article
                key={note.id}
                data-note-id={note.id}
                className={`bg-[#0D1418] border rounded-xl p-4 sm:p-5 transition-colors space-y-3 ${
                  isDue
                    ? 'border-[#38bdf8]/60'
                    : note.pinned && !isDone
                      ? 'border-[#2BB3C0]/45'
                      : 'border-[#1E2E37]'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <AutoResizeTextarea
                      rows={1}
                      minHeight={38}
                      maxHeight={140}
                      data-testid="idea-note-edit-title-input"
                      aria-label={t('explore:ideaNotes.editNoteTitle')}
                      placeholder={t('explore:ideaNotes.noteTitle')}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-semibold text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                    />
                    <AutoResizeTextarea
                      ref={editTextareaRef}
                      rows={4}
                      minHeight={108}
                      maxHeight={480}
                      aria-label={t('explore:ideaNotes.editNoteDetails')}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full px-3 py-2 text-sm text-[#E2EBEE] bg-[#090F13] border border-[#24353F] rounded-md leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                    />
                    {/* Edit Hashtags Row */}
                    <div
                      data-testid="note-edit-hashtags"
                      className="space-y-2 p-2.5 bg-[#090F13] border border-[#1E2E37] rounded-md"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8CA0AB]">
                          <Hash className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                          <span>{t('explore:ideaNotes.hashtags')}</span>
                        </span>
                        <button
                          type="button"
                          data-testid={`note-edit-autotag-${note.id}`}
                          onClick={() => {
                            const suggested = generateNoteHashtags({
                              title: editTitle,
                              content: editContent,
                              category: editCategory,
                              niche: creatorNiche,
                            });
                            setEditHashtags((prev) => mergeNoteHashtags(prev, suggested));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:border-[#2BB3C0] rounded cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                          <span>{t('explore:ideaNotes.autoGenerateTags')}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {editHashtags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setEditHashtags((prev) => prev.filter((item) => item !== tag))
                            }
                            title={t('explore:auto.remove', { v1: tag })}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono text-[#7DE3ED] bg-[#12242B] border border-[#24353F] hover:border-[#38bdf8] rounded-md cursor-pointer"
                          >
                            <span>{tag}</span>
                            <X className="w-3 h-3 text-[#8CA0AB]" aria-hidden="true" />
                          </button>
                        ))}

                        <div className="inline-flex items-center gap-1">
                          <input
                            type="text"
                            aria-label={t('explore:ideaNotes.addHashtagToNote')}
                            value={editTagInput}
                            onChange={(e) => setEditTagInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ',') {
                                e.preventDefault();
                                addEditTag();
                              }
                            }}
                            placeholder={t('explore:ideaNotes.addTag')}
                            className="w-28 px-2 py-1 text-xs font-mono text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                          />
                          <button
                            type="button"
                            onClick={addEditTag}
                            className="px-2 py-1 text-xs font-medium text-[#D7E2E7] bg-[#0D1418] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                          >{t('explore:ideaNotes.add')}{' '}</button>
                        </div>
                      </div>
                    </div>

                    {/* Preserve / Edit Custom Reminder Inline */}
                    <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs text-[#A2B3BC]">
                        <Bell className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                        <span className="font-mono text-[11px] uppercase tracking-wider text-[#6D828D]">{t('explore:ideaNotes.reminder')}{' '}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="datetime-local"
                          aria-label={t('explore:ideaNotes.editNoteReminderTime')}
                          data-testid={`note-edit-reminder-${note.id}`}
                          value={editCustomReminderInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditCustomReminderInput(val);
                            if (!val) {
                              setEditRemindAt(null);
                            } else {
                              const parsed = new Date(val);
                              if (!Number.isNaN(parsed.getTime())) {
                                setEditRemindAt(parsed.toISOString());
                              }
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-mono text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                        />
                        {(editRemindAt || editCustomReminderInput) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditRemindAt(null);
                              setEditCustomReminderInput('');
                            }}
                            className="px-2 py-1 text-[11px] text-[#8CA0AB] hover:text-[#FCA5A5] bg-[#0D1418] border border-[#24353F] rounded cursor-pointer"
                          >{t('explore:ideaNotes.clear')}{' '}</button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex flex-wrap gap-1.5">
                          {CATEGORIES.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setEditCategory(cat)}
                              className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                                editCategory === cat
                                  ? 'bg-[#172832] border-[#2BB3C0] text-[#F1F5F6]'
                                  : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB]'
                              }`}
                            >
                              {t(`explore:noteCategories.${cat}`)}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {PRIORITIES.map((prio) => (
                            <button
                              key={prio}
                              type="button"
                              onClick={() => setEditPriority(prio)}
                              className={`px-2 py-1 text-xs rounded-md border cursor-pointer ${
                                editPriority === prio
                                  ? prio === 'important'
                                    ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                                    : prio === 'low'
                                      ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                                      : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                  : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB]'
                              }`}
                            >
                              {t(`explore:notePriorities.${prio}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-3 py-1.5 text-xs text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                        >{t('explore:ideaNotes.cancel')}{' '}</button>
                        <button
                          type="button"
                          onClick={() => commitEdit(note.id)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />{t('explore:ideaNotes.saveChanges')}{' '}</button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Top Metadata + Primary Text */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8CA0AB]">
                          <span
                            className={`inline-flex items-center gap-1 font-mono font-semibold ${
                              getNotePriority(note) === 'important'
                                ? 'text-[#38bdf8]'
                                : getNotePriority(note) === 'low'
                                  ? 'text-[#6D828D]'
                                  : 'text-[#2BB3C0]'
                            }`}
                          >
                            <Flag className="w-3 h-3" aria-hidden="true" />
                            <span>{t(`explore:notePriorities.${getNotePriority(note)}`)}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#A2B3BC]">
                            {t(`explore:noteCategories.${note.category}`)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatRelativeAge(note.createdAt, nowMs, { uiLanguage: language, t })}
                          </span>
                          {formatCaptureDeviceLabel(note.createdDevice) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                data-testid="note-device-badge"
                                className="inline-flex items-center gap-1 text-[#C6D4DB] font-medium"
                              >
                                <DeviceIcon device={note.createdDevice} className="w-3 h-3 text-[#2BB3C0]" />
                                <span>{formatCaptureDeviceLabel(note.createdDevice)}</span>
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                              isDue
                                ? 'text-[#38bdf8] font-medium'
                                : isDone
                                  ? 'text-[#6EE7B7]'
                                  : 'text-[#8CA0AB]'
                            }`}
                          >
                            {isDue ? (
                              <BellRing className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <Bell className="w-3 h-3" aria-hidden="true" />
                            )}
                            {reminderLabel}
                          </span>
                          {note.pinned && !isDone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#2BB3C0] font-medium">{t('explore:ideaNotes.pinned')}</span>
                            </>
                          )}
                          {scheduledDates.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                data-testid={`vault-note-scheduled-${note.id}`}
                                onClick={() => onOpenCalendarDate?.(scheduledDates[0])}
                                className="inline-flex items-center gap-1 font-mono text-[#34D399] hover:text-[#6EE7B7] cursor-pointer"
                              >
                                <CalendarDays className="w-3 h-3" aria-hidden="true" />
                                <span>{t('explore:ideaNotes.onCalendar')}{' '}{formatRelativeDayBadge(scheduledDates[0], todayKey)}
                                  {scheduledDates.length > 1
                                    ? ` (+${scheduledDates.length - 1})`
                                    : ''}
                                </span>
                              </button>
                            </>
                          )}
                        </div>

                        {(() => {
                          const noteImages = getNoteImages(note);
                          if (noteImages.length === 0) return null;
                          const primary = noteImages[0];
                          return (
                            <div className="pt-1">
                              <button
                                type="button"
                                data-testid={`vault-note-image-thumb-${note.id}`}
                                aria-label={t('explore:auto.inspectPhotoFor', { v1: stripMarkdownPlainText(note.title) || 'note' })}
                                onClick={() => setLightboxState({ note, index: 0 })}
                                className="group relative block w-full max-w-md overflow-hidden rounded-lg bg-[#07090C] border border-white/[0.08] hover:border-[#38bdf8]/60 transition-colors cursor-pointer text-left"
                              >
                                <img
                                  src={primary.url}
                                  alt={stripMarkdownPlainText(note.title) || t('explore:auto.quickNotePhoto')}
                                  loading="lazy"
                                  className="w-full aspect-[4/3] max-h-56 object-cover bg-[#07090C]"
                                />
                                <span className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/75 border border-white/15 text-[11px] font-medium text-[#F1F5F6] opacity-90 group-hover:opacity-100">
                                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                                  <span>{noteImages.length > 1 ? `${noteImages.length} photos` : t('explore:auto.expand')}</span>
                                </span>
                              </button>
                            </div>
                          );
                        })()}

                        <h3
                          className={`text-base font-semibold leading-snug ${
                            isDone ? 'line-through text-[#7D939E]' : 'text-[#F1F5F6]'
                          }`}
                        >
                          {stripMarkdownPlainText(note.title) || note.title}
                        </h3>

                        {note.content &&
                          stripMarkdownPlainText(note.content) !==
                            stripMarkdownPlainText(note.title) && (
                            <p
                              className={`text-sm whitespace-pre-wrap leading-relaxed ${
                                isDone ? 'text-[#6D828D]' : 'text-[#C6D4DB]'
                              }`}
                            >
                              {stripMarkdownMultilineDisplay(note.content)}
                            </p>
                          )}

                        {sanitizeNoteHashtags(note.hashtags).length > 0 && (
                          <div
                            data-testid="note-hashtags-list"
                            className="flex flex-wrap items-center gap-1.5 pt-1"
                          >
                            {sanitizeNoteHashtags(note.hashtags).map((tag) => {
                              const selected = activeTagFilter === tag;
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() =>
                                    setActiveTagFilter((curr) => (curr === tag ? 'all' : tag))
                                  }
                                  title={t('explore:auto.filterNotesBy', { v1: tag })}
                                  className={`px-2.5 py-0.5 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                    selected
                                      ? 'bg-[#12242B] border-[#2BB3C0] text-[#7DE3ED]'
                                      : 'bg-[#090F13] border-[#1E2E37] text-[#2BB3C0] hover:border-[#2BB3C0] hover:text-[#7DE3ED]'
                                  }`}
                                >
                                  {tag}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={
                            note.pinned
                              ? t('explore:auto.unpin', { v1: stripMarkdownPlainText(note.title) || 'note' })
                              : t('explore:auto.pin', { v1: stripMarkdownPlainText(note.title) || 'note' })
                          }
                          title={note.pinned ? t('explore:auto.unpinIdea') : t('explore:auto.pinIdea')}
                          onClick={() => onUpdateNote(note.id, { pinned: !note.pinned })}
                          className={`p-2 rounded-md transition-colors cursor-pointer ${
                            note.pinned
                              ? 'text-[#2BB3C0] bg-[#13252D]'
                              : 'text-[#6D828D] hover:text-[#F1F5F6] hover:bg-[#111B21]'
                          }`}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('explore:auto.edit', { v1: stripMarkdownPlainText(note.title) || 'note' })}
                          title={t('explore:ideaNotes.editNote')}
                          onClick={() => startEditing(note)}
                          className="p-2 text-[#6D828D] hover:text-[#F1F5F6] hover:bg-[#111B21] rounded-md transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={t('explore:auto.delete', { v1: stripMarkdownPlainText(note.title) || 'note' })}
                          title={t('explore:ideaNotes.deleteNote')}
                          onClick={() => onDeleteNote(note.id)}
                          className="p-2 text-[#6D828D] hover:text-[#FCA5A5] hover:bg-[#EF4444]/10 rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Action Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#1A2830]">
                      <div className="flex flex-wrap items-center gap-2">
                        {onBuildInStudio && (
                          <button
                            type="button"
                            data-testid={`note-build-studio-${note.id}`}
                            onClick={() => onBuildInStudio(note)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('explore:ideaNotes.buildInStudio')}</span>
                          </button>
                        )}
                        {!isDone && (
                          <button
                            type="button"
                            onClick={() => onSendToBrainstorm(note)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#F8FAFC] bg-[#111419] border border-white/[0.12] hover:border-sky-500/50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>{t('explore:ideaNotes.sendToBrainstorm')}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid={`note-send-carousel-${note.id}`}
                          onClick={() => onSendToCarousel(note)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#7DE3ED] bg-[#10242A] border border-[#2BB3C0]/55 hover:bg-[#153139] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5 text-[#2BB3C0]" />
                          <span>{t('explore:ideaNotes.sendToCarouselIdeas')}</span>
                        </button>

                        {!isDone && onAttachNoteToCalendar && (
                          <button
                            type="button"
                            data-testid={`note-add-to-calendar-${note.id}`}
                            aria-expanded={calendarOpen}
                            onClick={() => {
                              if (calendarOpen) {
                                setCalendarMenuNoteId(null);
                              } else {
                                setCalendarMenuNoteId(note.id);
                                setReminderMenuNoteId(null);
                                setCalendarPickDate(todayKey);
                                setCalendarPickCategory(
                                  inferCalendarCategoryFromNoteCategory(note.category)
                                );
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                              calendarOpen
                                ? 'text-[#7DE3ED] bg-[#13252D] border-[#2BB3C0]'
                                : 'text-[#D7E2E7] bg-[#090F13] border-[#24353F] hover:border-[#2BB3C0]'
                            }`}
                          >
                            <CalendarPlus className="w-3.5 h-3.5 text-[#2BB3C0]" />
                            <span>{t('explore:ideaNotes.addToCalendar')}</span>
                          </button>
                        )}

                        {!isDone && (
                          <button
                            type="button"
                            data-testid={`note-save-template-${note.id}`}
                            onClick={() => handleSaveNoteAsTemplate(note)}
                            className={`inline-flex items-center gap-1.5 min-h-[38px] md:min-h-[32px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                              savedTemplateFeedbackNoteId === note.id
                                ? 'bg-[#38bdf8]/18 border-[#38bdf8] text-[#7dd3fc] font-semibold'
                                : 'text-[#D7E2E7] bg-[#0A0D12] border-white/[0.1] hover:border-[#38bdf8]/55'
                            }`}
                          >
                            {savedTemplateFeedbackNoteId === note.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                                <span>{t('explore:ideaNotes.savedAsTemplate')}</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                                <span>{t('explore:ideaNotes.saveAsTemplate')}</span>
                              </>
                            )}
                          </button>
                        )}

                        {!isDone && (
                          <button
                            type="button"
                            aria-expanded={reminderOpen}
                            onClick={() => {
                              setCalendarMenuNoteId(null);
                              setReminderMenuNoteId((prev) => {
                                const opening = prev !== note.id;
                                if (opening) {
                                  setCustomEditReminder(formatIsoForDateTimeLocal(note.remindAt));
                                }
                                return opening ? note.id : null;
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#090F13] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Clock className="w-3.5 h-3.5 text-[#2BB3C0]" />
                            <span>{isDue ? t('explore:auto.snoozeReminder') : t('explore:auto.setReminder')}</span>
                          </button>
                        )}

                        {!isDone && (
                          <div
                            className="inline-flex items-center gap-1"
                            role="group"
                            aria-label={t('explore:auto.setImportanceFor', { v1: stripMarkdownPlainText(note.title) || 'note' })}
                          >
                            {PRIORITIES.map((prio) => (
                              <button
                                key={prio}
                                type="button"
                                onClick={() => onUpdateNote(note.id, { priority: prio })}
                                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                                  getNotePriority(note) === prio
                                    ? prio === 'important'
                                      ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                                      : prio === 'low'
                                        ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                                        : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                                    : 'bg-[#090F13] border-[#1E2E37] text-[#6D828D] hover:text-[#E2EBEE]'
                                }`}
                              >
                                {prio === 'low' ? t('explore:auto.less') : t(`explore:notePriorities.${prio}`)}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateNote(note.id, {
                            status: isDone ? 'inbox' : 'implemented',
                            remindAt: isDone ? computeReminderPreset('auto_24h', nowMs) : null,
                          })
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          isDone
                            ? 'text-[#D7E2E7] bg-[#090F13] border-[#24353F] hover:border-[#2BB3C0]'
                            : 'text-[#86EFAC] bg-[#090F13] border-[#1E3B2B] hover:border-[#34D399]'
                        }`}
                      >
                        {isDone ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t('explore:ideaNotes.reopenIdea')}</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{t('explore:ideaNotes.markImplemented')}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Inline Attach-to-Calendar Day Picker */}
                    {calendarOpen && !isDone && onAttachNoteToCalendar && (
                      <div
                        data-testid={`note-calendar-picker-${note.id}`}
                        className="pt-3 border-t border-[#1A2830] flex flex-wrap items-center gap-2"
                      >
                        <span className="text-xs text-[#8CA0AB]">{t('explore:ideaNotes.attachToDay')}</span>
                        <button
                          type="button"
                          onClick={() => setCalendarPickDate(todayKey)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                            calendarPickDate === todayKey
                              ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                              : 'bg-[#090F13] border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0]'
                          }`}
                        >{t('explore:ideaNotes.today')}{' '}</button>
                        <button
                          type="button"
                          onClick={() => setCalendarPickDate(tomorrowKey)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                            calendarPickDate === tomorrowKey
                              ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                              : 'bg-[#090F13] border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0]'
                          }`}
                        >{t('explore:ideaNotes.tomorrow')}{' '}</button>
                        <button
                          type="button"
                          onClick={() => setCalendarPickDate(in3DaysKey)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ${
                            calendarPickDate === in3DaysKey
                              ? 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                              : 'bg-[#090F13] border-[#24353F] text-[#D7E2E7] hover:border-[#2BB3C0]'
                          }`}
                        >{t('explore:ideaNotes.n3Days')}{' '}</button>

                        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                          <input
                            type="date"
                            aria-label={t('explore:ideaNotes.pickCalendarDateToAttachThis')}
                            data-testid={`note-calendar-date-${note.id}`}
                            value={calendarPickDate}
                            onChange={(e) => setCalendarPickDate(e.target.value)}
                            className="px-2.5 py-1 text-xs font-mono text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                          />
                          <div className="w-32 shrink-0">
                            <ObsidianSelect
                              size="sm"
                              ariaLabel={t('explore:ariaLabels.calendarCategory')}
                              value={calendarPickCategory}
                              onChange={(val) =>
                                setCalendarPickCategory(val as CalendarPlanCategory)
                              }
                              options={CALENDAR_PLAN_CATEGORIES.map((cat) => ({
                                value: cat,
                                label: CALENDAR_CATEGORY_META[cat].shortLabel,
                              }))}
                            />
                          </div>
                          <button
                            type="button"
                            data-testid={`note-calendar-confirm-${note.id}`}
                            disabled={!calendarPickDate}
                            onClick={() => {
                              if (!calendarPickDate) return;
                              onAttachNoteToCalendar(note, calendarPickDate, calendarPickCategory);
                              setLastAttachedFeedback({
                                noteId: note.id,
                                dateKey: calendarPickDate,
                                isSprint: false,
                              });
                              setCalendarMenuNoteId(null);
                            }}
                            className="min-h-[36px] md:min-h-0 px-3 py-1.5 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >{t('explore:ideaNotes.attachToDay2')}{' '}</button>
                          {onScheduleNoteSprint && (
                            <button
                              type="button"
                              data-testid={`note-calendar-sprint-${note.id}`}
                              disabled={!calendarPickDate}
                              onClick={() => {
                                if (!calendarPickDate) return;
                                const sprintTasks = buildNoteProductionSprintTasks(
                                  note,
                                  calendarPickDate
                                );
                                onScheduleNoteSprint(sprintTasks);
                                setLastAttachedFeedback({
                                  noteId: note.id,
                                  dateKey: calendarPickDate,
                                  isSprint: true,
                                });
                                setCalendarMenuNoteId(null);
                              }}
                              className="min-h-[36px] md:min-h-0 px-3 py-1.5 text-xs font-semibold text-[#7dd3fc] bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/45 rounded-md cursor-pointer disabled:opacity-40 whitespace-nowrap"
                            >{t('explore:ideaNotes.n3DaySprintScriptFilmPost')}{' '}</button>
                          )}
                        </div>
                      </div>
                    )}

                    {lastAttachedFeedback?.noteId === note.id && (
                      <div
                        data-testid={`note-calendar-attached-feedback-${note.id}`}
                        className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6EE7B7]"
                      >
                        <span>
                          {lastAttachedFeedback.isSprint
                            ? t('explore:auto.scheduled3DaySprintStarting')
                            : t('explore:auto.attachedToCalendarOn')}
                          <strong className="font-mono">{lastAttachedFeedback.dateKey}</strong>.
                        </span>
                        {onOpenCalendarDate && (
                          <button
                            type="button"
                            data-testid={`note-view-on-calendar-${note.id}`}
                            onClick={() => onOpenCalendarDate(lastAttachedFeedback.dateKey)}
                            className="inline-flex items-center gap-1 font-semibold text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer"
                          >
                            <span>{t('explore:ideaNotes.viewOnCalendar')}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Snooze / Reminder Picker */}
                    {reminderOpen && !isDone && (
                      <div className="pt-2 border-t border-[#1A2830] flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-[#8CA0AB] mr-1">{t('explore:ideaNotes.remind')}</span>
                        {(
                          [
                            { id: '1h', label: '+1 hour' },
                            { id: '3h', label: '+3 hours' },
                            { id: 'tomorrow_9am', label: 'Tomorrow 9 AM' },
                            { id: '3d', label: '+3 days' },
                            { id: 'none', label: 'Clear reminder' },
                          ] as Array<{ id: ReminderPreset; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onSnoozeNote(note.id, opt.id);
                              setReminderMenuNoteId(null);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-[#D7E2E7] bg-[#090F13] border border-[#24353F] hover:border-[#38bdf8] hover:text-[#38bdf8] rounded-md cursor-pointer whitespace-nowrap"
                          >
                            {t(`explore:noteSnooze.${opt.id}`)}
                          </button>
                        ))}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <input
                            type="datetime-local"
                            aria-label={t('explore:ideaNotes.pickCustomReminderTime')}
                            value={customEditReminder}
                            onChange={(e) => setCustomEditReminder(e.target.value)}
                            className="px-2 py-1 text-xs font-mono text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md"
                          />
                          <button
                            type="button"
                            disabled={!customEditReminder}
                            onClick={() => {
                              const parsed = new Date(customEditReminder);
                              if (!Number.isNaN(parsed.getTime())) {
                                onSnoozeNote(note.id, 'none', parsed.toISOString());
                                setCustomEditReminder('');
                                setReminderMenuNoteId(null);
                              }
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#4AD1DF] rounded-md cursor-pointer disabled:opacity-40"
                          >{t('explore:ideaNotes.set')}{' '}</button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Fullscreen Dark-Room Image Lightbox Portal */}
      {lightboxState &&
        lightboxImages.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-modal-portal="true"
            data-testid="vault-note-image-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxState.note.title || t('explore:auto.quickNotePhotoPreview')}
            className="fixed inset-0 z-50 flex flex-col bg-[#07090C]/95 backdrop-blur-md"
            onClick={() => setLightboxState(null)}
          >
            {/* Top Bar clearing iOS Dynamic Island & status bar */}
            <div
              className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 pt-[max(12px,env(safe-area-inset-top))] pb-3 border-b border-white/[0.08] bg-[#0B0D10]/90"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm sm:text-base font-semibold text-[#F1F5F6] truncate">
                  {lightboxState.note.title || t('explore:auto.photoNote')}
                </p>
                {lightboxImages.length > 1 && (
                  <p className="text-[11px] font-mono text-[#8CA0AB]">{t('explore:ideaNotes.image')}{' '}{lightboxState.index + 1}{' '}{t('explore:ideaNotes.of')}{' '}{lightboxImages.length}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onBuildInStudio && (
                  <button
                    type="button"
                    data-testid="lightbox-send-to-agent-btn"
                    onClick={() => {
                      const target = lightboxState.note;
                      setLightboxState(null);
                      onBuildInStudio(target);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('explore:ideaNotes.sendToAiAgent')}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="lightbox-close-btn"
                  aria-label={t('explore:ideaNotes.closeFullscreenImagePreview')}
                  onClick={() => setLightboxState(null)}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-[#F1F5F6] border border-white/[0.12] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Center Fullscreen Image Canvas */}
            <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8">
              <img
                src={lightboxImages[Math.min(lightboxState.index, lightboxImages.length - 1)].url}
                alt={lightboxState.note.title || t('explore:auto.quickNotePhoto')}
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              />

              {lightboxImages.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={t('explore:ideaNotes.previousImage')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxState((curr) =>
                        curr
                          ? {
                              ...curr,
                              index: (curr.index - 1 + lightboxImages.length) % lightboxImages.length,
                            }
                          : null
                      );
                    }}
                    className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-black/75 hover:bg-black text-white border border-white/20 cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('explore:ideaNotes.nextImage')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxState((curr) =>
                        curr
                          ? { ...curr, index: (curr.index + 1) % lightboxImages.length }
                          : null
                      );
                    }}
                    className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-black/75 hover:bg-black text-white border border-white/20 cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Bottom Caption / Multi-Image Strip clearing safe-area-inset-bottom */}
            {(lightboxState.note.content.trim() ||
              sanitizeNoteHashtags(lightboxState.note.hashtags).length > 0 ||
              lightboxImages.length > 1) && (
              <div
                className="shrink-0 px-4 sm:px-6 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] border-t border-white/[0.08] bg-[#0B0D10]/90 space-y-2"
                onClick={(e) => e.stopPropagation()}
              >
                {lightboxState.note.content.trim() && (
                  <p className="text-sm text-[#D7E2E7] max-w-3xl leading-relaxed line-clamp-4 whitespace-pre-wrap">
                    {lightboxState.note.content}
                  </p>
                )}
                {sanitizeNoteHashtags(lightboxState.note.hashtags).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {sanitizeNoteHashtags(lightboxState.note.hashtags).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 text-[11px] font-mono rounded bg-[#111B21] border border-[#24353F] text-[#7DE3ED]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
                {lightboxImages.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pt-1">
                    {lightboxImages.map((img, idx) => (
                      <button
                        key={img.url}
                        type="button"
                        onClick={() =>
                          setLightboxState((curr) => (curr ? { ...curr, index: idx } : null))
                        }
                        className={`shrink-0 w-14 h-14 rounded-md overflow-hidden border-2 transition-colors cursor-pointer ${
                          idx === lightboxState.index
                            ? 'border-[#38bdf8]'
                            : 'border-white/[0.12] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={img.url}
                          alt={t('explore:auto.thumbnail', { v1: idx + 1 })}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </main>
  );
};
