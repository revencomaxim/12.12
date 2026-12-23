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
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeMeta =
    supportedLanguages.find((item) => item.code === language) ?? supportedLanguages[0];

  useEffect(() => {
    if (!open) return;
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
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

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
          aria-label={t('language.selectorAria')}
          className={`absolute z-[160] w-48 rounded-xl border border-white/[0.12] bg-[#111215] p-1.5 shadow-[0_18px_48px_rgba(0,0,0,0.72)] ${
            align === 'left' ? 'left-0' : 'right-0'
          } ${direction === 'up' ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]'}`}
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
