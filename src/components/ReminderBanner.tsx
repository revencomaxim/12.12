import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, Layers, X } from 'lucide-react';
import type { IdeaNote, ReminderPreset } from '../types/script';
import { formatRelativeAge, IDEA_NOTE_CATEGORY_LABELS } from '../utils/notesUtils';
import { formatCaptureDeviceLabel } from '../utils/deviceUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface ReminderBannerProps {
  dueNotes: IdeaNote[];
  onSendToBrainstorm: (note: IdeaNote) => void;
  onSendToCarousel: (note: IdeaNote) => void;
  onSnooze: (noteId: string, preset: ReminderPreset) => void;
  onMarkImplemented: (noteId: string) => void;
  onOpenNotes: () => void;
}

export const ReminderBanner: React.FC<ReminderBannerProps> = ({
  dueNotes,
  onSendToBrainstorm,
  onSendToCarousel,
  onSnooze,
  onMarkImplemented,
  onOpenNotes,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!popoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [popoverOpen]);

  if (dueNotes.length === 0) return null;

  const topNote = dueNotes[0];
  const remainingCount = dueNotes.length - 1;
  const deviceLabel = formatCaptureDeviceLabel(topNote.createdDevice);

  return (
    <section
      role="region"
      aria-label={t('explore:reminderBanner.automaticIdeaReminder')}
      data-testid="idea-reminder-pill-region"
      className="px-4 pt-2 pb-1 flex justify-center relative z-20"
    >
      <div ref={containerRef} className="relative max-w-lg w-fit mx-auto">
        {/* Quiet Compact Centered Reminder Pill */}
        <div className="max-w-lg mx-auto px-3 py-1.5 rounded-full bg-[#111419]/85 md:bg-[#111419]/75 md:backdrop-blur-xl border border-white/[0.08] hover:border-white/[0.16] shadow-[0_6px_20px_rgba(0,0,0,0.35)] flex items-center gap-2 text-xs text-zinc-300 transition-colors">
          <button
            type="button"
            data-testid="idea-reminder-pill-trigger"
            aria-expanded={popoverOpen}
            aria-haspopup="dialog"
            onClick={() => setPopoverOpen((open) => !open)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer focus:outline-none"
          >
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-[#22c55e] shrink-0"
            />
            <span className="truncate max-w-[200px] sm:max-w-[280px] font-medium text-zinc-200">
              {topNote.title}
            </span>
            {remainingCount > 0 && (
              <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-white/[0.06] text-sky-300 shrink-0">
                +{remainingCount}
              </span>
            )}
          </button>

          <div className="flex items-center gap-1 pl-1 border-l border-white/[0.08] shrink-0">
            <button
              type="button"
              data-testid="idea-reminder-quick-done"
              aria-label={t('explore:reminderBanner.markReminderDone')}
              title={t('explore:reminderBanner.markDone')}
              onClick={() => {
                setPopoverOpen(false);
                onMarkImplemented(topNote.id);
              }}
              className="w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-emerald-300 hover:bg-emerald-500/15 transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="idea-reminder-quick-dismiss"
              aria-label={t('explore:reminderBanner.snoozeReminder1Hour')}
              title={t('explore:reminderBanner.snooze1h')}
              onClick={() => {
                setPopoverOpen(false);
                onSnooze(topNote.id, '1h');
              }}
              className="w-6 h-6 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Click-to-Open Dark-Room Popover with Full Existing Actions */}
        {popoverOpen && (
          <div
            role="dialog"
            aria-label={t('explore:reminderBanner.ideaReminderActions')}
            data-testid="idea-reminder-popover"
            className="absolute top-[calc(100%+8px)] left-1/2 -translate-x-1/2 w-[320px] max-w-[calc(100vw-32px)] rounded-2xl bg-[#111419]/95 backdrop-blur-xl border border-white/[0.12] shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-3.5 text-left z-40"
          >
            <div className="space-y-1 pb-2.5 mb-2.5 border-b border-white/[0.08]">
              <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span className="font-medium text-[#38bdf8]">
                  {IDEA_NOTE_CATEGORY_LABELS[topNote.category]}
                </span>
                <span className="font-mono tabular-nums text-[10px]">
                  {formatRelativeAge(topNote.createdAt)}
                  {deviceLabel ? ` · ${deviceLabel}` : ''}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#F8FAFC] leading-snug break-words">
                {topNote.title}
              </p>
              {remainingCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onOpenNotes();
                  }}
                  className="text-[11px] font-medium text-sky-400 hover:underline cursor-pointer pt-0.5"
                >
                  +{remainingCount}{' '}{t('explore:reminderBanner.moreDueInNotes')}{' '}</button>
              )}
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setPopoverOpen(false);
                  onSendToBrainstorm(topNote);
                }}
                className="w-full inline-flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-sky-400 rounded-xl transition-colors cursor-pointer"
              >
                <span>{t('explore:reminderBanner.buildInBrainstorm')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPopoverOpen(false);
                  onSendToCarousel(topNote);
                }}
                className="w-full inline-flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-zinc-100 bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.08] rounded-xl transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  <span>{t('explore:reminderBanner.sendToCarousels')}</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onSnooze(topNote.id, '1h');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-zinc-300 bg-[#0B0D10]/70 hover:bg-white/[0.08] border border-white/[0.08] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Clock className="w-3 h-3 text-zinc-400" />
                  <span>{t('explore:reminderBanner.snooze1h')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onSnooze(topNote.id, 'tomorrow_9am');
                  }}
                  className="px-2 py-1.5 text-[11px] font-medium text-zinc-300 bg-[#0B0D10]/70 hover:bg-white/[0.08] border border-white/[0.08] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >{t('explore:reminderBanner.tomorrow')}{' '}</button>

                <button
                  type="button"
                  onClick={() => {
                    setPopoverOpen(false);
                    onMarkImplemented(topNote.id);
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3 h-3" />
                  <span>{t('explore:reminderBanner.markDone')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
