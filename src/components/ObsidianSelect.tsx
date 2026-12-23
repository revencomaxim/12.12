import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  computeObsidianSelectPosition,
  getNextEnabledOptionIndex,
  partitionObsidianSelectOptions,
  type ObsidianSelectCoords,
  type ObsidianSelectOption,
} from '../utils/obsidianSelectUtils';

export type { ObsidianSelectOption };

export interface ObsidianSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ObsidianSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  menuClassName?: string;
  ariaLabel?: string;
  id?: string;
  title?: string;
  'data-testid'?: string;
}

export const ObsidianSelect: React.FC<ObsidianSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select option...',
  disabled = false,
  size = 'md',
  className = '',
  menuClassName = '',
  ariaLabel,
  id,
  title,
  'data-testid': dataTestId,
}) => {
  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<ObsidianSelectCoords | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value]
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const groups = useMemo(() => partitionObsidianSelectOptions(options), [options]);

  const updateCoords = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;
    const rect = triggerEl.getBoundingClientRect();
    setCoords(
      computeObsidianSelectPosition(rect, window.innerWidth, window.innerHeight)
    );
  }, []);

  const closeMenu = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    if (restoreFocus && typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  const openMenu = useCallback(() => {
    if (disabled || options.length === 0) return;
    updateCoords();
    const initialIndex =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : options.findIndex((o) => !o.disabled);
    setHighlightedIndex(initialIndex);
    setIsOpen(true);
  }, [disabled, options, selectedIndex, updateCoords]);

  const handleSelectOption = useCallback(
    (opt: ObsidianSelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [onChange, closeMenu]
  );

  useLayoutEffect(() => {
    if (!isOpen) return;
    updateCoords();
  }, [isOpen, options.length, updateCoords]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const targetBtn = optionRefs.current.get(highlightedIndex);
    if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
      targetBtn.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, highlightedIndex]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    const onResize = () => {
      setIsOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu(true);
        return;
      }
      if (e.key === 'Tab') {
        setIsOpen(false);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => getNextEnabledOptionIndex(options, prev, 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setHighlightedIndex((prev) => getNextEnabledOptionIndex(options, prev, -1));
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        const first = options.findIndex((o) => !o.disabled);
        if (first >= 0) setHighlightedIndex(first);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        for (let i = options.length - 1; i >= 0; i--) {
          if (!options[i]?.disabled) {
            setHighlightedIndex(i);
            break;
          }
        }
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const opt = highlightedIndex >= 0 ? options[highlightedIndex] : undefined;
        if (opt && !opt.disabled) {
          handleSelectOption(opt);
        }
      }
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen, options, highlightedIndex, closeMenu, handleSelectOption]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isOpen || disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    }
  };

  const sizeClasses =
    size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm';

  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  const menuPortal =
    isOpen && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            data-obsidian-select-menu="true"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: coords.left,
              ...(coords.top !== undefined ? { top: coords.top } : {}),
              ...(coords.bottom !== undefined ? { bottom: coords.bottom } : {}),
              minWidth: coords.minWidth,
              maxWidth: coords.maxWidth,
              maxHeight: coords.maxHeight,
              zIndex: 110,
            }}
            className={`overflow-y-auto overscroll-contain rounded-xl bg-[#0D1016]/96 backdrop-blur-2xl border border-white/[0.10] shadow-[0_18px_48px_rgba(0,0,0,0.72)] p-1 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.16)_transparent] ${menuClassName}`}
          >
            {groups.map((grp, grpIdx) => (
              <div key={`${grp.groupLabel ?? '__ungrouped__'}-${grpIdx}`}>
                {grp.groupLabel && (
                  <div
                    className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500 select-none ${
                      grpIdx > 0 ? 'mt-1 pt-1.5 border-t border-white/[0.06]' : ''
                    }`}
                  >
                    {grp.groupLabel}
                  </div>
                )}
                {grp.items.map(({ option, flatIndex }) => {
                  const isSelected = option.value === value;
                  const isHighlighted = highlightedIndex === flatIndex;
                  return (
                    <button
                      key={`${option.value}-${flatIndex}`}
                      ref={(el) => {
                        if (el) optionRefs.current.set(flatIndex, el);
                        else optionRefs.current.delete(flatIndex);
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={option.disabled || undefined}
                      disabled={option.disabled}
                      onMouseEnter={() => {
                        if (!option.disabled) setHighlightedIndex(flatIndex);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectOption(option);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                        option.disabled
                          ? 'opacity-40 cursor-not-allowed text-zinc-500'
                          : isSelected
                            ? 'bg-[#38bdf8]/15 text-[#38bdf8] font-medium cursor-pointer'
                            : isHighlighted
                              ? 'bg-white/[0.06] text-white cursor-pointer'
                              : 'text-zinc-200 hover:bg-white/[0.06] hover:text-white cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{option.label}</div>
                        {option.sublabel && (
                          <div className="truncate text-[10px] text-zinc-400">
                            {option.sublabel}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 shrink-0 text-[#38bdf8]" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={ariaLabel}
        data-testid={dataTestId}
        disabled={disabled}
        title={title || displayLabel}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (isOpen) closeMenu(false);
          else openMenu();
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full min-w-0 flex items-center justify-between gap-2 rounded-xl bg-[#090C11]/90 text-left text-zinc-100 border border-white/[0.09] hover:border-white/[0.16] focus:outline-none focus-visible:border-[#22D3EE]/55 focus-visible:ring-2 focus-visible:ring-[#22D3EE]/15 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors ${sizeClasses} ${className}`}
      >
        <span
          className={`min-w-0 flex-1 truncate ${
            selectedOption ? 'text-zinc-100' : 'text-zinc-500'
          }`}
        >
          {displayLabel}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-zinc-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-zinc-200' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {menuPortal}
    </>
  );
};
