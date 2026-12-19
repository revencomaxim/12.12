import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MessageSquare,
  Settings2,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  buildDmGrowthCommandPresets,
  DM_REPLY_AUTOMATION_TEMPLATES,
} from '../utils/dmInboxHooksModel';

export interface DmGrowthAutomationPanelProps {
  botHandle: string;
  botDmUrl: string;
  isPaired: boolean;
  onCopyText: (text: string, message: string) => void;
  onOpenSettingsIntegrations?: () => void;
}

export const DmGrowthAutomationPanel: React.FC<DmGrowthAutomationPanelProps> = ({
  botHandle,
  botDmUrl,
  isPaired,
  onCopyText,
  onOpenSettingsIntegrations,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const presets = useMemo(() => buildDmGrowthCommandPresets(botHandle), [botHandle]);

  const handleCopy = (id: string, text: string, msg: string) => {
    onCopyText(text, msg);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1600);
  };

  return (
    <div data-testid="dm-growth-automation-panel" className="space-y-5">
      {/* 1. DM Bot Command Cheatsheet */}
      <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.09em] text-[#E89D3C]">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>DM Forward Commands · @{botHandle}</span>
            </div>
            <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
              One-Word Triggers When Forwarding Any Reel
            </h3>
            <p className="text-xs text-zinc-400">
              Tap to copy a command note, then paste it when sending a Reel to @{botHandle} for
              instant tailored output.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isPaired && (
              <a
                href={botDmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold"
              >
                Open @{botHandle} DM
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {onOpenSettingsIntegrations && (
              <button
                type="button"
                onClick={onOpenSettingsIntegrations}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#E89D3C]" />
                <span>Webhook &amp; Simulator</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {presets.map((preset) => {
            const isCopied = copiedId === `cmd-${preset.id}`;
            return (
              <div
                key={preset.id}
                className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-[#E89D3C]/15 border border-[#E89D3C]/35 text-[11px] font-mono font-semibold text-[#F5B153]">
                      {preset.command}
                    </span>
                    <span className="text-[10.5px] font-mono text-zinc-500">
                      → {preset.outputLabel}
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-semibold text-zinc-100">{preset.label}</h4>
                  <p className="text-xs text-zinc-400 leading-relaxed">{preset.description}</p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <span className="text-[11px] font-mono text-zinc-500 truncate">
                    &ldquo;{preset.sampleDm}&rdquo;
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(`cmd-${preset.id}`, preset.command, `Copied "${preset.command}" trigger.`)
                    }
                    className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11px] font-medium text-zinc-200 cursor-pointer shrink-0"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span className="text-emerald-300">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-zinc-400" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Comment-to-DM Growth Reply Templates */}
      <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.09em] text-[#7DE3ED]">
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Growth Reply Playbook</span>
          </div>
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100">
            Ready-to-Send Comment-to-DM Templates
          </h3>
          <p className="text-xs text-zinc-400">
            Pair these proven DM replies with your highest-performing Reels to turn comments into
            saves, replies, and warm leads.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {DM_REPLY_AUTOMATION_TEMPLATES.map((tpl) => {
            const isCopied = copiedId === tpl.id;
            return (
              <div
                key={tpl.id}
                data-testid={`dm-reply-template-${tpl.id}`}
                className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10.5px] font-mono font-semibold text-emerald-300">
                      <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                      Keyword: {tpl.triggerKeyword}
                    </span>
                    <span className="text-[11px] text-zinc-400">{tpl.goal}</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">{tpl.publicReplyHint}</p>
                  <pre className="rounded-lg bg-[#121417] border border-white/[0.06] p-3 text-xs text-zinc-200 whitespace-pre-wrap font-sans leading-relaxed">
                    {tpl.dmReplyBody}
                  </pre>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        tpl.id,
                        tpl.dmReplyBody,
                        `Copied "${tpl.triggerKeyword}" DM reply template.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#E89D3C]/15 hover:bg-[#E89D3C]/25 border border-[#E89D3C]/40 text-[#F5B153] text-xs font-semibold cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">Copied Reply</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy DM Reply</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
