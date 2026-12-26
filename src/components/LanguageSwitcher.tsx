import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useLanguage, type UiLanguage } from '../i18n/LanguageContext';

export interface LanguageSwitcherProps {
  variant?: 'pill' | 'compact' | 'menu-row';
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  testId?: string;
  className?: string;
  onLanguageSelected?: (lang: UiLanguage) => void;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'pill',
  align = 'right',
  direction = 'down',
  testId = 'language-switcher',
  className = '',
  onLanguageSelected,
}) => {
  const { language, setLanguage, supportedLanguages, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | undefined>(undefined);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeMeta =
    supportedLanguages.find((item) => item.code === language) ?? supportedLanguages[0];

  const updateMenuPosition = React.useCallback(() => {
    if (typeof window === 'undefined' || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const margin = 8;
    const menuWidth = Math.min(192, Math.max(160, window.innerWidth - margin * 2));
    const preferredLeft = align === 'left' ? rect.left : rect.right - menuWidth;
    const clampedLeft = Math.max(
      margin,
      Math.min(preferredLeft, window.innerWidth - menuWidth - margin)
    );
    const estHeight = 320;
    const openUp =
      direction === 'up' ||
      (rect.bottom + 8 + estHeight > window.innerHeight - margin &&
        rect.top - 8 - estHeight >= margin);
    const top = openUp
      ? Math.max(margin, rect.top - 8 - Math.min(estHeight, rect.top - margin))
      : Math.min(Math.max(margin, rect.bottom + 8), Math.max(margin, window.innerHeight - 160));
    setMenuStyle({
      position: 'fixed',
      left: `${Math.round(clampedLeft)}px`,
      width: `${Math.round(menuWidth)}px`,
      ...(openUp
        ? { bottom: `${Math.max(margin, Math.round(window.innerHeight - rect.top + 8))}px` }
        : { top: `${Math.round(top)}px` }),
    });
  }, [align, direction]);

  useEffect(() => {
    if (!open) return;
    updateMenuPosition();
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const handleReposition = () => updateMenuPosition();
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updateMenuPosition]);

  const handleSelect = async (nextCode: UiLanguage) => {
    setOpen(false);
    if (nextCode === language) {
      onLanguageSelected?.(nextCode);
      return;
    }
    setIsSwitching(true);
    try {
      await setLanguage(nextCode);
      onLanguageSelected?.(nextCode);
    } finally {
      setIsSwitching(false);
    }
  };

  if (variant === 'menu-row') {
    return (
      <div
        data-testid={testId}
        className={`rounded-xl border border-white/[0.08] bg-[#08090a]/80 p-2.5 mb-2 ${className}`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#d0d6e0]">
            <Globe className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
            <span>{t('language.label')}</span>
          </span>
          <span className="text-[10px] font-mono text-[#8a8f98]">{activeMeta.nativeName}</span>
        </div>
        <div
          role="radiogroup"
          aria-label={t('language.selectorAria')}
          className="grid grid-cols-4 gap-1"
        >
          {supportedLanguages.map((lang) => {
            const active = lang.code === language;
            return (
              <button
                key={lang.code}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`language-option-${lang.code}`}
                title={lang.nativeName}
                disabled={isSwitching}
                onClick={() => void handleSelect(lang.code)}
                className={`min-h-[36px] rounded-lg border text-[11px] font-mono font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                  active
                    ? 'bg-[#ffffff] border-[#ffffff] text-[#08090a]'
                    : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                }`}
              >
                {lang.shortBadge}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const isCompact = variant === 'compact';

  return (
    <div ref={containerRef} className={`relative inline-flex shrink-0 ${className}`}>
      <button
        type="button"
        data-testid={testId}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('language.selectorAria')}
        disabled={isSwitching}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-white/[0.12] bg-[#111215] text-[#f7f8f8] hover:border-white/[0.24] hover:bg-[#191a1f] transition-colors cursor-pointer whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-60 ${
          isCompact
            ? 'min-h-[44px] md:min-h-[36px] px-2.5 text-[11px] font-mono font-semibold'
            : 'min-h-[44px] md:min-h-[38px] px-3 text-xs font-mono font-semibold'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" aria-hidden="true" />
        <span>{activeMeta.shortBadge}</span>
        <ChevronDown
          className={`w-3 h-3 text-[#8a8f98] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          data-testid={`${testId}-menu`}
          aria-label={t('language.selectorAria')}
          style={menuStyle}
          className="z-[160] max-w-[calc(100vw-16px)] rounded-xl border border-white/[0.12] bg-[#111215] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.72)]"
        >
          {supportedLanguages.map((lang) => {
            const active = lang.code === language;
            return (
              <button
                key={lang.code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                data-testid={`language-option-${lang.code}`}
                onClick={() => void handleSelect(lang.code)}
                className={`w-full min-h-[44px] md:min-h-[36px] flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#191a1f] text-[#f7f8f8] font-semibold'
                    : 'text-[#d0d6e0] hover:bg-[#191a1f]/70 hover:text-[#f7f8f8]'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center w-6 text-[10px] font-mono text-[#8a8f98] shrink-0">
                    {lang.shortBadge}
                  </span>
                  <span className="truncate">{lang.nativeName}</span>
                </span>
                {active && (
                  <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
