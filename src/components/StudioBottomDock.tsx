import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import { StudioDockGroupMeta } from '../utils/studioDockUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface StudioDockItem<TId extends string = string> extends StudioDockGroupMeta<TId> {
  icon: React.ReactNode;
  badge?: string | number | null;
  hasActivityDot?: boolean;
}

interface StudioBottomDockProps<TId extends string> {
  items: readonly StudioDockItem<TId>[];
  activeGroup: TId | null;
  onSelectGroup: (id: TId) => void;
  onCollapse: () => void;
  /** Optional right-aligned contextual actions in the open compartment header */
  trayHeaderActions?: React.ReactNode;
  /** Optional subtitle override for the currently open compartment */
  traySubtitleOverride?: string;
  /** Content of the currently open compartment */
  children?: React.ReactNode;
  /** Optional className for outer wrapper */
  className?: string;
  /** Optional testid prefix */
  testIdPrefix?: string;
  /** Allow toggling tall/compact tray height on desktop */
  allowTallToggle?: boolean;
  isTallTray?: boolean;
  onToggleTallTray?: () => void;
  /**
   * Visual presentation on desktop (>= 768px):
   * - `'bar'` (default): full-width docked strip
   * - `'floating-pill'`: centered floating Obsidian glass pill matching the left floating dock (mobile `< 768px` keeps standard bar)
   */
  variant?: 'bar' | 'floating-pill';
  /**
   * Desktop positioning when `variant === 'floating-pill'`:
   * - `'fixed'` (default): viewport-fixed overlay at bottom center
   * - `'contained'`: centered inline-flex column inside full-viewport canvas (respects left dock & right AI Agent drawer seamlessly)
   */
  floatingMode?: 'fixed' | 'contained';
}

export function StudioBottomDock<TId extends string>({
  items,
  activeGroup,
  onSelectGroup,
  onCollapse,
  trayHeaderActions,
  traySubtitleOverride,
  children,
  className = '',
  testIdPrefix = 'studio-dock',
  allowTallToggle = true,
  isTallTray = false,
  onToggleTallTray,
  variant = 'bar',
  floatingMode = 'fixed',
}: StudioBottomDockProps<TId>) {
  useRequireNamespace('workspace');
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const localizeDockField = (
    itemId: string,
    field: 'label' | 'subtitle',
    fallback: string
  ): string => {
    const cleanPrefix = testIdPrefix.replace(/[^a-zA-Z0-9_-]/g, '');
    const specificKey = `visual:studioDock.${cleanPrefix}.${itemId}.${field}`;
    const specific = t(specificKey);
    if (specific !== specificKey && specific !== `${cleanPrefix}.${itemId}.${field}`) {
      return specific;
    }
    const genericKey = `visual:studioDock.shared.${itemId}.${field}`;
    const generic = t(genericKey);
    if (generic !== genericKey && generic !== `shared.${itemId}.${field}`) {
      return generic;
    }
    return fallback;
  };
  const activeItem = activeGroup ? items.find((item) => item.id === activeGroup) ?? null : null;
  const isFloatingPill = variant === 'floating-pill';
  const isContainedFloating = isFloatingPill && floatingMode === 'contained';
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = tablistRef.current;
    if (!el) return;
    const updateCue = () => {
      setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    };
    updateCue();
    el.addEventListener('scroll', updateCue, { passive: true });
    window.addEventListener('resize', updateCue);
    return () => {
      el.removeEventListener('scroll', updateCue);
      window.removeEventListener('resize', updateCue);
    };
  }, [items.length]);

  return (
    <div
      data-testid={`${testIdPrefix}-container`}
      data-dock-variant={variant}
      className={
        isContainedFloating
          ? `shrink-0 w-full max-w-full flex flex-col bg-[#080E12] border-t border-[#1D2B34] shadow-[0_-12px_32px_rgba(0,0,0,0.45)] z-20 md:bg-transparent md:border-t-0 md:shadow-none md:items-center md:px-2 xl:px-4 md:pt-1 md:pb-4 md:z-30 ${className}`
          : isFloatingPill
            ? `shrink-0 flex flex-col bg-[#080E12] border-t border-[#1D2B34] shadow-[0_-12px_32px_rgba(0,0,0,0.45)] z-20 md:fixed md:bottom-4 md:left-1/2 md:-translate-x-1/2 md:z-30 md:bg-transparent md:border-t-0 md:shadow-none md:items-center md:pointer-events-none md:max-w-[min(92vw,960px)] ${className}`
            : `shrink-0 flex flex-col bg-[#080E12] border-t border-[#1D2B34] shadow-[0_-12px_32px_rgba(0,0,0,0.45)] z-20 ${className}`
      }
    >
      {/* Expandable Compartment Tray — sits directly above bar (or floats cleanly 12px above pill on desktop) */}
      {activeItem && (
        <div
          data-testid={`${testIdPrefix}-tray`}
          data-active-group={activeItem.id}
          className={
            isContainedFloating
              ? 'border-b border-[#19252D] bg-[#0B1217]/98 flex flex-col md:w-[calc(100%-2rem)] md:max-w-5xl md:mx-auto md:mb-3 md:rounded-3xl md:border md:border-white/[0.09] md:bg-[#0D1016]/92 md:backdrop-blur-2xl md:shadow-[0_20px_60px_rgba(0,0,0,0.72)] md:overflow-hidden'
              : isFloatingPill
                ? 'border-b border-[#19252D] bg-[#0B1217]/98 flex flex-col md:pointer-events-auto md:w-[min(90vw,920px)] md:mb-3 md:rounded-3xl md:border md:border-white/[0.09] md:bg-[#0D1016]/92 md:backdrop-blur-2xl md:shadow-[0_20px_60px_rgba(0,0,0,0.72)] md:overflow-hidden'
                : 'border-b border-[#19252D] bg-[#0B1217]/98 flex flex-col'
          }
        >
          {/* Mobile Sheet Handle (< 640px, consistent with Wave 1 MobileSheet) */}
          <div
            aria-hidden="true"
            className="sm:hidden flex justify-center pt-1.5 pb-0.5 bg-[#0D151B]/95"
          >
            <span className="w-9 h-1 rounded-full bg-white/20" />
          </div>

          {/* Compartment Tray Header */}
          <div
            className={
              isFloatingPill
                ? 'px-3 sm:px-4 py-1.5 md:px-5 md:py-2.5 border-b border-[#162229] md:border-white/[0.08] flex items-center justify-between gap-2 bg-[#0D151B]/95 md:bg-white/[0.02]'
                : 'px-3 sm:px-4 py-1.5 border-b border-[#162229] flex items-center justify-between gap-2 bg-[#0D151B]/95'
            }
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex items-center justify-center w-6 h-6 sm:w-5 sm:h-5 rounded-md shrink-0 bg-[#191a1f] text-[#f7f8f8] border border-white/10">
                {activeItem.icon}
              </span>
              <div className="min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F1F5F6] whitespace-nowrap shrink-0">
                  {localizeDockField(activeItem.id, 'label', activeItem.label)}
                </span>
                {(traySubtitleOverride || activeItem.subtitle) && (
                  <span
                    data-testid={`${testIdPrefix}-tray-subtitle`}
                    className="text-[11px] text-[#7D94A1] md:text-[#9CA3AF] truncate"
                  >
                    {traySubtitleOverride ||
                      localizeDockField(activeItem.id, 'subtitle', activeItem.subtitle)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {trayHeaderActions}
              {allowTallToggle && onToggleTallTray && (
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-tall-toggle-btn`}
                  onClick={onToggleTallTray}
                  title={isTallTray ? t('workspace:auto.compactCompartmentHeight') : t('workspace:auto.expandCompartmentHeight')}
                  aria-label={isTallTray ? t('workspace:auto.compactCompartmentHeight') : t('workspace:auto.expandCompartmentHeight')}
                  aria-pressed={isTallTray}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-7 sm:h-7 rounded-lg text-[#8CA0AC] hover:text-[#F1F5F6] hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  {isTallTray ? (
                    <Minimize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  ) : (
                    <Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                data-testid={`${testIdPrefix}-collapse-btn`}
                onClick={onCollapse}
                title={t('workspace:bottomDock.collapseToolsToMaximizeLive')}
                aria-label={t('workspace:bottomDock.collapseToolCompartment')}
                className="inline-flex items-center justify-center gap-1 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:h-7 px-2.5 rounded-lg text-[11px] font-medium text-[#9BB0BC] hover:text-[#F1F5F6] hover:bg-white/[0.06] border border-transparent hover:border-white/[0.10] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline">{t('workspace:bottomDock.hide')}</span>
              </button>
            </div>
          </div>

          {/* Scrollable Compartment Body */}
          <div
            className={`px-3 sm:px-4 md:px-5 py-2.5 md:py-3 overflow-y-auto overscroll-contain transition-[max-height] duration-150 ${
              isTallTray
                ? 'max-h-[min(320px,48dvh)] sm:max-h-[330px] lg:max-h-[370px]'
                : 'max-h-[min(176px,32dvh)] sm:max-h-[225px] lg:max-h-[250px]'
            }`}
          >
            {children}
          </div>
        </div>
      )}

      {/* Bottom Categorized Tool Dock (standard bar on mobile & default; floating Obsidian glass pill on desktop when variant="floating-pill") */}
      <div className="relative w-full md:w-auto flex md:justify-center">
        <div
          ref={tablistRef}
          role="tablist"
          aria-label={t('workspace:bottomDock.studioToolCompartments')}
          className={
            isFloatingPill
              ? 'w-full md:w-auto flex items-stretch overflow-x-auto no-scrollbar lg:justify-center pl-1 pr-8 md:px-1.5 xl:px-2 bg-[#08090a] md:pointer-events-auto md:inline-flex md:items-center md:justify-start md:gap-0.5 xl:gap-1 md:max-w-full md:py-1.5 md:rounded-2xl md:bg-[#111215]/95 md:backdrop-blur-xl md:border md:border-[#191a1f] md:shadow-[0_16px_48px_rgba(0,0,0,0.65)]'
              : 'w-full flex items-stretch overflow-x-auto no-scrollbar lg:justify-center pl-1 pr-8 sm:px-3 bg-[#08090a]'
          }
        >
          {items.map((item) => {
            const isActive = item.id === activeGroup;
            const activeColor = 'text-[#f7f8f8] border-t-[#ffffff] bg-[#191a1f]';

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`${testIdPrefix}-btn-${item.id}`}
                onClick={() => onSelectGroup(item.id)}
                title={`${localizeDockField(item.id, 'label', item.label)} — ${localizeDockField(item.id, 'subtitle', item.subtitle)}`}
                className={
                  isFloatingPill
                    ? `relative flex flex-col md:flex-row items-center justify-center gap-1 md:gap-1 xl:gap-1.5 min-w-[58px] sm:min-w-[74px] md:min-w-0 min-h-[48px] sm:min-h-[54px] md:min-h-[36px] px-2 sm:px-2.5 md:px-2 lg:px-2.5 xl:px-3.5 py-1.5 sm:py-2 md:py-1.5 border-t-2 md:border-t md:border md:rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? `${activeColor} md:bg-[#191a1f] md:border-white/[0.16] md:text-[#f7f8f8]`
                          : 'border-t-transparent md:border-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#191a1f] md:hover:bg-white/[0.05] md:hover:border-white/[0.09]'
                      }`
                    : `relative flex flex-col items-center justify-center gap-1 min-w-[58px] sm:min-w-[74px] min-h-[48px] sm:min-h-[54px] px-2 sm:px-2.5 py-1.5 sm:py-2 border-t-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? activeColor
                          : 'border-t-transparent text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-[#111215]'
                      }`
                }
              >
                <span className="relative flex items-center justify-center shrink-0">
                  {item.icon}
                  {item.hasActivityDot && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-[#ffffff]"
                    />
                  )}
                </span>
                <span className="text-[10px] sm:text-[11px] md:text-[11px] xl:text-xs font-medium tracking-[0.02em] leading-none whitespace-nowrap shrink-0">
                  {localizeDockField(item.id, 'label', item.label)}
                </span>
                {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                  <span
                    className={
                      isFloatingPill
                        ? `absolute top-1.5 right-1.5 md:static md:ml-0.5 px-1.5 min-w-[16px] h-[16px] inline-flex items-center justify-center rounded-md font-mono text-[10px] font-semibold leading-none ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a]'
                              : 'bg-white/[0.08] text-zinc-300'
                          }`
                        : `absolute top-1.5 right-1.5 px-1 min-w-[16px] h-[15px] inline-flex items-center justify-center rounded font-mono text-[9px] font-semibold leading-none ${
                            isActive
                              ? 'bg-[#ffffff] text-[#08090a]'
                              : 'bg-[#191a1f] text-[#d0d6e0]'
                          }`
                    }
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Mobile right-edge fade + chevron scroll cue when compartments overflow horizontally */}
        {canScrollRight && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-scroll-right-cue`}
            aria-label={t('workspace:bottomDock.studioToolCompartments')}
            onClick={() => {
              tablistRef.current?.scrollBy({ left: 160, behavior: 'smooth' });
            }}
            className="md:hidden absolute right-0 top-0 bottom-0 w-9 flex items-center justify-end pr-1.5 bg-gradient-to-l from-[#08090a] via-[#08090a]/90 to-transparent text-[#d0d6e0] hover:text-[#ffffff] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
