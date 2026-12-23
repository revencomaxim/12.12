import React, { useState } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { CHATGPT_VS_DNA_DIFF } from '../../utils/landingProofData';

export const ChatGptVsDnaDiff: React.FC = () => {
  const { t } = useLanguage();
  const [mobileSide, setMobileSide] = useState<'chatgpt' | 'youtumax'>('youtumax');

  return (
    <div data-testid="chatgpt-vs-dna-diff">
      {/* Premise Header + Mobile Segmented Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <p className="font-mono text-xs text-zinc-400">{CHATGPT_VS_DNA_DIFF.premise}</p>

        <div
          role="tablist"
          aria-label={t('public.landing.proof.diff.compareAria')}
          className="grid grid-cols-2 md:hidden rounded-lg border border-white/[0.08] bg-[#11151B] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobileSide === 'chatgpt'}
            data-testid="diff-toggle-chatgpt"
            onClick={() => setMobileSide('chatgpt')}
            className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition-colors ${
              mobileSide === 'chatgpt'
                ? 'bg-[#161B23] text-white border border-white/[0.12]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            ChatGPT
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileSide === 'youtumax'}
            data-testid="diff-toggle-youtumax"
            onClick={() => setMobileSide('youtumax')}
            className={`min-h-[44px] rounded-md px-3 text-xs font-semibold transition-colors ${
              mobileSide === 'youtumax'
                ? 'bg-[#38bdf8] text-[#090B0E]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t('public.landing.proof.diff.youtumaxDna')}
          </button>
        </div>
      </div>

      {/* Side-by-Side Diff Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: Generic ChatGPT Output */}
        <div
          className={`${
            mobileSide === 'chatgpt' ? 'block' : 'hidden md:block'
          } rounded-xl border border-white/[0.08] bg-[#11151B] overflow-hidden`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161B23] px-3.5 py-2.5">
            <div>
              <h3 className="text-sm font-bold text-zinc-200">
                {CHATGPT_VS_DNA_DIFF.genericHeader}
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">{CHATGPT_VS_DNA_DIFF.genericSubline}</p>
            </div>
            <span className="shrink-0 font-mono text-[11px] text-rose-400">
              {t('public.landing.proof.diff.clichesFlagged')}
            </span>
          </div>

          <div className="p-3 sm:p-3.5 space-y-2.5">
            {CHATGPT_VS_DNA_DIFF.genericLines.map((line) => (
              <div
                key={line.id}
                className="rounded-lg border border-white/[0.06] bg-[#0D1015] p-2.5 sm:p-3"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                    {line.label}
                  </span>
                  <span className="font-mono text-[10.5px] text-rose-400/90">{line.reason}</span>
                </div>
                <p className="text-[12.5px] sm:text-[13px] leading-snug text-zinc-400">
                  {line.prefix}
                  <span className="line-through decoration-rose-400/90 text-rose-300 bg-rose-500/10 px-1 rounded">
                    {line.struckCliche}
                  </span>
                  {line.suffix}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Right: YouTuMax Creator DNA + Critic Gate */}
        <div
          className={`${
            mobileSide === 'youtumax' ? 'block' : 'hidden md:block'
          } rounded-xl border border-[#38bdf8]/30 bg-[#11151B] overflow-hidden`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#161B23] px-3.5 py-2.5">
            <div>
              <h3 className="text-sm font-bold text-white">{CHATGPT_VS_DNA_DIFF.dnaHeader}</h3>
              <p className="mt-0.5 text-[11px] font-mono text-zinc-400">
                {CHATGPT_VS_DNA_DIFF.dnaRules.join(' · ')}
              </p>
            </div>
            <span className="shrink-0 inline-flex items-center rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[11px] font-medium text-[#34D399]">
              {CHATGPT_VS_DNA_DIFF.dnaCriticScore}
            </span>
          </div>

          <div className="p-3 sm:p-3.5 space-y-2.5">
            {CHATGPT_VS_DNA_DIFF.dnaLines.map((line) => (
              <div
                key={line.id}
                className="rounded-lg border border-white/[0.07] bg-[#161B23]/75 p-2.5 sm:p-3"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                    {line.section}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">{line.time}</span>
                </div>
                <p className="text-[12.5px] sm:text-[13px] leading-snug text-zinc-100">{line.text}</p>
                <p className="mt-1 font-mono text-[10.5px] text-[#34D399]">{line.groundedNote}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
