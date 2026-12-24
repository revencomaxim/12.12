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
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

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
  useRequireNamespace('workspace');
  const { t } = useLanguage();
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
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.09em] text-[#38bdf8]">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('workspace:dmGrowth.dmForwardCommands')}{botHandle}</span>
            </div>
            <h3 className="text-sm sm:text-base font-semibold text-zinc-100">{t('workspace:dmGrowth.oneWordTriggersWhenForwarding')}</h3>
            <p className="text-xs text-zinc-400">{t('workspace:dmGrowth.tapToCopyACommand')}{botHandle}{t('workspace:dmGrowth.forInstantTailoredOutput')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isPaired && (
              <a
                href={botDmUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8] text-[#0B0E11] text-xs font-semibold"
              >{t('workspace:dmGrowth.open')}{botHandle}{t('workspace:dmGrowth.dm')}<ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {onOpenSettingsIntegrations && (
              <button
                type="button"
                onClick={onOpenSettingsIntegrations}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{t('workspace:dmGrowth.connectionSettings')}</span>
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
                    <span className="px-2 py-0.5 rounded bg-[#38bdf8]/15 border border-[#38bdf8]/35 text-[11px] font-mono font-semibold text-[#7dd3fc]">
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
                  <span className="text-[11px] font-mono text-zinc-500 truncate">{t('workspace:dmGrowth.ldquo')}{preset.sampleDm}{t('workspace:dmGrowth.rdquo')}</span>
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
                        <span className="text-emerald-300">{t('workspace:dmGrowth.copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-zinc-400" />
                        <span>{t('workspace:dmGrowth.copy')}</span>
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
            <span>{t('workspace:dmGrowth.growthReplyPlaybook')}</span>
          </div>
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100">{t('workspace:dmGrowth.readyToSendCommentTo')}</h3>
          <p className="text-xs text-zinc-400">{t('workspace:dmGrowth.pairTheseProvenDmReplies')}</p>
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
                      <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />{t('workspace:dmGrowth.keyword')}{tpl.triggerKeyword}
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
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/40 text-[#7dd3fc] text-xs font-semibold cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">{t('workspace:dmGrowth.copiedReply')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t('workspace:dmGrowth.copyDmReply')}</span>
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
