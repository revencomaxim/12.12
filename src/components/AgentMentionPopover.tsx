import React from 'react';
import { motion } from 'motion/react';
import { Check, Loader2, Search } from 'lucide-react';
import { LAYER_CLASS } from '../utils/layerScale';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import { getLinkedAssetKey, type LinkedAgentAsset } from '../utils/ecosystemBus';
import {
  type WorkspaceSearchMatch,
  type WorkspaceSearchTypeFilter,
} from '../utils/rootNetworkUtils';
import { renderLinkedAssetTypeIcon } from './LinkedContextTray';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AgentMentionPopoverProps {
  query: string;
  activeType: WorkspaceSearchTypeFilter;
  onChangeType: (nextType: WorkspaceSearchTypeFilter) => void;
  matches: WorkspaceSearchMatch[];
  isLoading: boolean;
  highlightIndex: number;
  linkedAssets: LinkedAgentAsset[];
  onHoverIndex: (idx: number) => void;
  onSelectMatch: (match: WorkspaceSearchMatch) => void;
}

const FILTER_TAB_IDS: WorkspaceSearchTypeFilter[] = [
  'all',
  'reel',
  'template',
  'script',
  'hook',
  'timeline',
  'board',
];

/**
 * Floating live `@` autocomplete popover rendered right above the AI Agent prompt input.
 * Styled in #13181E with 1px solid #222B35, backdrop-blur-md, and crisp 160ms spring entrance.
 */
export const AgentMentionPopover: React.FC<AgentMentionPopoverProps> = ({
  query,
  activeType,
  onChangeType,
  matches,
  isLoading,
  highlightIndex,
  linkedAssets,
  onHoverIndex,
  onSelectMatch,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();

  const linkedKeys = new Set(
    linkedAssets.map((item) => getLinkedAssetKey(item.type, item.id))
  );

  return (
    <motion.div
      data-testid="agent-at-mention-popover"
      role="listbox"
      aria-label={t('agent.mention.listboxAria')}
      initial={{ opacity: 0, y: 6, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 460, damping: 32, duration: 0.16 }}
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute left-3 right-3 bottom-full mb-2 rounded-[10px] bg-[#13181E]/95 border border-[#222B35] backdrop-blur-md shadow-[0_14px_38px_rgba(0,0,0,0.65)] overflow-hidden ${LAYER_CLASS.DROPDOWN_POPOVER}`}
    >
      {/* Top Header + Keyboard Hint */}
      <div className="px-3 py-2 border-b border-[#222B35] flex items-center justify-between gap-2 text-[10.5px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Search className="w-3 h-3 text-[#8b5cf6] shrink-0" />
          <span className="font-mono uppercase tracking-wider text-[#C2CBD4] truncate">
            {query.trim()
              ? t('agent.mention.linkQueryHeader', { query: query.trim() })
              : t('agent.mention.linkAssetHeader')}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px] text-[#8D99A6] shrink-0">
          {isLoading && <Loader2 className="w-3 h-3 animate-spin text-[#8b5cf6]" />}
          <span>{t('agent.mention.keyboardHint')}</span>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div
        data-testid="agent-at-filter-bar"
        className="px-2 sm:px-2.5 py-1.5 border-b border-[#222B35] flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar bg-[#0B0E11]/55"
      >
        {FILTER_TAB_IDS.map((tabId) => {
          const isActive = activeType === tabId;
          return (
            <button
              key={tabId}
              type="button"
              data-testid={`agent-at-filter-${tabId}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChangeType(tabId)}
              className={`px-1.5 sm:px-2 py-0.5 rounded-[5px] text-[10px] sm:text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isActive
                  ? 'bg-[#123138] border border-[#8b5cf6]/60 text-[#F3F5F7]'
                  : 'border border-transparent text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-[#13181E]'
              }`}
            >
              {t(`agent.mention.filters.${tabId}`)}
            </button>
          );
        })}
      </div>

      {/* Results List (max 8 compact matches) */}
      <div className="max-h-[192px] sm:max-h-64 overflow-y-auto divide-y divide-[#222B35]/60">
        {matches.length === 0 ? (
          <div
            data-testid="agent-at-empty-state"
            className="px-3.5 py-5 text-center text-[11.5px] text-[#8D99A6]"
          >
            {isLoading
              ? t('agent.mention.searching')
              : query.trim()
                ? t('agent.mention.noMatchesQuery', { query: query.trim() })
                : t('agent.mention.noMatchesCategory')}
          </div>
        ) : (
          matches.map((match, idx) => {
            const isHighlighted = idx === highlightIndex % Math.max(1, matches.length);
            const isAlreadyLinked = linkedKeys.has(getLinkedAssetKey(match.type, match.id));
            const typeLabel = t(`agent.mention.types.${match.type}`);
            return (
              <button
                key={`${match.type}:${match.id}`}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                data-testid={`agent-at-result-${match.type}-${match.id}`}
                onMouseEnter={() => onHoverIndex(idx)}
                onMouseDown={(e) => {
                  // Prevent textarea blur before selection completes
                  e.preventDefault();
                }}
                onClick={() => onSelectMatch(match)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                  isHighlighted
                    ? 'bg-[#123138]/90 text-[#F3F5F7]'
                    : 'hover:bg-[#1A212A] text-[#D6DEE6]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {match.type === 'reel' && match.thumbnail_url ? (
                    <div className="w-7 h-9 rounded-[4px] overflow-hidden border border-[#222B35] bg-[#0B0E11] shrink-0 flex items-center justify-center">
                      <img
                        src={getProxiedImageUrl(match.thumbnail_url) || match.thumbnail_url}
                        alt={match.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    </div>
                  ) : (
                    <span className="w-7 h-7 rounded-[6px] bg-[#0B0E11] border border-[#222B35] flex items-center justify-center shrink-0">
                      {renderLinkedAssetTypeIcon(match.type, 'w-3.5 h-3.5')}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-[#F3F5F7] truncate">
                      {match.title}
                    </div>
                    <div className="text-[10.5px] text-[#8D99A6] truncate flex items-center gap-1.5 mt-0.5">
                      <span className="font-mono text-[9.5px] uppercase text-[#C2CBD4]">
                        {typeLabel}
                      </span>
                      {match.subtitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{match.subtitle}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-1.5">
                  {isAlreadyLinked ? (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#38B27A]">
                      <Check className="w-3 h-3" />
                      {t('agent.mention.linkedStatus')}
                    </span>
                  ) : isHighlighted ? (
                    <span className="font-mono text-[10px] text-[#8b5cf6]">{t('agent.mention.linkEnterHint')}</span>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </motion.div>
  );
};
