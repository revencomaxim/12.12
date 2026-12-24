import React, { useEffect, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { Camera, Image as ImageIcon, Maximize2, Plus, X } from 'lucide-react';
import { fetchImageNoteBlobUrl, fetchImageNotes } from '../utils/imageNotesClient';
import type { ImageNoteTargetType, UserImageNoteRow } from '../types/imageNotes';
import { subscribeEcosystemEvent } from '../utils/ecosystemBus';

export interface AttachedVisualNotesStripProps {
  profileId: string;
  targetType: Extract<ImageNoteTargetType, 'script' | 'storyboard'>;
  targetId: string;
  targetLabel: string;
  refreshKey?: number;
  lightMode?: boolean;
  onAddImageNote: () => void;
  testIdPrefix?: string;
}

export const AttachedVisualNotesStrip: React.FC<AttachedVisualNotesStripProps> = ({
  profileId,
  targetType,
  targetId,
  targetLabel,
  refreshKey = 0,
  lightMode = false,
  onAddImageNote,
  testIdPrefix = 'attached-visual-notes',
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [notes, setNotes] = useState<UserImageNoteRow[]>([]);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const blobUrlsRef = useRef<Record<string, string>>({});
  blobUrlsRef.current = blobUrls;
  const [lightboxNote, setLightboxNote] = useState<UserImageNoteRow | null>(null);
  const [busRefreshTick, setBusRefreshTick] = useState(0);

  useEffect(() => {
    return subscribeEcosystemEvent('image_notes:updated', () => {
      setBusRefreshTick((n) => n + 1);
    });
  }, []);

  const revokeAllBlobs = () => {
    Object.values(blobUrlsRef.current).forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    });
    blobUrlsRef.current = {};
    setBlobUrls({});
  };

  // Reset immediately on profileId or targetId change (zero cross-profile or cross-item bleed)
  useEffect(() => {
    setNotes([]);
    setLightboxNote(null);
    revokeAllBlobs();

    if (!profileId || !targetId) return;

    let cancelled = false;
    const controller = new AbortController();

    void fetchImageNotes({
      profileId,
      targetType,
      targetId,
      signal: controller.signal,
    })
      .then((list) => {
        if (!cancelled) {
          setNotes(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotes([]);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      revokeAllBlobs();
    };
  }, [profileId, targetType, targetId, refreshKey, busRefreshTick]);

  // Fetch authenticated thumbnail blobs for attached notes
  useEffect(() => {
    if (notes.length === 0) return;
    let cancelled = false;
    const controller = new AbortController();

    for (const note of notes) {
      if (blobUrlsRef.current[note.id]) continue;
      void fetchImageNoteBlobUrl(note.id, controller.signal)
        .then((url) => {
          if (cancelled) {
            try {
              URL.revokeObjectURL(url);
            } catch {
              // ignore
            }
            return;
          }
          setBlobUrls((prev) => ({ ...prev, [note.id]: url }));
        })
        .catch(() => {
          // ignore
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [notes]);

  if (!profileId || !targetId) return null;

  return (
    <section
      data-testid={`${testIdPrefix}-strip`}
      aria-label={t('studio:auto.visualNotesFor', { v1: targetLabel || targetType })}
      className={`hidden md:block rounded-xl border px-3.5 py-2.5 ${
        lightMode
          ? 'bg-white border-[#CBD5E1] text-[#0F172A]'
          : 'bg-[#0C1218] border-white/[0.08] text-[#F8FAFC]'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Camera className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
          <span className="text-xs font-semibold tracking-tight">
            {t('studio:visualNotes.visualNotes')}{notes.length})
          </span>
          {notes.length === 0 && (
            <span
              className={`text-[11px] truncate ${
                lightMode ? 'text-[#64748B]' : 'text-[#7E90A0]'
              }`}
            >
              {t('studio:visualNotes.attachFramingLightingOrBRoll')}{' '}
              {targetType === 'script' ? 'script' : 'storyboard'}.
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid={`${testIdPrefix}-add-btn`}
          onClick={onAddImageNote}
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors shrink-0 ${
            lightMode
              ? 'bg-sky-100 border-sky-300 text-sky-900 hover:bg-sky-100'
              : 'bg-[#38bdf8]/12 border-[#38bdf8]/35 text-sky-200 hover:border-[#38bdf8]'
          }`}
        >
          <Plus className="w-3 h-3" />
          <span>{t('studio:visualNotes.addImageNote')}</span>
        </button>
      </div>

      {notes.length > 0 && (
        <div className="mt-2.5 flex items-stretch gap-2.5 overflow-x-auto pb-1">
          {notes.map((note) => {
            const url = blobUrls[note.id];
            return (
              <button
                key={note.id}
                type="button"
                data-testid={`${testIdPrefix}-item-${note.id}`}
                onClick={() => {
                  if (url) setLightboxNote(note);
                }}
                className={`group shrink-0 w-52 flex items-center gap-2.5 p-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  lightMode
                    ? 'bg-[#F8FAFC] border-[#E2E8F0] hover:border-sky-400'
                    : 'bg-[#090D13] border-white/[0.08] hover:border-[#38bdf8]/50'
                }`}
              >
                <div className="relative w-12 h-12 rounded-md overflow-hidden bg-black/40 shrink-0 flex items-center justify-center">
                  {url ? (
                    <>
                      <img
                        src={url}
                        alt={note.note_text || t('studio:auto.attachedVisualNote')}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Maximize2 className="w-3 h-3 text-white" />
                      </span>
                    </>
                  ) : (
                    <ImageIcon className="w-4 h-4 text-[#64748B]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[11px] font-medium line-clamp-2 leading-snug ${
                      lightMode ? 'text-[#0F172A]' : 'text-[#E2E8F0]'
                    }`}
                  >
                    {note.note_text || t('studio:auto.visualReference')}
                  </p>
                  {note.tags && note.tags.length > 0 && (
                    <p
                      className={`text-[10px] font-mono truncate mt-0.5 ${
                        lightMode ? 'text-[#64748B]' : 'text-[#7E90A0]'
                      }`}
                    >
                      #{note.tags.slice(0, 2).join(' #')}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {lightboxNote && blobUrls[lightboxNote.id] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('studio:visualNotes.visualNoteFullPreview')}
          className="fixed inset-0 z-[130] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-8"
          onClick={() => setLightboxNote(null)}
        >
          <button
            type="button"
            aria-label={t('studio:visualNotes.closeFullPreview')}
            onClick={() => setLightboxNote(null)}
            className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={blobUrls[lightboxNote.id]}
            alt={lightboxNote.note_text || t('studio:auto.visualNote')}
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
    </section>
  );
};
