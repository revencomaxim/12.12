import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Hash,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  IdeaNoteCategory,
  IdeaNoteImageAttachment,
  IdeaNotePriority,
  NoteCaptureDevice,
  ReminderPreset,
} from '../types/script';
import type { AiBoard } from '../types/aiBoard';
import {
  canSaveQuickNote,
  computeReminderPreset,
  deriveNoteTitle,
  generateNoteHashtags,
  IDEA_NOTE_CATEGORY_LABELS,
  IDEA_NOTE_PRIORITY_LABELS,
  MAX_NOTE_IMAGES,
  normalizeHashtag,
  sanitizeNoteHashtags,
} from '../utils/notesUtils';
import { uploadQuickNoteImage } from '../utils/noteImageUtils';
import { formatCaptureDeviceLabel } from '../utils/deviceUtils';
import { DictationStatus, mergeTranscriptText } from '../utils/dictationUtils';
import { lockWorkspaceBackgroundScroll } from '../utils/videoDetailsSheetUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type QuickNoteDestination = 'vault' | 'board';

export interface QuickNoteBoardRouteOptions {
  boardId: string;
  groupId: string | null;
  wireToAgent: boolean;
}

export interface QuickNoteSavePayload {
  title?: string;
  content: string;
  category: IdeaNoteCategory;
  priority?: IdeaNotePriority;
  remindAt: string | null;
  pinned?: boolean;
  hashtags?: string[];
  imageUrl?: string;
  images?: IdeaNoteImageAttachment[];
  destination?: QuickNoteDestination;
  boardRoute?: QuickNoteBoardRouteOptions;
  sendToAiAgent?: boolean;
}

interface DraftImageItem {
  id: string;
  file: File;
  previewUrl: string;
  status: 'uploading' | 'ready' | 'error';
  uploaded?: IdeaNoteImageAttachment;
  error?: string;
}

interface QuickNoteCaptureModalProps {
  open: boolean;
  activeCaptureDevice?: NoteCaptureDevice;
  autoTagEnabled?: boolean;
  onToggleAutoTag?: (nextEnabled: boolean) => void;
  creatorNiche?: string;
  boards?: AiBoard[];
  activeBoardId?: string;
  initialFiles?: File[];
  onConsumeInitialFiles?: () => void;
  onClose: () => void;
  onSaveNote: (payload: QuickNoteSavePayload) => void;
}

const CATEGORIES: IdeaNoteCategory[] = ['film-idea', 'hook', 'b-roll', 'gear-edit', 'spark'];
const PRIORITIES: IdeaNotePriority[] = ['important', 'normal', 'low'];

const REMINDER_OPTIONS: Array<{ id: ReminderPreset | 'custom'; label: string }> = [
  { id: 'auto_24h', label: 'Auto (24h)' },
  { id: '1h', label: 'In 1 hour' },
  { id: '3h', label: 'In 3 hours' },
  { id: 'tomorrow_9am', label: 'Tomorrow 9 AM' },
  { id: '3d', label: 'In 3 days' },
  { id: 'custom', label: 'Pick time' },
  { id: 'none', label: 'No reminder' },
];

export const QuickNoteCaptureModal: React.FC<QuickNoteCaptureModalProps> = ({
  open,
  activeCaptureDevice,
  autoTagEnabled = true,
  onToggleAutoTag,
  creatorNiche = '',
  boards = [],
  activeBoardId = '',
  initialFiles,
  onConsumeInitialFiles,
  onClose,
  onSaveNote,
}) => {
  useRequireNamespace('explore');
  const { t: tUi } = useLanguage();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<IdeaNoteCategory>('film-idea');
  const [priority, setPriority] = useState<IdeaNotePriority>('normal');
  const [reminderChoice, setReminderChoice] = useState<ReminderPreset | 'custom'>('auto_24h');
  const [customDateTime, setCustomDateTime] = useState('');
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [dictationStatus, setDictationStatus] = useState<DictationStatus>('idle');
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Destination routing
  const [destination, setDestination] = useState<QuickNoteDestination>('vault');
  const [selectedBoardId, setSelectedBoardId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>(''); // '' means Ungrouped
  const [wireToAgent, setWireToAgent] = useState<boolean>(true);

  // Image attachments state (instant local preview + R2 upload lifecycle)
  const [draftImages, setDraftImages] = useState<DraftImageItem[]>([]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const draftImagesRef = useRef<DraftImageItem[]>(draftImages);
  draftImagesRef.current = draftImages;

  const sortedBoards = useMemo(() => {
    if (!boards || boards.length === 0) return [];
    return [...boards].sort((a, b) => {
      if (a.id === activeBoardId) return -1;
      if (b.id === activeBoardId) return 1;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
  }, [boards, activeBoardId]);

  const resolvedBoard = useMemo(
    () =>
      sortedBoards.find((b) => b.id === selectedBoardId) ||
      sortedBoards.find((b) => b.id === activeBoardId) ||
      sortedBoards[0] ||
      null,
    [sortedBoards, selectedBoardId, activeBoardId]
  );

  // Sync default board & first group when modal opens or board selection changes
  useEffect(() => {
    if (!open) return;
    if (sortedBoards.length === 0) {
      setSelectedBoardId('');
      setSelectedGroupId('');
      return;
    }
    const targetBoard =
      sortedBoards.find((b) => b.id === activeBoardId) || sortedBoards[0];
    setSelectedBoardId((curr) =>
      curr && sortedBoards.some((b) => b.id === curr) ? curr : targetBoard.id
    );
  }, [open, sortedBoards, activeBoardId]);

  useEffect(() => {
    if (!resolvedBoard) {
      setSelectedGroupId('');
      return;
    }
    const groups = resolvedBoard.groups || [];
    setSelectedGroupId((curr) => {
      if (curr === '') {
        return groups[0]?.id ?? '';
      }
      if (groups.some((g) => g.id === curr)) return curr;
      return groups[0]?.id ?? '';
    });
  }, [resolvedBoard?.id]);

  // Lock background workspace scroll on iOS Safari while open
  useEffect(() => {
    if (!open) return;
    return lockWorkspaceBackgroundScroll();
  }, [open]);

  // Track unmount & revoke any leftover blob preview URLs
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const item of draftImagesRef.current) {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const uploadSingleDraftImage = useCallback(async (id: string, file: File) => {
    setDraftImages((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: 'uploading', error: undefined } : item
      )
    );
    try {
      const attachment = await uploadQuickNoteImage(file);
      if (!mountedRef.current) return;
      setDraftImages((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status: 'ready', uploaded: attachment, error: undefined }
            : item
        )
      );
      setValidationError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Upload failed. Tap Retry to try again.';
      setDraftImages((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, status: 'error', error: message } : item
        )
      );
    }
  }, []);

  const enqueueImageFiles = useCallback(
    (fileList: FileList | File[] | null | undefined) => {
      if (!fileList) return;
      const incoming = Array.from(fileList).filter(
        (f) => f && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name || ''))
      );
      if (incoming.length === 0) {
        setValidationError('Please pick an image or screenshot (JPG, PNG, WebP, HEIC).');
        return;
      }

      const remainingSlots = Math.max(0, MAX_NOTE_IMAGES - draftImagesRef.current.length);
      if (remainingSlots <= 0) {
        setValidationError(`You can attach up to ${MAX_NOTE_IMAGES} images per Quick Note.`);
        return;
      }

      const accepted = incoming.slice(0, remainingSlots);
      const newItems: DraftImageItem[] = accepted.map((file, idx) => ({
        id: `draft-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'uploading',
      }));

      setValidationError(null);
      setDraftImages((prev) => [...prev, ...newItems]);

      for (const item of newItems) {
        void uploadSingleDraftImage(item.id, item.file);
      }
    },
    [uploadSingleDraftImage]
  );

  // Consume any pre-staged files (e.g., from Vault direct camera/photo shortcut)
  useEffect(() => {
    if (!open || !initialFiles || initialFiles.length === 0) return;
    enqueueImageFiles(initialFiles);
    onConsumeInitialFiles?.();
  }, [open, initialFiles, enqueueImageFiles, onConsumeInitialFiles]);

  const removeDraftImage = (id: string) => {
    setDraftImages((prev) => {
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

  const resetForm = useCallback(() => {
    for (const item of draftImagesRef.current) {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // ignore
      }
    }
    setDraftImages([]);
    setTitle('');
    setContent('');
    setCategory('film-idea');
    setPriority('normal');
    setReminderChoice('auto_24h');
    setCustomDateTime('');
    setCustomTags([]);
    setTagInput('');
    setDestination('vault');
    setWireToAgent(true);
    setValidationError(null);
    setDictationError(null);
    setDictationStatus('idle');
    setIsDragOver(false);
  }, []);

  const uploadedImages = useMemo(
    () =>
      draftImages
        .filter((item) => item.status === 'ready' && item.uploaded)
        .map((item) => item.uploaded!),
    [draftImages]
  );
  const isUploadingAny = draftImages.some((item) => item.status === 'uploading');
  const hasFailedUpload = draftImages.some((item) => item.status === 'error');
  const hasAnyImages = draftImages.length > 0;

  const fallbackPhotoLabel = useMemo(
    () => deriveNoteTitle('', '', { hasImages: true }),
    [open]
  );

  const previewTags = useMemo(() => {
    const autoGenerated =
      autoTagEnabled && (content.trim() || title.trim())
        ? generateNoteHashtags({
            title,
            content,
            category,
            niche: creatorNiche,
          })
        : [];
    return sanitizeNoteHashtags([...customTags, ...autoGenerated]);
  }, [autoTagEnabled, title, content, category, creatorNiche, customTags]);

  const addManualTag = () => {
    const normalized = normalizeHashtag(tagInput);
    if (!normalized) {
      setTagInput('');
      return;
    }
    setCustomTags((prev) => sanitizeNoteHashtags([...prev, normalized]));
    setTagInput('');
  };

  useEffect(() => {
    if (!open) {
      setDestination('vault');
      return;
    }
    if (open) {
      setValidationError(null);
      setDictationError(null);
      setDictationStatus('idle');
      if (!initialFiles || initialFiles.length === 0) {
        window.setTimeout(() => {
          textareaRef.current?.focus();
        }, 60);
      }
    }
  }, [open, initialFiles]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.max(88, Math.min(220, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden';
  }, [content, open]);

  if (!open) return null;

  const canSave = canSaveQuickNote({
    title,
    content,
    uploadedImageCount: uploadedImages.length,
    isUploading: isUploadingAny,
  });

  const handleSave = (sendToAiAgent = false) => {
    if (isUploadingAny) {
      setValidationError('Waiting for image upload to finish—just a second.');
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if (
      !canSaveQuickNote({
        title: trimmedTitle,
        content: trimmedContent,
        uploadedImageCount: uploadedImages.length,
        isUploading: false,
      })
    ) {
      setValidationError(
        hasFailedUpload
          ? 'Retry the failed image upload or add a quick text note before saving.'
          : 'Snap a photo, pick a screenshot, or jot down a few words to save.'
      );
      return;
    }

    let remindAt: string | null = null;
    if (destination === 'vault') {
      if (reminderChoice === 'custom') {
        if (!customDateTime) {
          setValidationError('Pick a reminder date and time, or choose a quick preset.');
          return;
        }
        const parsed = new Date(customDateTime);
        if (Number.isNaN(parsed.getTime())) {
          setValidationError('Enter a valid reminder date and time.');
          return;
        }
        remindAt = parsed.toISOString();
      } else {
        remindAt = computeReminderPreset(reminderChoice);
      }
    }

    const finalTags = previewTags;
    const finalTitle = trimmedTitle || undefined;
    const targetBoard = destination === 'board' ? resolvedBoard : null;

    onSaveNote({
      title: finalTitle,
      content: trimmedContent,
      category,
      priority,
      remindAt,
      ...(finalTags.length > 0 ? { hashtags: finalTags } : {}),
      ...(uploadedImages.length > 0
        ? {
            imageUrl: uploadedImages[0].url,
            images: uploadedImages,
          }
        : {}),
      destination: targetBoard ? 'board' : 'vault',
      ...(targetBoard
        ? {
            boardRoute: {
              boardId: targetBoard.id,
              groupId: selectedGroupId || null,
              wireToAgent,
            },
          }
        : {}),
      sendToAiAgent,
    });

    resetForm();
    onClose();
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedImages.push(file);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      enqueueImageFiles(pastedImages);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      enqueueImageFiles(e.dataTransfer.files);
    }
  };

  const modalContent = (
    <div
      data-modal-portal="true"
      data-testid="quick-note-capture-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs pt-[max(8px,env(safe-area-inset-top))] sm:p-4"
      onClick={onClose}
      onPaste={handlePaste}
    >
      {/* Hidden native inputs: Take Photo (rear camera) & Library / Screenshot (no capture attr) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        data-testid="quick-note-camera-input"
        className="hidden"
        onChange={(e) => {
          enqueueImageFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*"
        multiple
        data-testid="quick-note-library-input"
        className="hidden"
        onChange={(e) => {
          enqueueImageFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-note-modal-title"
        className="w-full sm:max-w-lg max-h-[calc(100dvh-max(12px,env(safe-area-inset-top)))] sm:max-h-[90dvh] flex flex-col bg-[#111419] border border-white/[0.08] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragOver(false);
        }}
        onDrop={handleDrop}
      >
        {/* Pinned Header */}
        <div className="shrink-0 px-5 sm:px-6 pt-3.5 sm:pt-5 pb-3 border-b border-white/[0.08]">
          <div
            className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-2.5 sm:hidden"
            aria-hidden="true"
          />
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="quick-note-modal-title"
                className="font-display text-xl sm:text-2xl font-bold text-[#F1F5F6] leading-tight"
              >{tUi('explore:quickNoteCapture.quickNote')}{' '}</h2>
              <p className="text-xs text-[#8CA0AB] mt-0.5">{tUi('explore:quickNoteCapture.snapAPhotoDropAScreenshot')}{' '}{formatCaptureDeviceLabel(activeCaptureDevice)
                  ? ` · ${formatCaptureDeviceLabel(activeCaptureDevice)}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              aria-label={tUi('explore:quickNoteCapture.closeQuickNoteCapture')}
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#8CA0AB] hover:text-[#F1F5F6] hover:bg-white/[0.06] rounded-lg cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-4 space-y-4">
          {/* Image-First Capture Zone (Dual Mobile Triggers + Desktop Paste/Drop) */}
          <div
            data-testid="quick-note-image-zone"
            className={`rounded-xl border transition-colors p-3 space-y-3 ${
              isDragOver
                ? 'border-[#38bdf8] bg-[#38bdf8]/10'
                : 'border-white/[0.08] bg-[#0B0D10]'
            }`}
          >
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="quick-note-take-photo-btn"
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-white/[0.1] bg-[#161B22] hover:border-[#38bdf8]/60 hover:bg-[#1C222B] text-xs sm:text-sm font-semibold text-[#F1F5F6] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4 text-[#38bdf8] shrink-0" />
                <span>{tUi('explore:quickNoteCapture.takePhoto')}</span>
              </button>
              <button
                type="button"
                data-testid="quick-note-library-btn"
                onClick={() => libraryInputRef.current?.click()}
                className="min-h-[44px] px-3 py-2 rounded-lg border border-white/[0.1] bg-[#161B22] hover:border-[#2BB3C0]/60 hover:bg-[#1C222B] text-xs sm:text-sm font-semibold text-[#F1F5F6] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                <span className="truncate">{tUi('explore:quickNoteCapture.libraryScreenshot')}</span>
              </button>
            </div>

            {!hasAnyImages && (
              <p className="text-[11px] text-[#7D939E] text-center flex items-center justify-center gap-1.5">
                <Upload className="w-3 h-3 shrink-0" />
                <span>{tUi('explore:quickNoteCapture.noTextRequiredSavePhotoOnly')}</span>
              </p>
            )}

            {/* Instant Preview Grid with Progress, Remove, and 1-Tap Retry */}
            {hasAnyImages && (
              <div
                data-testid="quick-note-image-previews"
                className={
                  draftImages.length === 1
                    ? 'space-y-2'
                    : 'grid grid-cols-2 gap-2.5'
                }
              >
                {draftImages.map((img) => (
                  <div
                    key={img.id}
                    data-testid={`quick-note-image-item-${img.status}`}
                    className="relative rounded-lg overflow-hidden border border-white/[0.1] bg-[#07090C]"
                  >
                    <img
                      src={img.previewUrl}
                      alt={tUi('explore:quickNoteCapture.quickNotePreview')}
                      className={
                        draftImages.length === 1
                          ? 'w-full max-h-56 object-contain bg-[#07090C]'
                          : 'w-full aspect-[4/3] object-cover bg-[#07090C]'
                      }
                    />

                    {/* Single-tap Remove */}
                    <button
                      type="button"
                      aria-label={tUi('explore:quickNoteCapture.removeImage')}
                      onClick={() => removeDraftImage(img.id)}
                      className="absolute top-2 right-2 min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-full bg-black/75 hover:bg-black text-white border border-white/20 cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>

                    {/* Status Pill Overlay */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
                      {img.status === 'uploading' && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-black/80 border border-white/15 text-[11px] font-medium text-[#F1F5F6]">
                          <Loader2 className="w-3 h-3 animate-spin text-[#38bdf8]" />
                          <span>{tUi('explore:quickNoteCapture.uploadingImage')}</span>
                        </span>
                      )}
                      {img.status === 'ready' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/75 border border-emerald-500/40 text-[11px] font-medium text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{tUi('explore:quickNoteCapture.ready')}</span>
                        </span>
                      )}
                    </div>

                    {/* Inline Error + 1-Tap Retry (keeps draft & preview intact) */}
                    {img.status === 'error' && (
                      <div className="p-2.5 bg-[#1C1113] border-t border-red-500/35 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#FCA5A5] leading-snug line-clamp-2">
                          {img.error || tUi('explore:auto.uploadFailed2')}
                        </span>
                        <button
                          type="button"
                          data-testid="quick-note-retry-upload-btn"
                          onClick={() => void uploadSingleDraftImage(img.id, img.file)}
                          className="shrink-0 min-h-[34px] px-2.5 py-1 rounded-md bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{tUi('explore:quickNoteCapture.retryUpload')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional Title */}
          <div className="space-y-1">
            <label
              htmlFor="quick-note-title-input"
              className="text-xs font-medium text-[#8CA0AB]"
            >{tUi('explore:quickNoteCapture.title')}{' '}<span className="text-[#5B707B]">{tUi('explore:quickNoteCapture.optional')}</span>
            </label>
            <input
              id="quick-note-title-input"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={
                hasAnyImages
                  ? tUi('explore:auto.leaveBlankFor', { v1: fallbackPhotoLabel })
                  : tUi('explore:auto.optionalShortHeadline')
              }
              className="w-full min-h-[42px] px-3 py-2 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0B0D10] border border-white/[0.1] focus:border-[#38bdf8]/70 rounded-lg focus:outline-none transition-colors"
            />
          </div>

          {/* Optional Note / Caption + Voice Dictation */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="quick-note-textarea" className="text-xs font-medium text-[#A2B3BC]">
                {hasAnyImages ? tUi('explore:auto.captionOrNoteOptional') : tUi('explore:auto.whatSTheIdea')}
              </label>
              <VoiceDictationButton
                label={tUi('explore:auto.dictate')}
                compact
                hideInlineError
                onStatusChange={(nextStatus, detail) => {
                  setDictationStatus(nextStatus);
                  if (nextStatus === 'error') {
                    setDictationError(detail || 'Microphone error.');
                  } else if (nextStatus !== 'idle') {
                    setDictationError(null);
                  }
                }}
                onTranscript={(text) => {
                  setContent((prev) => mergeTranscriptText(prev, text));
                  setValidationError(null);
                }}
              />
            </div>

            {dictationStatus === 'listening' && (
              <div
                role="status"
                className="flex items-center gap-2 px-3 py-2 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-md"
              >
                <Mic className="w-3.5 h-3.5 shrink-0 text-[#F87171]" />
                <span>{tUi('explore:quickNoteCapture.listeningSpeakYourIdeaThenTap')}</span>
              </div>
            )}

            {dictationStatus === 'transcribing' && (
              <div
                role="status"
                className="flex items-center gap-2 px-3 py-2 text-xs text-[#7DE3ED] bg-[#2BB3C0]/10 border border-[#2BB3C0]/35 rounded-md"
              >
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#2BB3C0]" />
                <span>{tUi('explore:quickNoteCapture.transcribingYourVoiceNote')}</span>
              </div>
            )}

            {dictationError && (
              <div
                role="alert"
                className="flex items-start gap-2 px-3 py-2 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-md"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F87171]" />
                <span className="flex-1">{dictationError}</span>
              </div>
            )}

            <AutoResizeTextarea
              ref={textareaRef}
              id="quick-note-textarea"
              rows={3}
              minHeight={88}
              maxHeight={220}
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSave(false);
                }
              }}
              placeholder={
                hasAnyImages
                  ? tUi('explore:auto.addContextLightingNotesOr')
                  : tUi('explore:auto.exampleFilmA30sContrarian')
              }
              className={`w-full px-3.5 py-2.5 text-base sm:text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0B0D10] border rounded-lg leading-relaxed focus:outline-none transition-colors ${
                dictationStatus === 'listening'
                  ? 'border-[#EF4444]/60'
                  : dictationStatus === 'transcribing'
                    ? 'border-[#2BB3C0]/60'
                    : 'border-white/[0.1] focus:border-[#38bdf8]/70'
              }`}
            />
          </div>

          {/* Destination Chooser (Notes vs AI Agent Board) */}
          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#A2B3BC]">{tUi('explore:quickNoteCapture.saveTo')}</span>
              <span className="text-[11px] font-mono text-[#6D828D]">{tUi('explore:quickNoteCapture.chooseDestination')}</span>
            </div>

            <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={tUi('explore:quickNoteCapture.noteDestination')}>
              <button
                type="button"
                role="tab"
                aria-selected={destination === 'vault'}
                data-testid="quick-note-dest-vault"
                onClick={() => setDestination('vault')}
                className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  destination === 'vault'
                    ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#38bdf8]'
                    : 'bg-[#111419] border-white/[0.08] text-[#94A3B8] hover:text-[#F1F5F6]'
                }`}
              >{tUi('explore:quickNoteCapture.notes')}{' '}</button>
              <button
                type="button"
                role="tab"
                aria-selected={destination === 'board'}
                disabled={sortedBoards.length === 0}
                data-testid="quick-note-dest-board"
                onClick={() => setDestination('board')}
                className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  destination === 'board'
                    ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#38bdf8]'
                    : 'bg-[#111419] border-white/[0.08] text-[#94A3B8] hover:text-[#F1F5F6]'
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>{tUi('explore:quickNoteCapture.aiAgentBoard')}</span>
              </button>
            </div>

            {destination === 'board' && resolvedBoard && (
              <div
                data-testid="quick-note-board-routing-panel"
                className="pt-2 border-t border-white/[0.06] space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="block text-[11px] text-[#8CA0AB]">{tUi('explore:quickNoteCapture.board')}</span>
                    <ObsidianSelect
                      ariaLabel={tUi('explore:ariaLabels.targetAiAgentBoard')}
                      data-testid="quick-note-board-select"
                      value={resolvedBoard.id}
                      onChange={setSelectedBoardId}
                      options={sortedBoards.map((b) => ({
                        value: b.id,
                        label: b.title || 'Untitled Board',
                      }))}
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-[11px] text-[#8CA0AB]">{tUi('explore:quickNoteCapture.group')}</span>
                    <ObsidianSelect
                      ariaLabel={tUi('explore:ariaLabels.targetBoardGroup')}
                      data-testid="quick-note-group-select"
                      value={selectedGroupId}
                      onChange={setSelectedGroupId}
                      placeholder={tUi('explore:quickNoteCapture.ungrouped')}
                      options={[
                        ...(resolvedBoard.groups || []).map((g) => ({
                          value: g.id,
                          label: g.title || 'Group',
                        })),
                        { value: '', label: 'Ungrouped' },
                      ]}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  data-testid="quick-note-wire-agent-toggle"
                  aria-pressed={wireToAgent}
                  onClick={() => setWireToAgent((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    wireToAgent
                      ? 'bg-[#10242A] border-[#2BB3C0]/70 text-[#7DE3ED]'
                      : 'bg-[#111419] border-white/[0.1] text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{wireToAgent ? tUi('explore:auto.wiredToAiAgent') : tUi('explore:auto.notWiredToAiAgent')}</span>
                </button>
              </div>
            )}
          </div>

          {/* Optional Tags */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#8CA0AB]">{tUi('explore:quickNoteCapture.tagsOptional')}</span>
              {onToggleAutoTag && (
                <button
                  type="button"
                  data-testid="quick-note-autotag-toggle"
                  aria-pressed={autoTagEnabled}
                  onClick={() => onToggleAutoTag(!autoTagEnabled)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                    autoTagEnabled
                      ? 'bg-[#10242A] border-[#2BB3C0]/60 text-[#7DE3ED]'
                      : 'bg-[#0B0D10] border-white/[0.1] text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  <Hash className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                  <span>{autoTagEnabled ? tUi('explore:auto.autoTagOn2') : tUi('explore:auto.autoTagOff2')}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg bg-[#0B0D10] border border-white/[0.08]">
              {previewTags.map((tag) => {
                const isManual = customTags.includes(tag);
                return isManual ? (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setCustomTags((prev) => prev.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono text-[#F1F5F6] bg-[#172832] border border-[#2BB3C0]/60 rounded cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-2.5 h-2.5 text-[#8CA0AB]" />
                  </button>
                ) : (
                  <span key={tag} className="px-1.5 py-0.5 text-[11px] font-mono text-[#7DE3ED]">
                    {tag}
                  </span>
                );
              })}
              <div className="inline-flex items-center gap-1 flex-1 min-w-[110px]">
                <input
                  type="text"
                  aria-label={tUi('explore:quickNoteCapture.addTag')}
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addManualTag();
                    }
                  }}
                  placeholder={tUi('explore:quickNoteCapture.addTag2')}
                  className="w-full min-h-[32px] px-2 py-1 text-base sm:text-xs font-mono text-[#F1F5F6] placeholder:text-[#5B707B] bg-transparent focus:outline-none"
                />
                {tagInput.trim() && (
                  <button
                    type="button"
                    onClick={addManualTag}
                    className="shrink-0 px-2 py-1 rounded bg-[#2BB3C0] text-[#070B0E] text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />{tUi('explore:quickNoteCapture.add')}{' '}</button>
                )}
              </div>
            </div>
          </div>

          {/* 1-tap Category selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#8CA0AB]">{tUi('explore:quickNoteCapture.category')}</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    category === cat
                      ? 'bg-[#172832] border-[#2BB3C0] text-[#F1F5F6]'
                      : 'bg-[#0B0D10] border-white/[0.08] text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  {IDEA_NOTE_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          {/* 1-tap Importance selector */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#8CA0AB]">{tUi('explore:quickNoteCapture.importance')}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={tUi('explore:quickNoteCapture.noteImportance')}>
              {PRIORITIES.map((prio) => (
                <button
                  key={prio}
                  type="button"
                  onClick={() => setPriority(prio)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    priority === prio
                      ? prio === 'important'
                        ? 'bg-[#38bdf8]/20 border-[#38bdf8] text-[#38bdf8] font-semibold'
                        : prio === 'low'
                          ? 'bg-[#17232A] border-[#4E6572] text-[#C6D4DB]'
                          : 'bg-[#12242C] border-[#2BB3C0] text-[#7DE3ED]'
                      : 'bg-[#0B0D10] border-white/[0.08] text-[#8CA0AB] hover:text-[#F1F5F6]'
                  }`}
                >
                  {IDEA_NOTE_PRIORITY_LABELS[prio]}
                </button>
              ))}
            </div>
          </div>

          {/* 1-tap Automatic Reminder Presets (Vault destination) */}
          {destination === 'vault' && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#8CA0AB]">
                <Bell className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{tUi('explore:quickNoteCapture.remindMeAutomatically')}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {REMINDER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setReminderChoice(opt.id);
                      setValidationError(null);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      reminderChoice === opt.id
                        ? 'bg-[#38bdf8] border-[#38bdf8] text-[#070B0E] font-semibold'
                        : 'bg-[#0B0D10] border-white/[0.08] text-[#A2B3BC] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {tUi(`explore:quickNoteCapture.reminders.${opt.id}`)}
                  </button>
                ))}
              </div>

              {reminderChoice === 'custom' && (
                <input
                  type="datetime-local"
                  aria-label={tUi('explore:quickNoteCapture.customReminderDateAndTime')}
                  value={customDateTime}
                  onChange={(e) => setCustomDateTime(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono text-[#F1F5F6] bg-[#0B0D10] border border-white/[0.1] rounded-md focus:outline-none focus:border-sky-500/70"
                />
              )}
            </div>
          )}

          {validationError && (
            <p role="alert" className="text-xs text-[#FCA5A5]">
              {validationError}
            </p>
          )}
        </div>

        {/* Pinned Footer Actions */}
        <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] sm:pb-5 border-t border-white/[0.08] bg-[#111419] space-y-2">
          {!canSave && !isUploadingAny && (
            <p className="text-[11px] text-[#8CA0AB]">{tUi('explore:quickNoteCapture.addATitleNoteTextOr')}{' '}</p>
          )}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              data-testid="quick-note-save-btn"
              disabled={!canSave}
              onClick={() => handleSave(false)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {isUploadingAny ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{tUi('explore:quickNoteCapture.uploading')}</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>{tUi('explore:quickNoteCapture.saveNote')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="quick-note-save-send-agent-btn"
              disabled={!canSave}
              onClick={() => handleSave(true)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/40 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{tUi('explore:quickNoteCapture.saveSendToAiAgent')}</span>
            </button>
          </div>
          <div className="hidden sm:flex items-center justify-between text-[11px] font-mono text-[#6D828D]">
            <span>{tUi('explore:quickNoteCapture.ctrlEnterToSaveVTo')}</span>
            <button
              type="button"
              onClick={onClose}
              className="text-[#94A3B8] hover:text-[#F1F5F6] cursor-pointer"
            >{tUi('explore:quickNoteCapture.cancel')}{' '}</button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
};
