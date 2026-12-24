import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clipboard,
  Edit3,
  FileText,
  Film,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Maximize2,
  StickyNote,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createImageNote,
  deleteImageNote,
  fetchImageNoteBlobUrl,
  fetchImageNotes,
  updateImageNote,
} from '../utils/imageNotesClient';
import {
  MAX_IMAGE_NOTE_BYTES,
  MAX_IMAGE_NOTE_TEXT_LENGTH,
  type ImageNoteDestinationOption,
  type ImageNoteModalInitialTarget,
  type ImageNoteTargetType,
  type UserImageNoteRow,
} from '../types/imageNotes';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters';
import type { UiLanguage } from '../i18n/supportedLanguages';

export interface ImageNoteCaptureModalProps {
  open: boolean;
  onClose: () => void;
  profileId: string;
  scripts: ImageNoteDestinationOption[];
  storyboards: ImageNoteDestinationOption[];
  initialTarget?: ImageNoteModalInitialTarget | null;
  onNotesChanged?: (profileId: string) => void;
  onDesignInVisualStudio?: (note: UserImageNoteRow) => void;
}

type ModalTab = 'capture' | 'saved';
type SavedFilter = 'all' | ImageNoteTargetType;

const ALLOWED_CLIENT_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const DESTINATION_OPTIONS: ReadonlyArray<{
  id: ImageNoteTargetType;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'standalone', label: 'Standalone Note', shortLabel: 'Standalone', icon: StickyNote },
  { id: 'script', label: 'Attach to Script', shortLabel: 'Script', icon: FileText },
  { id: 'storyboard', label: 'Attach to Storyboard', shortLabel: 'Storyboard', icon: Film },
  { id: 'idea', label: 'Save as Idea', shortLabel: 'Idea', icon: Lightbulb },
];

const SAVED_FILTERS: ReadonlyArray<{ id: SavedFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'standalone', label: 'Standalone' },
  { id: 'script', label: 'Scripts' },
  { id: 'storyboard', label: 'Storyboards' },
  { id: 'idea', label: 'Ideas' },
];

function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/^#+/, '').slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 15) break;
  }
  return out;
}

function formatDestinationBadge(note: UserImageNoteRow): string {
  if (note.target_type === 'script') {
    return note.target_label ? `Script · ${note.target_label}` : 'Attached to Script';
  }
  if (note.target_type === 'storyboard') {
    return note.target_label ? `Storyboard · ${note.target_label}` : 'Attached to Storyboard';
  }
  if (note.target_type === 'idea') return 'Saved as Idea';
  return 'Standalone Note';
}

function formatShortDate(iso: string, lang: UiLanguage): string {
  try {
    return new Date(iso).toLocaleDateString(getIntlLocale(lang), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const ImageNoteCaptureModal: React.FC<ImageNoteCaptureModalProps> = ({
  open,
  onClose,
  profileId,
  scripts,
  storyboards,
  initialTarget = null,
  onNotesChanged,
  onDesignInVisualStudio,
}) => {
  useRequireNamespace('explore');
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState<ModalTab>('capture');

  // Capture New tab state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [targetType, setTargetType] = useState<ImageNoteTargetType>('standalone');
  const [targetId, setTargetId] = useState<string>('');
  const [tagsInput, setTagsInput] = useState('');
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Camera state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Saved Notes tab state
  const [notes, setNotes] = useState<UserImageNoteRow[]>([]);
  const [isLoadingNotes, setIsLoadingNotes] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all');

  // Authenticated blob URL cache for Saved Notes (revoked cleanly on profile change / unmount)
  const [blobUrlMap, setBlobUrlMap] = useState<Record<string, string>>({});
  const blobUrlMapRef = useRef<Record<string, string>>({});
  blobUrlMapRef.current = blobUrlMap;
  const inflightBlobsRef = useRef<Set<string>>(new Set());

  // Inline edit state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [editTargetType, setEditTargetType] = useState<ImageNoteTargetType>('standalone');
  const [editTargetId, setEditTargetId] = useState('');
  const [editTagsInput, setEditTagsInput] = useState('');
  const [isUpdatingNote, setIsUpdatingNote] = useState(false);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);

  // Full-size lightbox preview
  const [lightboxNote, setLightboxNote] = useState<UserImageNoteRow | null>(null);

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  const revokeAllSavedBlobUrls = useCallback(() => {
    const current = blobUrlMapRef.current;
    Object.values(current).forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    });
    blobUrlMapRef.current = {};
    inflightBlobsRef.current.clear();
    setBlobUrlMap({});
  }, []);

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null);
    setPreviewUrl((prev) => {
      if (prev) {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          // ignore
        }
      }
      return null;
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const attachLocalImageFile = useCallback(
    (file: File) => {
      setCaptureError(null);
      if (file.size <= 0) {
        setCaptureError('Selected image file is empty.');
        return;
      }
      if (file.size > MAX_IMAGE_NOTE_BYTES) {
        setCaptureError('Image exceeds the 10 MB limit. Please choose a smaller JPEG, PNG, or WebP.');
        return;
      }
      const lowerName = file.name.toLowerCase();
      const hasValidExt =
        lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg') ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.webp');
      if (file.type && !ALLOWED_CLIENT_MIMES.has(file.type.toLowerCase()) && !hasValidExt) {
        setCaptureError('Unsupported image format. Please use JPEG, PNG, or WebP.');
        return;
      }

      stopCameraStream();
      setSelectedFile(file);
      const nextUrl = URL.createObjectURL(file);
      setPreviewUrl((prev) => {
        if (prev) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            // ignore
          }
        }
        return nextUrl;
      });
    },
    [stopCameraStream]
  );

  // Clean up preview blob, saved blobs, and webcam tracks on unmount
  useEffect(() => {
    return () => {
      stopCameraStream();
      revokeAllSavedBlobUrls();
      setPreviewUrl((prev) => {
        if (prev) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            // ignore
          }
        }
        return null;
      });
    };
  }, [revokeAllSavedBlobUrls, stopCameraStream]);

  // Reset strictly when active profileId changes (zero cross-profile bleed)
  useEffect(() => {
    setNotes([]);
    setLoadError(null);
    setEditingNoteId(null);
    setLightboxNote(null);
    revokeAllSavedBlobUrls();
  }, [profileId, revokeAllSavedBlobUrls]);

  const loadSavedNotes = useCallback(async () => {
    if (!profileId) {
      setNotes([]);
      return;
    }
    setIsLoadingNotes(true);
    setLoadError(null);
    try {
      const list = await fetchImageNotes({ profileId });
      setNotes(list);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load image notes.');
    } finally {
      setIsLoadingNotes(false);
    }
  }, [profileId]);

  // Initialize modal state whenever opened
  useEffect(() => {
    if (!open) {
      stopCameraStream();
      setLightboxNote(null);
      setEditingNoteId(null);
      return;
    }

    setCaptureError(null);
    setCameraError(null);
    if (initialTarget) {
      setActiveTab(initialTarget.initialTab || 'capture');
      setTargetType(initialTarget.targetType || 'standalone');
      setTargetId(initialTarget.targetId || '');
    } else {
      setActiveTab('capture');
      setTargetType('standalone');
      setTargetId('');
    }
    void loadSavedNotes();
  }, [open, initialTarget, loadSavedNotes, stopCameraStream]);

  // Stop webcam immediately if switching away from Capture tab
  useEffect(() => {
    if (activeTab !== 'capture' && cameraOpen) {
      stopCameraStream();
    }
  }, [activeTab, cameraOpen, stopCameraStream]);

  // Attach active webcam stream once <video> mounts
  useEffect(() => {
    if (cameraOpen && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  // Global paste listener while modal is open (Tab 1 Capture New)
  useEffect(() => {
    if (!open) return;
    const handlePaste = (event: ClipboardEvent) => {
      if (activeTab !== 'capture') return;
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            const ext =
              item.type === 'image/png' ? 'png' : item.type === 'image/webp' ? 'webp' : 'jpg';
            const pastedFile = new File([blob], `pasted-note-${Date.now()}.${ext}`, {
              type: item.type || 'image/png',
            });
            attachLocalImageFile(pastedFile);
            break;
          }
        }
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (lightboxNote) {
          setLightboxNote(null);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, activeTab, attachLocalImageFile, lightboxNote, onClose]);

  // Fetch authenticated thumbnails for visible saved notes
  useEffect(() => {
    if (!open || notes.length === 0) return;
    let cancelled = false;
    const controller = new AbortController();

    for (const note of notes) {
      if (blobUrlMapRef.current[note.id] || inflightBlobsRef.current.has(note.id)) continue;
      inflightBlobsRef.current.add(note.id);
      void fetchImageNoteBlobUrl(note.id, controller.signal)
        .then((objectUrl) => {
          if (cancelled) {
            try {
              URL.revokeObjectURL(objectUrl);
            } catch {
              // ignore
            }
            return;
          }
          setBlobUrlMap((prev) => ({ ...prev, [note.id]: objectUrl }));
        })
        .catch(() => {
          // Non-fatal: card shows clean placeholder
        })
        .finally(() => {
          inflightBlobsRef.current.delete(note.id);
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, notes]);

  const handleOpenCamera = async () => {
    setCameraError(null);
    setCaptureError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera capture is not available in this browser.');
      return;
    }
    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Could not access camera: ${err.message}`
          : 'Could not access camera. Check browser permissions.'
      );
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
      setCameraError('Camera is still initializing. Please wait a second and try again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Unable to capture video frame.');
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCameraStream();
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Failed to encode captured frame.');
          return;
        }
        const captured = new File([blob], `camera-capture-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        attachLocalImageFile(captured);
      },
      'image/jpeg',
      0.92
    );
  };

  const resolvedTargetLabel = useMemo(() => {
    if (targetType === 'script') {
      const found = scripts.find((s) => s.id === targetId);
      return found?.title || (initialTarget?.targetId === targetId ? initialTarget?.targetLabel || '' : '');
    }
    if (targetType === 'storyboard') {
      const found = storyboards.find((b) => b.id === targetId);
      return found?.title || (initialTarget?.targetId === targetId ? initialTarget?.targetLabel || '' : '');
    }
    return '';
  }, [targetType, targetId, scripts, storyboards, initialTarget]);

  const handleSaveNewNote = async () => {
    setCaptureError(null);
    if (!selectedFile) {
      setCaptureError('Add an image via drop, file picker, clipboard paste, or camera first.');
      return;
    }
    if (!profileId) {
      setCaptureError('No active creator profile selected.');
      return;
    }
    if (targetType === 'script' && !targetId) {
      setCaptureError('Choose which Script to attach this image note to.');
      return;
    }
    if (targetType === 'storyboard' && !targetId) {
      setCaptureError('Choose which Storyboard to attach this image note to.');
      return;
    }

    setIsSaving(true);
    try {
      const created = await createImageNote({
        file: selectedFile,
        filename: selectedFile.name,
        profileId,
        noteText: noteText.trim(),
        targetType,
        targetId: targetType === 'script' || targetType === 'storyboard' ? targetId : null,
        targetLabel:
          targetType === 'script' || targetType === 'storyboard' ? resolvedTargetLabel || null : null,
        tags: parseTagsInput(tagsInput),
      });

      setNotes((prev) => [created, ...prev]);
      clearSelectedFile();
      setNoteText('');
      setTagsInput('');
      setActiveTab('saved');
      onNotesChanged?.(profileId);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Failed to save image note.');
    } finally {
      setIsSaving(false);
    }
  };

  const beginEditNote = (note: UserImageNoteRow) => {
    setEditingNoteId(note.id);
    setEditNoteText(note.note_text || '');
    setEditTargetType(note.target_type);
    setEditTargetId(note.target_id || '');
    setEditTagsInput((note.tags || []).join(', '));
    setLoadError(null);
  };

  const handleSaveEditedNote = async (noteId: string) => {
    if (editTargetType === 'script' && !editTargetId) {
      setLoadError('Select a Script to attach this image note to.');
      return;
    }
    if (editTargetType === 'storyboard' && !editTargetId) {
      setLoadError('Select a Storyboard to attach this image note to.');
      return;
    }

    const nextLabel =
      editTargetType === 'script'
        ? scripts.find((s) => s.id === editTargetId)?.title || null
        : editTargetType === 'storyboard'
          ? storyboards.find((b) => b.id === editTargetId)?.title || null
          : null;

    setIsUpdatingNote(true);
    setLoadError(null);
    try {
      const updated = await updateImageNote(noteId, {
        noteText: editNoteText.trim(),
        targetType: editTargetType,
        targetId:
          editTargetType === 'script' || editTargetType === 'storyboard' ? editTargetId : null,
        targetLabel: nextLabel,
        tags: parseTagsInput(editTagsInput),
      });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      setEditingNoteId(null);
      onNotesChanged?.(profileId);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to update image note.');
    } finally {
      setIsUpdatingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    setDeletingNoteId(noteId);
    setLoadError(null);
    try {
      await deleteImageNote(noteId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      const existingUrl = blobUrlMapRef.current[noteId];
      if (existingUrl) {
        try {
          URL.revokeObjectURL(existingUrl);
        } catch {
          // ignore
        }
        setBlobUrlMap((prev) => {
          const next = { ...prev };
          delete next[noteId];
          return next;
        });
      }
      if (lightboxNote?.id === noteId) {
        setLightboxNote(null);
      }
      onNotesChanged?.(profileId);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to delete image note.');
    } finally {
      setDeletingNoteId(null);
    }
  };

  const filteredNotes = useMemo(() => {
    if (savedFilter === 'all') return notes;
    return notes.filter((n) => n.target_type === savedFilter);
  }, [notes, savedFilter]);

  if (!open) return null;

  return (
    <div
      data-testid="image-note-capture-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t('explore:imageNoteCapture.imageCaptureNotes')}
      className="hidden md:flex fixed inset-0 z-[120] items-center justify-center bg-black/75 backdrop-blur-md p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0D1117] border border-white/[0.10] shadow-[0_28px_80px_rgba(0,0,0,0.75)] overflow-hidden text-[#F8FAFC]">
        {/* Header */}
        <header className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/[0.08] bg-[#0A0D12] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/35 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4 text-[#38bdf8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-[#F8FAFC]">{t('explore:imageNoteCapture.imageCaptureNotes')}{' '}</h2>
              <p className="text-xs text-[#8A99A8] truncate">{t('explore:imageNoteCapture.captureUploadOrPasteAReference')}{' '}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div
              role="tablist"
              aria-label={t('explore:imageNoteCapture.imageNotesMode')}
              className="inline-flex items-center rounded-xl bg-[#111720] border border-white/[0.08] p-1"
            >
              <button
                type="button"
                role="tab"
                data-testid="image-notes-tab-capture"
                aria-selected={activeTab === 'capture'}
                onClick={() => setActiveTab('capture')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'capture'
                    ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                    : 'text-[#9BAAB8] hover:text-white'
                }`}
              >{t('explore:imageNoteCapture.captureNew')}{' '}</button>
              <button
                type="button"
                role="tab"
                data-testid="image-notes-tab-saved"
                aria-selected={activeTab === 'saved'}
                onClick={() => setActiveTab('saved')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === 'saved'
                    ? 'bg-[#38bdf8] text-[#0B0D10] font-semibold'
                    : 'text-[#9BAAB8] hover:text-white'
                }`}
              >{t('explore:imageNoteCapture.savedNotes')}{notes.length})
              </button>
            </div>

            <button
              type="button"
              data-testid="image-notes-close-btn"
              onClick={onClose}
              aria-label={t('explore:imageNoteCapture.closeImageCaptureNotes')}
              className="w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.10] border border-white/[0.08] flex items-center justify-center text-[#9BAAB8] hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          {activeTab === 'capture' ? (
            <div className="grid grid-cols-12 gap-6" data-testid="image-notes-capture-panel">
              {/* Left Column: 3 Image Input Methods + Live Preview */}
              <div className="col-span-5 flex flex-col gap-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#9BAAB8]">{t('explore:imageNoteCapture.n1ReferenceImage')}{' '}</span>
                  <button
                    type="button"
                    data-testid="image-notes-camera-toggle-btn"
                    onClick={() => {
                      if (cameraOpen) {
                        stopCameraStream();
                      } else {
                        void handleOpenCamera();
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      cameraOpen
                        ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                        : 'bg-[#121821] border-white/[0.10] text-[#CBD5E1] hover:border-sky-400/40 hover:text-white'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{cameraOpen ? t('explore:auto.stopCamera') : t('explore:auto.useCamera')}</span>
                  </button>
                </div>

                {cameraError && (
                  <div className="rounded-xl bg-red-500/10 border border-red-400/30 px-3 py-2 text-xs text-red-200">
                    {cameraError}
                  </div>
                )}

                {cameraOpen ? (
                  <div className="rounded-xl bg-[#080B10] border border-sky-400/35 overflow-hidden flex flex-col">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full aspect-[4/3] object-cover bg-black"
                    />
                    <div className="p-3 flex items-center justify-between gap-2 bg-[#0E131B] border-t border-white/[0.08]">
                      <span className="text-[11px] text-[#8A99A8]">{t('explore:imageNoteCapture.liveWebcamPreview')}{' '}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={stopCameraStream}
                          className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-xs text-[#CBD5E1] cursor-pointer"
                        >{t('explore:imageNoteCapture.cancel')}{' '}</button>
                        <button
                          type="button"
                          data-testid="image-notes-snap-frame-btn"
                          onClick={handleCaptureCameraFrame}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>{t('explore:imageNoteCapture.captureFrame')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : previewUrl ? (
                  <div
                    data-testid="image-notes-live-preview"
                    className="rounded-xl bg-[#080B10] border border-white/[0.10] overflow-hidden flex flex-col"
                  >
                    <div className="relative bg-[#07090D] flex items-center justify-center max-h-72 overflow-hidden">
                      <img
                        src={previewUrl}
                        alt={t('explore:imageNoteCapture.capturedReferencePreview')}
                        className="w-full max-h-72 object-contain"
                      />
                    </div>
                    <div className="px-3 py-2.5 bg-[#10161F] border-t border-white/[0.08] flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9BAAB8] truncate">
                        {selectedFile?.name || t('explore:auto.capturedImage')} (
                        {selectedFile ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB` : ''})
                      </span>
                      <button
                        type="button"
                        data-testid="image-notes-replace-clear-btn"
                        onClick={clearSelectedFile}
                        className="text-xs font-medium text-sky-300 hover:text-sky-200 cursor-pointer shrink-0"
                      >{t('explore:imageNoteCapture.replaceClear')}{' '}</button>
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid="image-notes-dropzone"
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) attachLocalImageFile(file);
                    }}
                    className={`rounded-xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[260px] transition-colors ${
                      dragOver
                        ? 'border-[#38bdf8] bg-[#38bdf8]/10'
                        : 'border-white/[0.14] bg-[#090D13] hover:border-white/[0.25]'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center">
                      <Upload className="w-5 h-5 text-[#38bdf8]" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-[#F8FAFC]">{t('explore:imageNoteCapture.dropAnImageOrBrowseFiles')}{' '}</p>
                      <p className="text-xs text-[#8A99A8]">{t('explore:imageNoteCapture.jpgPngOrWebpUpTo')}{' '}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-testid="image-notes-choose-file-btn"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.10] text-xs font-medium text-white cursor-pointer transition-colors"
                      >{t('explore:imageNoteCapture.chooseFile')}{' '}</button>
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] text-[#7E90A0] pt-1">
                      <Clipboard className="w-3.5 h-3.5 text-[#38bdf8]" />
                      <span>{t('explore:imageNoteCapture.orPressCtrlVCmdV')}</span>
                    </div>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  data-testid="image-notes-file-input"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) attachLocalImageFile(file);
                  }}
                />
              </div>

              {/* Right Column: Note Textarea + Attach To Destination Picker + Tags + CTA */}
              <div className="col-span-7 flex flex-col gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="image-note-textarea"
                      className="text-xs font-semibold uppercase tracking-wider text-[#9BAAB8]"
                    >{t('explore:imageNoteCapture.n2QuickNote')}{' '}</label>
                    <span className="text-[11px] text-[#6B7A8A] tabular-nums">
                      {noteText.length}/{MAX_IMAGE_NOTE_TEXT_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="image-note-textarea"
                    data-testid="image-notes-textarea"
                    rows={4}
                    maxLength={MAX_IMAGE_NOTE_TEXT_LENGTH}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder={t('explore:imageNoteCapture.addANoteFramingLightingHook')}
                    className="w-full rounded-xl bg-[#090D13] border border-white/[0.12] focus:border-[#38bdf8] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#5F7080] outline-none resize-none"
                  />
                </div>

                {/* Destination Picker */}
                <div className="space-y-2.5">
                  <span className="block text-xs font-semibold uppercase tracking-wider text-[#9BAAB8]">{t('explore:imageNoteCapture.n3AttachTo')}{' '}</span>
                  <div
                    className="grid grid-cols-2 gap-2"
                    role="radiogroup"
                    aria-label={t('explore:imageNoteCapture.imageNoteDestination')}
                  >
                    {DESTINATION_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = targetType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`image-notes-dest-${opt.id}`}
                          onClick={() => {
                            setTargetType(opt.id);
                            setCaptureError(null);
                            if (opt.id === 'script') {
                              setTargetId((prev) =>
                                scripts.some((s) => s.id === prev) ? prev : scripts[0]?.id || ''
                              );
                            } else if (opt.id === 'storyboard') {
                              setTargetId((prev) =>
                                storyboards.some((b) => b.id === prev)
                                  ? prev
                                  : storyboards[0]?.id || ''
                              );
                            } else {
                              setTargetId('');
                            }
                          }}
                          className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-medium text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#F8FAFC]'
                              : 'bg-[#090D13] border-white/[0.10] text-[#9BAAB8] hover:border-white/[0.22] hover:text-white'
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'text-[#38bdf8]' : 'text-[#7E90A0]'
                            }`}
                          />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {targetType === 'script' && (
                    <div className="pt-1">
                      <label
                        htmlFor="image-note-script-select"
                        className="block text-[11px] font-medium text-[#9BAAB8] mb-1"
                      >{t('explore:imageNoteCapture.selectScriptFromActiveProfile')}{' '}</label>
                      {scripts.length === 0 ? (
                        <div className="rounded-xl bg-[#090D13] border border-white/[0.08] px-3 py-2 text-xs text-[#8A99A8]">{t('explore:imageNoteCapture.noScriptsInThisProfileYet')}{' '}</div>
                      ) : (
                        <select
                          id="image-note-script-select"
                          data-testid="image-notes-script-select"
                          value={targetId}
                          onChange={(e) => setTargetId(e.target.value)}
                          className="w-full rounded-xl bg-[#090D13] border border-white/[0.14] focus:border-[#38bdf8] px-3 py-2 text-xs text-[#F8FAFC] outline-none"
                        >
                          <option value="">{t('explore:imageNoteCapture.chooseAScript')}</option>
                          {scripts.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title || t('explore:auto.untitledScript')}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}

                  {targetType === 'storyboard' && (
                    <div className="pt-1">
                      <label
                        htmlFor="image-note-storyboard-select"
                        className="block text-[11px] font-medium text-[#9BAAB8] mb-1"
                      >{t('explore:imageNoteCapture.selectStoryboardFromActiveProfile')}{' '}</label>
                      {storyboards.length === 0 ? (
                        <div className="rounded-xl bg-[#090D13] border border-white/[0.08] px-3 py-2 text-xs text-[#8A99A8]">{t('explore:imageNoteCapture.noStoryboardsInThisProfileYet')}{' '}</div>
                      ) : (
                        <select
                          id="image-note-storyboard-select"
                          data-testid="image-notes-storyboard-select"
                          value={targetId}
                          onChange={(e) => setTargetId(e.target.value)}
                          className="w-full rounded-xl bg-[#090D13] border border-white/[0.14] focus:border-[#38bdf8] px-3 py-2 text-xs text-[#F8FAFC] outline-none"
                        >
                          <option value="">{t('explore:imageNoteCapture.chooseAStoryboard')}</option>
                          {storyboards.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.title || t('explore:auto.untitledStoryboard')}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>

                {/* Quick Tags */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="image-note-tags-input"
                    className="flex items-center gap-1.5 text-xs font-medium text-[#9BAAB8]"
                  >
                    <Tag className="w-3.5 h-3.5 text-[#38bdf8]" />
                    <span>{t('explore:imageNoteCapture.quickTagsOptionalCommaSeparated')}</span>
                  </label>
                  <input
                    id="image-note-tags-input"
                    data-testid="image-notes-tags-input"
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder={t('explore:imageNoteCapture.lightingBRollHook')}
                    className="w-full rounded-xl bg-[#090D13] border border-white/[0.12] focus:border-[#38bdf8] px-3.5 py-2 text-xs text-[#F8FAFC] placeholder-[#5F7080] outline-none"
                  />
                </div>

                {captureError && (
                  <div
                    role="alert"
                    data-testid="image-notes-capture-error"
                    className="rounded-xl bg-red-500/12 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-200"
                  >
                    {captureError}
                  </div>
                )}

                <div className="pt-1 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                  >{t('explore:imageNoteCapture.cancel')}{' '}</button>
                  <button
                    type="button"
                    data-testid="image-notes-save-btn"
                    disabled={isSaving}
                    onClick={() => void handleSaveNewNote()}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('explore:imageNoteCapture.savingImageNote')}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('explore:imageNoteCapture.saveImageNote')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4" data-testid="image-notes-saved-panel">
              {/* Filter Bar */}
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {SAVED_FILTERS.map((f) => {
                    const active = savedFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`image-notes-filter-${f.id}`}
                        onClick={() => setSavedFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#38bdf8]/18 border-[#38bdf8] text-sky-200'
                            : 'bg-[#0A0E14] border-white/[0.08] text-[#9BAAB8] hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('capture')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{t('explore:imageNoteCapture.captureNew')}</span>
                </button>
              </div>

              {loadError && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-500/12 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-200"
                >
                  {loadError}
                </div>
              )}

              {isLoadingNotes ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-[#8A99A8]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#38bdf8]" />
                  <span>{t('explore:imageNoteCapture.loadingYourSavedImageNotes')}</span>
                </div>
              ) : filteredNotes.length === 0 ? (
                <div className="py-16 rounded-2xl border border-dashed border-white/[0.10] bg-[#090D13] flex flex-col items-center justify-center gap-3 text-center px-6">
                  <ImageIcon className="w-7 h-7 text-[#5A6A7A]" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[#E2E8F0]">
                      {notes.length === 0
                        ? t('explore:auto.noVisualNotesSavedFor')
                        : t('explore:auto.noNotesMatchThisFilter')}
                    </p>
                    <p className="text-xs text-[#7E90A0]">{t('explore:imageNoteCapture.dropAnImagePasteAScreenshot')}{' '}</p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4">
                  {filteredNotes.map((note) => {
                    const thumbUrl = blobUrlMap[note.id];
                    const isEditing = editingNoteId === note.id;
                    return (
                      <article
                        key={note.id}
                        data-testid={`image-note-card-${note.id}`}
                        className="rounded-xl bg-[#0A0E14] border border-white/[0.09] overflow-hidden flex flex-col"
                      >
                        <div className="relative h-44 bg-[#07090D] flex items-center justify-center overflow-hidden group">
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={note.note_text || t('explore:auto.savedVisualNote')}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-1.5 text-[#5D6D7D] text-xs">
                              <ImageIcon className="w-5 h-5" />
                              <span>{t('explore:imageNoteCapture.loadingImage')}</span>
                            </div>
                          )}
                          {thumbUrl && (
                            <button
                              type="button"
                              aria-label={t('explore:imageNoteCapture.enlargeImagePreview')}
                              onClick={() => setLightboxNote(note)}
                              className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            >
                              <Maximize2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <span className="absolute bottom-2.5 left-2.5 max-w-[85%] truncate px-2.5 py-0.5 rounded-md bg-black/75 border border-white/[0.12] text-[11px] font-medium text-sky-200">
                            {formatDestinationBadge(note)}
                          </span>
                        </div>

                        <div className="p-3.5 flex-1 flex flex-col gap-2.5">
                          {isEditing ? (
                            <div className="space-y-2.5">
                              <textarea
                                rows={3}
                                maxLength={MAX_IMAGE_NOTE_TEXT_LENGTH}
                                value={editNoteText}
                                onChange={(e) => setEditNoteText(e.target.value)}
                                placeholder={t('explore:imageNoteCapture.updateNote')}
                                className="w-full rounded-lg bg-[#0D131C] border border-white/[0.14] focus:border-[#38bdf8] px-2.5 py-2 text-xs text-white outline-none resize-none"
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                <select
                                  aria-label={t('explore:imageNoteCapture.destinationType')}
                                  value={editTargetType}
                                  onChange={(e) => {
                                    const next = e.target.value as ImageNoteTargetType;
                                    setEditTargetType(next);
                                    if (next === 'script') {
                                      setEditTargetId(scripts[0]?.id || '');
                                    } else if (next === 'storyboard') {
                                      setEditTargetId(storyboards[0]?.id || '');
                                    } else {
                                      setEditTargetId('');
                                    }
                                  }}
                                  className="rounded-lg bg-[#0D131C] border border-white/[0.14] px-2 py-1.5 text-xs text-white outline-none"
                                >
                                  <option value="standalone">{t('explore:imageNoteCapture.standaloneNote')}</option>
                                  <option value="script">{t('explore:imageNoteCapture.attachToScript')}</option>
                                  <option value="storyboard">{t('explore:imageNoteCapture.attachToStoryboard')}</option>
                                  <option value="idea">{t('explore:imageNoteCapture.saveAsIdea')}</option>
                                </select>

                                {editTargetType === 'script' && (
                                  <select
                                    aria-label={t('explore:imageNoteCapture.targetScript')}
                                    value={editTargetId}
                                    onChange={(e) => setEditTargetId(e.target.value)}
                                    className="rounded-lg bg-[#0D131C] border border-white/[0.14] px-2 py-1.5 text-xs text-white outline-none"
                                  >
                                    <option value="">{t('explore:imageNoteCapture.chooseScript')}</option>
                                    {scripts.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.title || t('explore:auto.untitledScript')}
                                      </option>
                                    ))}
                                  </select>
                                )}

                                {editTargetType === 'storyboard' && (
                                  <select
                                    aria-label={t('explore:imageNoteCapture.targetStoryboard')}
                                    value={editTargetId}
                                    onChange={(e) => setEditTargetId(e.target.value)}
                                    className="rounded-lg bg-[#0D131C] border border-white/[0.14] px-2 py-1.5 text-xs text-white outline-none"
                                  >
                                    <option value="">{t('explore:imageNoteCapture.chooseStoryboard')}</option>
                                    {storyboards.map((b) => (
                                      <option key={b.id} value={b.id}>
                                        {b.title || t('explore:auto.untitledStoryboard')}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>

                              <input
                                type="text"
                                value={editTagsInput}
                                onChange={(e) => setEditTagsInput(e.target.value)}
                                placeholder={t('explore:imageNoteCapture.tagsCommaSeparated')}
                                className="w-full rounded-lg bg-[#0D131C] border border-white/[0.14] px-2.5 py-1.5 text-xs text-white outline-none"
                              />

                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-xs text-[#CBD5E1] cursor-pointer"
                                >{t('explore:imageNoteCapture.cancel')}{' '}</button>
                                <button
                                  type="button"
                                  disabled={isUpdatingNote}
                                  onClick={() => void handleSaveEditedNote(note.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#38bdf8] text-[#0B0D10] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {isUpdatingNote ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Check className="w-3 h-3" />
                                  )}
                                  <span>{t('explore:imageNoteCapture.save')}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p className="text-xs text-[#E2E8F0] leading-relaxed whitespace-pre-wrap break-words line-clamp-3">
                                {note.note_text || (
                                  <span className="text-[#6B7A8A] italic">{t('explore:imageNoteCapture.noNoteTextAdded')}</span>
                                )}
                              </p>

                              {note.tags && note.tags.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {note.tags.map((tag) => (
                                    <span
                                      key={tag}
                                      className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono text-[#9BAAB8]"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="mt-auto pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                                <span className="text-[11px] text-[#6B7A8A]">
                                  {formatShortDate(note.created_at, language)}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {onDesignInVisualStudio && (
                                    <button
                                      type="button"
                                      data-testid={`image-note-design-visual-${note.id}`}
                                      onClick={() => {
                                        onDesignInVisualStudio(note);
                                        onClose();
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/40 text-[11px] font-medium text-[#7dd3fc] cursor-pointer"
                                    >
                                      <span>{t('explore:imageNoteCapture.designInVisualStudio')}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={t('explore:imageNoteCapture.editImageNote')}
                                    onClick={() => beginEditNote(note)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.10] text-[11px] text-[#CBD5E1] cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>{t('explore:imageNoteCapture.edit')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={t('explore:imageNoteCapture.deleteImageNote')}
                                    disabled={deletingNoteId === note.id}
                                    onClick={() => void handleDeleteNote(note.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-[11px] text-[#9BAAB8] hover:text-red-300 cursor-pointer disabled:opacity-50"
                                  >
                                    {deletingNoteId === note.id ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Trash2 className="w-3 h-3" />
                                    )}
                                    <span>{t('explore:imageNoteCapture.delete')}</span>
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Full-size Lightbox Preview */}
      {lightboxNote && blobUrlMap[lightboxNote.id] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('explore:imageNoteCapture.fullImagePreview')}
          className="fixed inset-0 z-[130] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-8"
          onClick={() => setLightboxNote(null)}
        >
          <button
            type="button"
            aria-label={t('explore:imageNoteCapture.closeFullPreview')}
            onClick={() => setLightboxNote(null)}
            className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={blobUrlMap[lightboxNote.id]}
            alt={lightboxNote.note_text || t('explore:auto.fullVisualNotePreview')}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[85vw] max-h-[75vh] object-contain rounded-xl border border-white/15 shadow-2xl"
          />
          {lightboxNote.note_text && (
            <p
              onClick={(e) => e.stopPropagation()}
              className="mt-4 max-w-2xl text-center text-sm text-[#E2E8F0] bg-[#0D1117]/90 border border-white/10 rounded-xl px-4 py-2.5"
            >
              {lightboxNote.note_text}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
