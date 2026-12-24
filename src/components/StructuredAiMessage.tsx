import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, Quote } from 'lucide-react';
import {
  parseStructuredAiReply,
  StructuredAiBlock,
  StructuredAiSection,
} from '../utils/aiBoardUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StructuredAiMessageProps {
  text: string;
  compact?: boolean;
}

const STUDIO_ACCENT = '#38bdf8';

function formatDomainBadge(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    if (host.includes('instagram.com')) return 'Instagram Reel';
    if (host.includes('youtube.com') || host.includes('youtu.be')) {
      return u.pathname.includes('/shorts/') ? 'YouTube Short' : 'YouTube Video';
    }
    if (host.includes('tiktok.com')) return 'TikTok Video';
    return host.slice(0, 24);
  } catch {
    return 'Open Link';
  }
}

/**
 * Renders inline markdown tokens (**bold**, *italic*, `code`, [label](url), and bare https:// URLs)
 * in a restrained luxury monochrome palette without exposing raw markdown or overflowing URLs.
 */
function renderInlineTokens(rawText: string): React.ReactNode {
  if (!rawText) return null;

  const tokenRegex =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s)>]+)|(`([^`]+)`)|(\*\*([^*]+)\*\*)|(\*([^*\n]+)\*)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = tokenRegex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(rawText.slice(lastIndex, match.index));
    }

    const k = `tok-${keyCounter++}`;
    if (match[1]) {
      const label = match[2];
      const href = match[3].replace(/[.,;!?]+$/, '');
      nodes.push(
        <a
          key={k}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded border border-white/[0.10] bg-white/[0.04] text-[#E5E7EB] text-[11px] font-medium hover:border-[#38bdf8]/50 hover:text-white transition-colors max-w-full"
        >
          <span className="truncate max-w-[180px]">{label}</span>
          <ExternalLink className="w-2.5 h-2.5 shrink-0 text-zinc-400" />
        </a>
      );
    } else if (match[4]) {
      const href = match[4].replace(/[.,;!?)]+$/, '');
      const label = formatDomainBadge(href);
      nodes.push(
        <a
          key={k}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded border border-white/[0.10] bg-white/[0.04] text-zinc-300 text-[11px] font-medium hover:border-white/[0.22] hover:text-white transition-colors"
        >
          <span>{label}</span>
          <ExternalLink className="w-2.5 h-2.5 shrink-0 text-zinc-400" />
        </a>
      );
    } else if (match[5]) {
      nodes.push(
        <code
          key={k}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono text-[11px] text-zinc-200 break-all"
        >
          {match[6]}
        </code>
      );
    } else if (match[7]) {
      nodes.push(
        <strong key={k} className="font-semibold text-[#F8FAFC]">
          {match[8]}
        </strong>
      );
    } else if (match[9]) {
      nodes.push(
        <em key={k} className="italic text-zinc-200">
          {match[10]}
        </em>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < rawText.length) {
    nodes.push(rawText.slice(lastIndex));
  }

  return nodes;
}

const BlockRenderer: React.FC<{
  block: StructuredAiBlock;
}> = ({ block }) => {
  const { t } = useLanguage();
  const [copiedQuote, setCopiedQuote] = useState(false);

  if (block.kind === 'paragraph') {
    if (block.label) {
      return (
        <div className="rounded-lg border border-white/[0.07] bg-[#0B0C0E]/70 px-3 py-2 space-y-1 min-w-0">
          <div className="text-[10px] font-mono font-medium uppercase tracking-wider text-zinc-400">
            {block.label}
          </div>
          {block.text && (
            <div className="text-[12.5px] leading-relaxed text-[#E5E7EB] break-words">
              {renderInlineTokens(block.text)}
            </div>
          )}
        </div>
      );
    }
    return (
      <p className="text-[13px] leading-relaxed text-[#E5E7EB] break-words">
        {renderInlineTokens(block.text)}
      </p>
    );
  }

  if (block.kind === 'quote') {
    return (
      <div className="rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-3 py-2.5 flex items-start justify-between gap-2 min-w-0">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <Quote
            className="w-3.5 h-3.5 mt-0.5 shrink-0"
            style={{ color: STUDIO_ACCENT }}
          />
          <div className="text-[12.5px] font-medium leading-snug text-[#F3F4F6] break-words min-w-0">
            {renderInlineTokens(block.text)}
          </div>
        </div>
        <button
          type="button"
          title={t('board:structuredMessage.copyLine')}
          onClick={() => {
            navigator.clipboard?.writeText(block.text).catch(() => {});
            setCopiedQuote(true);
            setTimeout(() => setCopiedQuote(false), 1400);
          }}
          className="p-1 rounded hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100 shrink-0 cursor-pointer transition-colors"
        >
          {copiedQuote ? (
            <Check className="w-3 h-3" style={{ color: STUDIO_ACCENT }} />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>
    );
  }

  if (block.kind === 'code') {
    return (
      <pre className="rounded-lg border border-white/[0.08] bg-[#090A0C] p-2.5 text-[11px] font-mono overflow-x-auto leading-relaxed text-zinc-200 max-w-full">
        {block.code}
      </pre>
    );
  }

  if (block.kind === 'bullets') {
    return (
      <ul className="space-y-1.5 min-w-0">
        {block.items.map((item, idx) => (
          <li
            key={idx}
            className={`rounded-lg border border-white/[0.06] bg-[#0B0C0E]/65 px-2.5 py-2 transition-colors min-w-0 ${
              item.indent > 0 ? 'ml-3' : ''
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {item.indexBadge ? (
                <span className="w-4 h-4 rounded text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5 bg-white/[0.06] text-zinc-300">
                  {item.indexBadge}
                </span>
              ) : (
                <span className="w-1 h-1 rounded-full shrink-0 mt-2 bg-zinc-500" />
              )}
              <div className="min-w-0 flex-1 space-y-0.5">
                {item.label && (
                  <div className="text-[10.5px] font-mono font-medium uppercase tracking-wider text-zinc-400 break-words">
                    {item.label}
                  </div>
                )}
                {item.body && (
                  <div className="text-[12.5px] leading-relaxed text-[#E5E7EB] break-words">
                    {renderInlineTokens(item.body)}
                  </div>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return null;
};

const SectionCard: React.FC<{
  section: StructuredAiSection;
  index: number;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}> = ({ section, index, isCollapsed, onToggleCollapse }) => {
  const { t } = useLanguage();
  const [copiedSec, setCopiedSec] = useState(false);

  const handleCopySection = (e: React.MouseEvent) => {
    e.stopPropagation();
    const lines: string[] = [
      `${section.badge ? `${section.badge} — ` : ''}${section.title}`,
    ];
    for (const blk of section.blocks) {
      if (blk.kind === 'paragraph') {
        lines.push(blk.label ? `${blk.label}: ${blk.text}` : blk.text);
      } else if (blk.kind === 'quote') {
        lines.push(`"${blk.text}"`);
      } else if (blk.kind === 'bullets') {
        for (const b of blk.items) {
          lines.push(`• ${b.label ? `${b.label}: ` : ''}${b.body}`);
        }
      } else if (blk.kind === 'code') {
        lines.push(blk.code);
      }
    }
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {});
    setCopiedSec(true);
    setTimeout(() => setCopiedSec(false), 1400);
  };

  return (
    <div
      data-testid={`structured-ai-section-${index + 1}`}
      className="rounded-xl border border-white/[0.08] bg-[#121417] overflow-hidden transition-colors hover:border-white/[0.13] min-w-0"
    >
      {/* Clean Monochrome Accordion Header */}
      <div
        onClick={onToggleCollapse}
        className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer select-none min-w-0 ${
          isCollapsed ? '' : 'border-b border-white/[0.06]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
          )}
          <span className="text-[10px] font-mono font-medium uppercase tracking-wider text-zinc-500 shrink-0 tabular-nums">
            {section.badge || String(index + 1).padStart(2, '0')}
          </span>
          <h4 className="text-[12.5px] font-semibold leading-snug truncate text-[#F3F4F6] min-w-0">
            {section.title}
          </h4>
        </div>

        <button
          type="button"
          title={t('board:structuredMessage.copySection')}
          onClick={handleCopySection}
          className="p-1 rounded hover:bg-white/[0.06] text-zinc-500 hover:text-zinc-200 shrink-0 cursor-pointer transition-colors"
        >
          {copiedSec ? (
            <Check className="w-3 h-3" style={{ color: STUDIO_ACCENT }} />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>

      {/* Accordion Body */}
      {!isCollapsed && (
        <div className="p-3 space-y-2.5 min-w-0">
          {section.blocks.map((blk, bIdx) => (
            <BlockRenderer key={bIdx} block={blk} />
          ))}
        </div>
      )}
    </div>
  );
};

export const StructuredAiMessage: React.FC<StructuredAiMessageProps> = ({ text }) => {
  useRequireNamespace('board');
  const { t } = useLanguage();
  const parsed = useMemo(() => parseStructuredAiReply(text), [text]);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const hasMultipleSections = parsed.sections.length >= 2;
  const allCollapsed =
    hasMultipleSections &&
    parsed.sections.every((sec) => Boolean(collapsedIds[sec.id]));

  const toggleAllSections = () => {
    if (allCollapsed) {
      setCollapsedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const s of parsed.sections) next[s.id] = true;
      setCollapsedIds(next);
    }
  };

  return (
    <div
      data-testid="structured-ai-message"
      className="space-y-2.5 min-w-0 max-w-full overflow-x-hidden"
    >
      {/* Intro / Executive Summary */}
      {parsed.introBlocks.length > 0 && (
        <div className="space-y-2 min-w-0">
          {parsed.introBlocks.map((blk, idx) => (
            <BlockRenderer key={idx} block={blk} />
          ))}
        </div>
      )}

      {/* Minimal right-aligned Expand / Collapse all toggle (no redundant pill index box) */}
      {hasMultipleSections && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            data-testid="structured-ai-toggle-all-btn"
            onClick={toggleAllSections}
            className="text-[10.5px] font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            {allCollapsed ? t('board:auto.expandAll') : t('board:auto.collapseAll')}
          </button>
        </div>
      )}

      {/* Collapsible Section Cards */}
      {parsed.sections.length > 0 && (
        <div className="space-y-2 min-w-0">
          {parsed.sections.map((sec, idx) => (
            <SectionCard
              key={sec.id}
              section={sec}
              index={idx}
              isCollapsed={Boolean(collapsedIds[sec.id])}
              onToggleCollapse={() =>
                setCollapsedIds((prev) => ({
                  ...prev,
                  [sec.id]: !prev[sec.id],
                }))
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
