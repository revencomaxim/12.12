import React from 'react';
import { Check, Link2 } from 'lucide-react';
import {
  getLinkedAssetKey,
  toggleAssetLinkToAgent,
  useLinkedAgentAssets,
  type LinkedAgentAsset,
} from '../utils/ecosystemBus';

interface LinkToAgentButtonProps {
  asset: LinkedAgentAsset;
  variant?: 'default' | 'compact' | 'icon';
  className?: string;
  testId?: string;
}

/**
 * Universal 0ms / 0-token "Link to Agent" pin toggle button.
 * Styled in Deep Petrol Teal (#123138) + Tungsten Amber (#E89D3C) active icon
 * to match the @revenco.film dark-room palette cleanly across every view.
 */
export const LinkToAgentButton: React.FC<LinkToAgentButtonProps> = ({
  asset,
  variant = 'default',
  className = '',
  testId,
}) => {
  const linkedAssets = useLinkedAgentAssets();
  const targetKey = getLinkedAssetKey(asset.type, asset.id);
  const isLinked = linkedAssets.some(
    (item) => getLinkedAssetKey(item.type, item.id) === targetKey
  );

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    toggleAssetLinkToAgent(asset);
  };

  if (variant === 'icon') {
    return (
      <button
        type="button"
        data-testid={testId || `link-agent-btn-${asset.type}-${asset.id}`}
        onClick={handleClick}
        aria-pressed={isLinked}
        aria-label={isLinked ? `Unlink ${asset.title} from AI Agent` : `Link ${asset.title} to AI Agent`}
        title={isLinked ? 'Linked to AI Agent (click to unlink)' : 'Link to AI Agent'}
        className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 md:w-7 md:h-7 md:rounded-[6px] md:border transition-colors duration-[120ms] cursor-pointer shrink-0 ${
          isLinked
            ? 'md:bg-[#123138] md:border-[#E89D3C]/70 text-[#E89D3C]'
            : 'md:bg-[#0B0E11]/85 md:border-[#222B35] text-[#D6DEE6] md:hover:border-[#E89D3C] md:hover:text-[#E89D3C]'
        } ${className}`}
      >
        <span
          className={`inline-flex items-center justify-center w-8 h-8 md:w-auto md:h-auto rounded-[8px] md:rounded-none border md:border-0 transition-colors duration-[120ms] ${
            isLinked
              ? 'bg-[#123138]/95 border-[#E89D3C]/70 md:bg-transparent'
              : 'bg-[#0B0E11]/85 border-[#222B35] md:bg-transparent'
          }`}
        >
          {isLinked ? (
            <Check className="w-3.5 h-3.5 text-[#38B27A]" />
          ) : (
            <Link2 className="w-3.5 h-3.5" />
          )}
        </span>
      </button>
    );
  }

  const sizeClass =
    variant === 'compact'
      ? 'px-2 h-7 text-[11px] gap-1 rounded-[6px]'
      : 'px-2.5 py-1.5 text-[12px] gap-1.5 rounded-[6px]';

  return (
    <button
      type="button"
      data-testid={testId || `link-agent-btn-${asset.type}-${asset.id}`}
      onClick={handleClick}
      aria-pressed={isLinked}
      aria-label={isLinked ? `Unlink ${asset.title} from AI Agent` : `Link ${asset.title} to AI Agent`}
      title={isLinked ? 'Linked to AI Agent (click to unlink)' : 'Link to AI Agent'}
      className={`inline-flex items-center font-medium border transition-colors duration-[120ms] cursor-pointer whitespace-nowrap shrink-0 ${sizeClass} ${
        isLinked
          ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7] hover:border-[#E89D3C]/70'
          : 'bg-[#0B0E11]/90 border-[#222B35] text-[#C2CBD4] hover:border-[#E89D3C]/70 hover:text-[#F3F5F7]'
      } ${className}`}
    >
      <Link2
        className={`w-3.5 h-3.5 shrink-0 ${
          isLinked ? 'text-[#E89D3C]' : 'text-[#8D99A6]'
        }`}
      />
      <span>{isLinked ? 'Linked' : 'Link'}</span>
      {isLinked && <Check className="w-3 h-3 text-[#38B27A] shrink-0" />}
    </button>
  );
};
