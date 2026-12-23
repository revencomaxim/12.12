import React from 'react';
import {
  Bookmark,
  CalendarClock,
  FileText,
  Film,
  LayoutGrid,
  LayoutTemplate,
  X,
} from 'lucide-react';
import {
  clearLinkedAssets,
  getLinkedAssetKey,
  unlinkAssetFromAgent,
  type LinkedAgentAsset,
  type LinkedAssetType,
} from '../utils/ecosystemBus';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface LinkedContextTrayProps {
  assets: LinkedAgentAsset[];
}

export function renderLinkedAssetTypeIcon(type: LinkedAssetType, className = 'w-3 h-3 shrink-0') {
  switch (type) {
    case 'reel':
      return <Film className={`${className} text-[#38bdf8]`} />;
    case 'template':
      return <LayoutTemplate className={`${className} text-[#38B27A]`} />;
    case 'script':
      return <FileText className={`${className} text-[#7DD3FC]`} />;
    case 'hook':
      return <Bookmark className={`${className} text-[#38bdf8]`} />;
    case 'timeline':
      return <CalendarClock className={`${className} text-[#38B27A]`} />;
    case 'board_item':
    default:
      return <LayoutGrid className={`${className} text-[#94A3B8]`} />;
  }
}

/**
 * Slim horizontal scrollable strip of removable Deep Petrol Teal (#123138) chips
 * rendered directly above the AI Agent prompt input whenever linkedAssets.length > 0.
 */
export const LinkedContextTray: React.FC<LinkedContextTrayProps> = ({ assets }) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();

  if (!assets || assets.length === 0) return null;

  return (
    <div
      data-testid="linked-context-tray"
      aria-label={t('agent.tray.trayAria')}
      className="flex items-center gap-1.5 pb-1.5 min-w-0 max-w-full"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0 py-0.5">
        {assets.map((asset) => {
          const key = getLinkedAssetKey(asset.type, asset.id);
          const typeShort = t(`agent.mention.types.${asset.type}`);
          return (
            <span
              key={key}
              data-testid={`linked-context-chip-${asset.type}-${asset.id}`}
              title={asset.subtitle ? `${asset.title} — ${asset.subtitle}` : asset.title}
              className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-[6px] bg-[#123138] border border-[#1D4D57] text-[11px] text-[#F3F5F7] shrink-0 max-w-[215px] transition-colors hover:border-[#38bdf8]/60"
            >
              {renderLinkedAssetTypeIcon(asset.type, 'w-3 h-3 shrink-0')}
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#8CC5CF] shrink-0">
                {typeShort}:
              </span>
              <span className="truncate font-medium text-[#F3F5F7]">{asset.title}</span>
              <button
                type="button"
                data-testid={`linked-context-remove-${asset.type}-${asset.id}`}
                onClick={() => unlinkAssetFromAgent(asset.type, asset.id)}
                aria-label={t('agent.tray.removeAria', { title: asset.title })}
                className="p-0.5 rounded hover:bg-[#0B0E11]/60 text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="linked-context-clear-btn"
        onClick={() => clearLinkedAssets()}
        className="text-[10.5px] font-mono text-[#8D99A6] hover:text-[#38bdf8] px-1.5 py-0.5 rounded hover:bg-[#13181E] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
      >
        {t('agent.tray.clearBtn')}
      </button>
    </div>
  );
};
