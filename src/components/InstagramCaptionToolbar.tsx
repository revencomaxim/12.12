import React, { useEffect, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  ArrowDownUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  ListOrdered,
  Smile,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  CAPTION_QUICK_EMOJIS,
  CaptionListStyle,
  flipCaptionListOrder,
  formatCaptionForInstagram,
  insertEmojiAtCursor,
} from '../utils/captionUtils';

interface InstagramCaptionToolbarProps {
  value: string;
  onChange: (nextCaption: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  defaultHook?: string;
  sourceBuildLabel?: string;
  onBuildFromSource?: () => string[];
  defaultListStyle?: CaptionListStyle;
  savedCtas?: Array<{ id: string; label?: string; text: string }>;
  creatorHandle?: string;
  testIdPrefix?: string;
  compactInspector?: boolean;
}

const STYLE_OPTIONS: ReadonlyArray<{ id: CaptionListStyle; label: string }> = [
  { id: 'cinematic', label: 'Emoji Points' },
  { id: 'numbered', label: 'Steps' },
  { id: 'minimal', label: 'Minimal' },
];

export const InstagramCaptionToolbar: React.FC<InstagramCaptionToolbarProps> = ({
  value,
  onChange,
  textareaRef,
  defaultHook,
  sourceBuildLabel,
  onBuildFromSource,
  defaultListStyle = 'cinematic',
  savedCtas = [],
  creatorHandle,
  testIdPrefix = 'ig-caption',
  compactInspector = false,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const displayHandle = (() => {
    const clean = String(creatorHandle || '').trim();
    if (!clean) return '@yourhandle';
    return clean.startsWith('@') ? clean : `@${clean}`;
  })();
  const [listStyle, setListStyle] = useState<CaptionListStyle>(defaultListStyle);
  useEffect(() => {
    setListStyle(defaultListStyle);
  }, [defaultListStyle]);
  const [showEmojiTray, setShowEmojiTray] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const flashNote = (msg: string) => {
    setStatusNote(msg);
    window.setTimeout(() => {
      setStatusNote((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  const defaultSavedCta =
    (savedCtas.find((c) => (c as { isDefault?: boolean }).isDefault) || savedCtas[0])?.text?.trim() ||
    undefined;

  const handleFormat = (overrideStyle?: CaptionListStyle) => {
    const activeStyle = overrideStyle ?? listStyle;
    const fallbackPoints = onBuildFromSource ? onBuildFromSource() : undefined;
    const formatted = formatCaptionForInstagram(value, {
      style: activeStyle,
      fallbackTitle: defaultHook,
      fallbackPoints,
      fallbackCta: defaultSavedCta,
    });
    if (formatted) {
      onChange(formatted);
      flashNote(
        activeStyle === 'numbered'
          ? 'Sorted as vertical steps'
          : activeStyle === 'minimal'
            ? 'Sorted as clean minimal points'
            : 'Sorted as vertical IG emoji list'
      );
    }
  };

  const handleFlipOrder = () => {
    const flipped = flipCaptionListOrder(value, listStyle);
    if (flipped && flipped !== value) {
      onChange(flipped);
      flashNote('Flipped list order');
    } else {
      flashNote('Format into points first to flip order');
    }
  };

  const handleBuildFromSource = () => {
    if (!onBuildFromSource) return;
    const points = onBuildFromSource();
    const formatted = formatCaptionForInstagram('', {
      style: listStyle,
      fallbackTitle: defaultHook || 'Content Breakdown',
      fallbackPoints: points,
      fallbackCta: defaultSavedCta,
    });
    if (formatted) {
      onChange(formatted);
      flashNote('Built paste-ready IG caption');
    }
  };

  const handleEmojiTap = (emoji: string) => {
    const el = textareaRef.current;
    const start = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? value.length) : value.length;
    const { nextText, nextCursor } = insertEmojiAtCursor(value, emoji, start, end);
    onChange(nextText);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleCopyForInstagram = async () => {
    const textToCopy = value.trim();
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      flashNote('Copy blocked — select text manually');
    }
  };

  const charCount = value.length;
  const previewLines = value.split('\n');
  const firstLine = previewLines[0] || '';
  const restLines = previewLines.slice(1).join('\n').trimStart();

  return (
    <div
      data-testid={`${testIdPrefix}-toolbar`}
      className="bg-[#0B1217] border border-white/[0.08] rounded-xl p-3 space-y-2.5"
    >
      {/* Row 1: Segmented Style Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`grid grid-cols-3 bg-[#090F13] border border-white/[0.08] rounded-lg p-0.5 gap-0.5 ${
            compactInspector ? 'w-full' : 'inline-grid'
          }`}
          role="group"
          aria-label={t('studio:captionToolbar.instagramListStyle')}
        >
          {STYLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`${testIdPrefix}-style-${opt.id}`}
              onClick={() => {
                setListStyle(opt.id);
                if (value.trim()) {
                  handleFormat(opt.id);
                }
              }}
              aria-pressed={listStyle === opt.id}
              className={`h-7 px-2 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                listStyle === opt.id
                  ? 'bg-[#18262E] text-[#F1F5F6] font-semibold'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {!compactInspector && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-copy-btn`}
            onClick={handleCopyForInstagram}
            disabled={!value.trim()}
            className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {t('studio:captionToolbar.copiedForIg')}
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                {t('studio:captionToolbar.copyForIg')}
              </>
            )}
          </button>
        )}
      </div>

      {/* Row 2: Tidy Secondary Action Row (uniform heights, clean flex-wrap) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid={`${testIdPrefix}-format-btn`}
          onClick={() => handleFormat()}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-semibold text-[#F1F5F6] bg-[#132028] hover:bg-[#192A34] border border-[#38bdf8]/45 hover:border-[#38bdf8] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          title={t('studio:captionToolbar.formatCaptionTopToBottomAs')}
        >
          <Wand2 className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" aria-hidden="true" />
          <span>{t('studio:captionToolbar.formatIgList')}</span>
        </button>

        {onBuildFromSource && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-build-source-btn`}
            onClick={handleBuildFromSource}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-medium text-[#7DE3ED] bg-[#0A191F] hover:bg-[#102730] border border-[#2BB3C0]/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            title={t('studio:captionToolbar.instantlyBuildAnInstagramReadyVertical')}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{sourceBuildLabel || t('studio:auto.buildFromBeats')}</span>
          </button>
        )}

        <button
          type="button"
          data-testid={`${testIdPrefix}-flip-btn`}
          onClick={handleFlipOrder}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-medium text-[#D6E1E7] bg-[#0D1418] hover:bg-[#152128] border border-white/[0.1] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          title={t('studio:captionToolbar.reverseTheVerticalListOrderWhile')}
        >
          <ArrowDownUp className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
          <span>{t('studio:captionToolbar.flipOrder')}</span>
        </button>

        <button
          type="button"
          data-testid={`${testIdPrefix}-preview-toggle`}
          onClick={() => setShowPreview((v) => !v)}
          aria-expanded={showPreview}
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
            showPreview
              ? 'bg-[#0B2228] text-[#7DE3ED] border-[#2BB3C0]/60'
              : 'bg-[#0D1418] text-[#A2B3BC] hover:text-[#F1F5F6] border-white/[0.1]'
          }`}
        >
          {showPreview ? (
            <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{t('studio:captionToolbar.igPreview')}</span>
        </button>

        <button
          type="button"
          data-testid={`${testIdPrefix}-emoji-toggle`}
          onClick={() => setShowEmojiTray((v) => !v)}
          aria-expanded={showEmojiTray}
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-[11px] font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
            showEmojiTray
              ? 'bg-[#1A252C] text-[#38bdf8] border-[#38bdf8]/60'
              : 'bg-[#0D1418] text-[#A2B3BC] hover:text-[#F1F5F6] border-white/[0.1]'
          }`}
        >
          <Smile className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('studio:captionToolbar.emojis')}</span>
        </button>
      </div>

      {/* Status + Character Budget Line */}
      {(statusNote || !compactInspector) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#7C919C]">
          <span className="inline-flex items-center gap-1.5">
            <ListOrdered className="w-3 h-3 text-[#38bdf8] shrink-0" aria-hidden="true" />
            {statusNote ? (
              <span className="text-[#34D399]">{statusNote}</span>
            ) : (
              <span>{t('studio:captionToolbar.pasteReadyVerticalIgFormatHook')}</span>
            )}
          </span>
          {!compactInspector && (
            <span className={`tabular-nums ${charCount > 2200 ? 'text-[#FCA5A5]' : 'text-[#7C919C]'}`}>
              {charCount}{' '}{t('studio:captionToolbar.n2200Chars')}
            </span>
          )}
        </div>
      )}

      {/* Saved Profile CTAs (1-click insert) */}
      {savedCtas.length > 0 && (
        <div
          data-testid={`${testIdPrefix}-saved-ctas`}
          className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#18252C]"
        >
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#7C919C]">
            {t('studio:captionToolbar.savedCtas')}
          </span>
          {savedCtas.slice(0, 6).map((cta) => (
            <button
              key={cta.id}
              type="button"
              onClick={() => {
                const trimmed = value.trimEnd();
                const next = trimmed ? `${trimmed}\n\n${cta.text}` : cta.text;
                onChange(next);
                flashNote(`Inserted CTA${cta.label ? ` (${cta.label})` : ''}`);
              }}
              title={cta.text}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0D1418] hover:bg-[#15242C] border border-[#24353F] hover:border-[#38bdf8]/50 text-[11px] text-[#D6E1E7] transition-colors cursor-pointer max-w-[220px] truncate"
            >
              <span className="truncate">{cta.label || cta.text}</span>
            </button>
          ))}
        </div>
      )}

      {/* Quick Creator Emoji Bar */}
      {showEmojiTray && (
        <div
          data-testid={`${testIdPrefix}-emoji-tray`}
          className="pt-2 border-t border-[#18252C] flex flex-wrap gap-1"
          aria-label={t('studio:captionToolbar.quickInsertCaptionEmojis')}
        >
          {CAPTION_QUICK_EMOJIS.map((item) => (
            <button
              key={item.emoji}
              type="button"
              onClick={() => handleEmojiTap(item.emoji)}
              title={t('studio:auto.insert', { v1: item.label, v2: item.emoji })}
              className="px-2 py-1 text-sm bg-[#0D1418] hover:bg-[#1A2830] border border-[#1E2E37] hover:border-[#38bdf8]/60 rounded transition-colors cursor-pointer"
            >
              {item.emoji}
            </button>
          ))}
        </div>
      )}

      {/* Mobile Instagram Caption Preview */}
      {showPreview && (
        <div
          data-testid={`${testIdPrefix}-ig-preview`}
          className="pt-2.5 border-t border-[#18252C]"
        >
          <div className="max-w-md bg-[#05080A] border border-[#24353F] rounded-lg p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#7C919C] border-b border-[#141F26] pb-2">
              <span className="text-[#F1F5F6] font-semibold font-sans text-xs">{displayHandle}</span>
              <span>{t('studio:captionToolbar.instagramMobileCaptionPreview')}</span>
            </div>
            {value.trim() ? (
              <div className="text-[13px] leading-relaxed text-[#E6EEF2] whitespace-pre-wrap break-words font-sans">
                <span className="font-semibold text-[#F1F5F6]">{displayHandle} </span>
                <span>{firstLine}</span>
                {restLines && (
                  <>
                    <span className="text-[#7C919C] text-[11px] font-mono ml-1.5">{t('studio:captionToolbar.moreFold')}</span>
                    <div className="mt-2 pt-2 border-t border-dashed border-[#1B2B34]">
                      {restLines}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#6B7F8A] italic">
                {t('studio:captionToolbar.writeOrClickBuildFromBeats')}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
