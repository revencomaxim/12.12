import React from 'react';
import { ArrowUpRight, CheckCircle2, Sparkles } from 'lucide-react';
import type { AgentActionReceiptItem } from '../utils/ecosystemBus';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AgentActionReceiptsCardProps {
  actions: AgentActionReceiptItem[];
  onOpenReceipt?: (receipt: AgentActionReceiptItem) => void;
}

export const AgentActionReceiptsCard: React.FC<AgentActionReceiptsCardProps> = ({
  actions,
  onOpenReceipt,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();

  if (!Array.isArray(actions) || actions.length === 0) return null;

  return (
    <div
      data-testid="agent-action-receipts-card"
      className="mt-3 rounded-[10px] bg-[#0B0E11] border border-[#222B35] p-3 space-y-2 min-w-0"
    >
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#222B35]/80">
        <span className="inline-flex items-center gap-1.5 font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
          <Sparkles className="w-3 h-3 text-[#8b5cf6]" />
          <span>{t('agent.receipts.header')}</span>
        </span>
        <span className="font-mono text-[10px] tabular-nums text-[#38B27A]">
          {t('agent.receipts.toolsCount', { count: actions.length })}
        </span>
      </div>

      <ul className="space-y-1.5 min-w-0">
        {actions.map((receipt, index) => {
          const hasDestination = Boolean(receipt.targetView || receipt.destination?.page);
          return (
          <li
            key={receipt.id || `${receipt.toolName || receipt.tool || 'tool'}-${index}`}
            data-testid={`agent-receipt-row-${index}`}
            className="flex flex-col gap-2 rounded-[7px] bg-[#13181E]/75 border border-[#222B35]/70 px-2.5 py-2 min-w-0"
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#38B27A] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] text-[#F3F5F7] break-words">
                      {receipt.label}
                    </span>
                    {receipt.cached && (
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-[#123138] border border-[#1D4D57] font-mono text-[9px] uppercase tracking-[0.04em] text-[#38B27A] shrink-0">
                        {t('agent.receipts.cachedBadge')}
                      </span>
                    )}
                  </div>
                  {receipt.detail && (
                    <p className="font-body text-[11px] leading-[15px] text-[#8D99A6] break-words">
                      {receipt.detail}
                    </p>
                  )}
                </div>
              </div>

              {hasDestination && onOpenReceipt && (
                <button
                  type="button"
                  data-testid={`agent-receipt-open-btn-${index}`}
                  onClick={() => onOpenReceipt(receipt)}
                  aria-label={t('agent.receipts.openAria', { label: receipt.label })}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[#222B35] bg-[#0B0E11] hover:border-[#8b5cf6] hover:text-[#8b5cf6] font-mono text-[10px] font-medium text-[#F3F5F7] transition-colors shrink-0 cursor-pointer"
                >
                  <span>{t('agent.receipts.openBtn')}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>

            {Array.isArray(receipt.foundReels) && receipt.foundReels.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pl-5 min-w-0">
                {receipt.foundReels.slice(0, 6).map((found) => {
                  const viewsLabel =
                    typeof found.views === 'number' && found.views > 0
                      ? found.views >= 1_000_000
                        ? `${(found.views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
                        : found.views >= 1_000
                          ? `${(found.views / 1_000).toFixed(1).replace(/\.0$/, '')}K`
                          : String(found.views)
                      : t('agent.receipts.reelFallback');
                  return (
                    <button
                      key={found.shortcode}
                      type="button"
                      onClick={() =>
                        onOpenReceipt?.({
                          ...receipt,
                          targetView: 'radar',
                          shortcode: found.shortcode,
                          searchQuery: undefined,
                        })
                      }
                      className="inline-flex items-center gap-1.5 max-w-full rounded-[6px] border border-[#222B35] bg-[#0B0E11] hover:border-[#8b5cf6] px-2 py-1 text-left transition-colors cursor-pointer"
                      title={found.title}
                    >
                      <span className="font-mono text-[10px] text-[#8b5cf6] shrink-0">
                        {viewsLabel}
                      </span>
                      <span className="font-body text-[11px] text-[#F3F5F7] truncate max-w-[140px]">
                        {found.title}
                      </span>
                      <span className="font-mono text-[10px] text-[#8D99A6] shrink-0">
                        {found.creator_handle}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </li>
          );
        })}
      </ul>
    </div>
  );
};
