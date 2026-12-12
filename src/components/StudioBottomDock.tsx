import React from 'react';
import { ChevronDown, Maximize2, Minimize2 } from 'lucide-react';
import { StudioDockGroupMeta } from '../utils/studioDockUtils';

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
}: StudioBottomDockProps<TId>) {
  const activeItem = activeGroup ? items.find((item) => item.id === activeGroup) ?? null : null;

  return (
    <div
      data-testid={`${testIdPrefix}-container`}
      className={`shrink-0 flex flex-col bg-[#080E12] border-t border-[#1D2B34] shadow-[0_-12px_32px_rgba(0,0,0,0.45)] z-20 ${className}`}
    >
      {/* Expandable Compartment Tray — sits directly below live preview */}
      {activeItem && (
        <div
          data-testid={`${testIdPrefix}-tray`}
          data-active-group={activeItem.id}
          className="border-b border-[#19252D] bg-[#0B1217]/98 backdrop-blur-md flex flex-col"
        >
          {/* Compartment Tray Header */}
          <div className="px-3 sm:px-4 py-1.5 border-b border-[#162229] flex items-center justify-between gap-2 bg-[#0D151B]/90">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`flex items-center justify-center w-5 h-5 rounded shrink-0 ${
                  activeItem.accent === 'teal'
                    ? 'bg-[#2BB3C0]/15 text-[#2BB3C0]'
                    : 'bg-[#F28C28]/15 text-[#F28C28]'
                }`}
              >
                {activeItem.icon}
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F1F5F6] whitespace-nowrap shrink-0">
                {activeItem.label}
              </span>
              <span className="hidden sm:inline text-[11px] text-[#7D94A1] truncate">
                {traySubtitleOverride || activeItem.subtitle}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {trayHeaderActions}
              {allowTallToggle && onToggleTallTray && (
                <button
                  type="button"
                  onClick={onToggleTallTray}
                  title={isTallTray ? 'Compact compartment height' : 'Expand compartment height'}
                  className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded text-[#8CA0AC] hover:text-[#F1F5F6] hover:bg-[#142028] transition-colors cursor-pointer"
                >
                  {isTallTray ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
              <button
                type="button"
                data-testid={`${testIdPrefix}-collapse-btn`}
                onClick={onCollapse}
                title="Collapse tools to maximize live preview"
                aria-label="Collapse tool compartment"
                className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 rounded text-[11px] font-medium text-[#9BB0BC] hover:text-[#F1F5F6] hover:bg-[#142028] border border-transparent hover:border-[#243642] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Hide</span>
              </button>
            </div>
          </div>

          {/* Scrollable Compartment Body */}
          <div
            className={`px-3 sm:px-4 py-2 overflow-y-auto overscroll-contain transition-[max-height] duration-150 ${
              isTallTray
                ? 'max-h-[min(260px,42dvh)] sm:max-h-[330px] lg:max-h-[370px]'
                : 'max-h-[min(176px,32dvh)] sm:max-h-[225px] lg:max-h-[255px]'
            }`}
          >
            {children}
          </div>
        </div>
      )}

      {/* Bottom Categorized Tool Dock Bar (CapCut-style icon + single-line label) */}
      <div
        role="tablist"
        aria-label="Studio tool compartments"
        className="flex items-stretch overflow-x-auto no-scrollbar lg:justify-center px-1 sm:px-3 bg-[#070C10]"
      >
        {items.map((item) => {
          const isActive = item.id === activeGroup;
          const activeColor =
            item.accent === 'teal'
              ? 'text-[#2BB3C0] border-t-[#2BB3C0] bg-[#2BB3C0]/[0.08]'
              : 'text-[#F28C28] border-t-[#F28C28] bg-[#F28C28]/[0.08]';

          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`${testIdPrefix}-btn-${item.id}`}
              onClick={() => onSelectGroup(item.id)}
              title={`${item.label} — ${item.subtitle}`}
              className={`relative flex flex-col items-center justify-center gap-1 min-w-[58px] sm:min-w-[74px] min-h-[48px] sm:min-h-[54px] px-2 sm:px-2.5 py-1.5 sm:py-2 border-t-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? activeColor
                  : 'border-t-transparent text-[#8CA0AC] hover:text-[#E2EBEE] hover:bg-[#0E171D]'
              }`}
            >
              <span className="relative flex items-center justify-center">
                {item.icon}
                {item.hasActivityDot && (
                  <span
                    aria-hidden="true"
                    className={`absolute -top-1 -right-1.5 w-2 h-2 rounded-full ${
                      item.accent === 'teal' ? 'bg-[#2BB3C0]' : 'bg-[#F28C28]'
                    }`}
                  />
                )}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium tracking-[0.02em] leading-none whitespace-nowrap shrink-0">
                {item.label}
              </span>
              {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                <span
                  className={`absolute top-1.5 right-1.5 px-1 min-w-[16px] h-[15px] inline-flex items-center justify-center rounded font-mono text-[9px] font-semibold leading-none ${
                    isActive
                      ? item.accent === 'teal'
                        ? 'bg-[#2BB3C0] text-[#070B0E]'
                        : 'bg-[#F28C28] text-[#070B0E]'
                      : 'bg-[#16232B] text-[#9EB2BE]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
