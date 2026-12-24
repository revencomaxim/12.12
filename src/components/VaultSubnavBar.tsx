import React from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { Tag, X } from 'lucide-react';
import { ObsidianSelect } from './ObsidianSelect';
import type { VaultCategoryOption } from '../utils/vaultSubnavFilterUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface VaultSubnavTabItem {
  id: 'blueprints' | 'hooks' | 'docs';
  label: string;
}

interface VaultSubnavBarProps {
  activeMode: 'blueprints' | 'hooks' | 'docs' | 'analyzer' | 'dm-inbox';
  tabs: readonly VaultSubnavTabItem[];
  onSelectMode: (mode: 'blueprints' | 'hooks' | 'docs') => void;
  categoryFilter: string;
  categoryOptions: VaultCategoryOption[];
  onChangeCategoryFilter: (nextCategory: string) => void;
}

export const VaultSubnavBar: React.FC<VaultSubnavBarProps> = ({
  activeMode,
  tabs,
  onSelectMode,
  categoryFilter,
  categoryOptions,
  onChangeCategoryFilter,
}) => {
  useRequireNamespace('explore');
  const { t } = useLanguage();
  const isFiltered = categoryFilter !== 'All';

  return (
    <div className="w-full shrink-0">
      {/* Quick-filter dropdown for category tags right above the subnav bar */}
      <div
        data-testid="vault-subnav-quick-filter-bar"
        className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-1 flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#8C9AA6] whitespace-nowrap shrink-0">
            <Tag className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>{t('explore:vaultSubnav.categoryTag')}</span>
          </span>
          <div className="w-48 sm:w-56 min-w-0">
            <ObsidianSelect
              size="sm"
              data-testid="vault-subnav-category-filter"
              ariaLabel={t('explore:auto.quickFilterByCategoryTag')}
              value={categoryFilter}
              onChange={onChangeCategoryFilter}
              options={categoryOptions.map((opt) => ({
                value: opt.value,
                label:
                  opt.value === 'All'
                    ? typeof opt.count === 'number' && opt.count > 0
                      ? t('explore:auto.allCategoriesCount', { v1: opt.count })
                      : t('explore:auto.allCategoriesPlain')
                    : opt.label,
              }))}
            />
          </div>
          {isFiltered && (
            <button
              type="button"
              data-testid="vault-subnav-category-reset"
              onClick={() => onChangeCategoryFilter('All')}
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-md bg-[#11161C] hover:bg-[#19212A] border border-white/[0.1] text-[11px] font-medium text-[#38bdf8] hover:text-[#7dd3fc] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="w-3 h-3" aria-hidden="true" />
              <span>{t('explore:vaultSubnav.clear')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Subnav bar with smooth Framer Motion layout indicator underline */}
      <LayoutGroup id="vault-blueprints-subnav">
        <div
          role="tablist"
          aria-label={t('explore:vaultSubnav.libraryBlueprintsViews')}
          className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0"
        >
          {tabs.map((item) => {
            const active = activeMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`vault-submode-${item.id}`}
                onClick={() => onSelectMode(item.id)}
                className={`relative min-h-[44px] md:min-h-[38px] px-3.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-sky-500/12 border-sky-500/35 text-sky-200 font-semibold'
                    : 'bg-[#111419] border-white/[0.08] text-[#A1A1AA] hover:text-[#F8FAFC] hover:border-white/[0.15]'
                }`}
              >
                <span className="relative z-10">{item.label}</span>
                {active && (
                  <motion.span
                    layoutId="vault-blueprints-active-underline"
                    data-testid="vault-submode-active-underline"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="pointer-events-none absolute left-2.5 right-2.5 -bottom-[1px] h-[2px] rounded-full bg-[#38bdf8]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
};
