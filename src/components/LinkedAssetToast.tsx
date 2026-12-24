import React, { useEffect, useState } from 'react';
import { ArrowRight, Link2, X } from 'lucide-react';
import { subscribeLinkToast, type LinkToastEvent } from '../utils/ecosystemBus';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface LinkedAssetToastProps {
  copilotOpen: boolean;
  onOpenAgent: () => void;
}

/**
 * Brief, non-intrusive toast shown when an asset is pinned to the AI Agent
 * while the AI Agent drawer is closed: "Linked to AI Agent · [Open ->]".
 */
export const LinkedAssetToast: React.FC<LinkedAssetToastProps> = ({
  copilotOpen,
  onOpenAgent,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [toast, setToast] = useState<LinkToastEvent | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const unsub = subscribeLinkToast((event) => {
      if (event.action !== 'linked') return;
      setToast(event);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setToast(null);
      }, 3600);
    });
    return () => {
      unsub();
      window.clearTimeout(timer);
    };
  }, []);

  if (!toast || copilotOpen) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="linked-asset-toast"
      className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-2.5 px-3.5 py-2 rounded-[10px] bg-[#111419]/95 border border-white/[0.12] shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md text-[12px] text-[#F8FAFC] max-w-[92vw]"
    >
      <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#123138] text-[#38bdf8] shrink-0">
        <Link2 className="w-3 h-3" />
      </span>
      <span className="truncate max-w-[210px] sm:max-w-[280px]">
        <span className="font-medium text-[#F3F5F7]">{t('workspace:linkedAssetToast.linkedToAiAgent')}</span>
        <span className="text-[#8D99A6] mx-1.5">·</span>
        <span className="text-[#C2CBD4]">{toast.asset.title}</span>
      </span>
      <button
        type="button"
        data-testid="linked-asset-toast-open-btn"
        onClick={() => {
          setToast(null);
          onOpenAgent();
        }}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[#123138] hover:bg-[#19424B] border border-[#38bdf8]/45 text-[#38bdf8] font-mono text-[11px] font-medium cursor-pointer shrink-0 transition-colors"
      >
        <span>{t('workspace:linkedAssetToast.open')}</span>
        <ArrowRight className="w-3 h-3" />
      </button>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label={t('workspace:linkedAssetToast.dismissNotification')}
        className="p-0.5 text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
