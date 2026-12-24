import React, { useState } from 'react';
import {
  Check,
  Clock,
  Compass,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  History,
  Keyboard,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { BoardThemeMode, BoardVersionSnapshot } from '../types/aiBoard';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal, useOverlay } from './OverlayPortal';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

/* 1. Persistent Board Notes Side Drawer (N) */
interface AgentNotesDrawerProps {
  open: boolean;
  onClose: () => void;
  boardTitle: string;
  notes: string;
  onChangeNotes: (next: string) => void;
  theme: BoardThemeMode;
}

export const AgentNotesDrawer: React.FC<AgentNotesDrawerProps> = ({
  open,
  onClose,
  boardTitle,
  notes,
  onChangeNotes,
  theme,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const isLight = theme === 'light';
  const [savedPing, setSavedPing] = useState(false);

  useOverlay('agent-notes-drawer', 'drawer', open);

  if (!open) return null;

  const insertHeading = (prefix: string) => {
    const trimmed = notes.trimEnd();
    onChangeNotes(trimmed ? `${trimmed}\n\n${prefix} ` : `${prefix} `);
    setSavedPing(true);
    setTimeout(() => setSavedPing(false), 1200);
  };

  return (
    <div
      className={`fixed top-14 right-0 bottom-0 ${LAYER_CLASS.SIDE_DRAWER} w-full sm:w-[390px] border-l shadow-2xl flex flex-col transition-colors ${
        isLight
          ? 'bg-white border-slate-200 text-slate-900'
          : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
      }`}
    >
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1B2832] bg-[#0F171D]'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-violet-400">
            <FileText size={14} />
            <span>{t('workspace:agentHistory.boardNotes')}</span>
            <span className="text-[11px] font-medium text-slate-400">{t('workspace:agentHistory.shortcutN')}</span>
          </div>
          <p className={`text-xs truncate mt-0.5 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {boardTitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('workspace:agentHistory.closeNotesDrawer')}
          className={`p-1.5 rounded-lg transition-colors ${
            isLight ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-slate-800 text-slate-400'
          }`}
        >
          <X size={16} />
        </button>
      </div>

      <div
        className={`flex items-center gap-1.5 px-4 py-2 border-b text-xs ${
          isLight ? 'border-slate-200 bg-slate-50/40' : 'border-[#1B2832] bg-[#0A0F13]'
        }`}
      >
        <button
          type="button"
          onClick={() => insertHeading('#')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold ${
            isLight
              ? 'border-slate-200 hover:bg-slate-100 text-slate-700'
              : 'border-[#24353F] hover:bg-[#142029] text-slate-300'
          }`}
        >
          <Heading1 size={13} /> H1
        </button>
        <button
          type="button"
          onClick={() => insertHeading('##')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold ${
            isLight
              ? 'border-slate-200 hover:bg-slate-100 text-slate-700'
              : 'border-[#24353F] hover:bg-[#142029] text-slate-300'
          }`}
        >
          <Heading2 size={13} /> H2
        </button>
        <button
          type="button"
          onClick={() => insertHeading('###')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold ${
            isLight
              ? 'border-slate-200 hover:bg-slate-100 text-slate-700'
              : 'border-[#24353F] hover:bg-[#142029] text-slate-300'
          }`}
        >
          <Heading3 size={13} /> H3
        </button>
        <button
          type="button"
          onClick={() => insertHeading('-')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold ${
            isLight
              ? 'border-slate-200 hover:bg-slate-100 text-slate-700'
              : 'border-[#24353F] hover:bg-[#142029] text-slate-300'
          }`}
        >{t('workspace:agentHistory.bullet')}</button>
        <span className="ml-auto text-[11px] text-emerald-400 flex items-center gap-1 tabular-nums">
          <Check size={12} /> {savedPing ? t('workspace:auto.inserted') : 'Auto-saved'}
        </span>
      </div>

      <textarea
        value={notes}
        onChange={(e) => onChangeNotes(e.target.value)}
        placeholder={t('workspace:agentHistory.productionChecklist10OpeningHook')}
        className={`flex-1 w-full p-4 resize-none text-sm leading-relaxed focus:outline-none font-mono ${
          isLight
            ? 'bg-white text-slate-800 placeholder:text-slate-400'
            : 'bg-[#070B0E] text-slate-200 placeholder:text-slate-600'
        }`}
      />
    </div>
  );
};

/* 2. Version History Side Drawer */
interface AgentHistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshots: BoardVersionSnapshot[];
  onCreateSnapshot: (summary: string) => void;
  onRestoreSnapshot: (snapshotId: string) => void;
  theme: BoardThemeMode;
}

export const AgentHistoryDrawer: React.FC<AgentHistoryDrawerProps> = ({
  open,
  onClose,
  snapshots,
  onCreateSnapshot,
  onRestoreSnapshot,
  theme,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const isLight = theme === 'light';
  const [label, setLabel] = useState('');

  useOverlay('agent-history-drawer', 'drawer', open);

  if (!open) return null;

  const sorted = [...snapshots].sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <div
      className={`fixed top-14 right-0 bottom-0 ${LAYER_CLASS.SIDE_DRAWER} w-full sm:w-[390px] border-l shadow-2xl flex flex-col transition-colors ${
        isLight
          ? 'bg-white border-slate-200 text-slate-900'
          : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
      }`}
    >
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1B2832] bg-[#0F171D]'
        }`}
      >
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-400">
            <History size={14} />
            <span>{t('workspace:agentHistory.versionHistory')}</span>
          </div>
          <p className={`text-xs mt-0.5 tabular-nums ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
            {sorted.length}{t('workspace:agentHistory.checkpointsSavedNonDestructiveRestore')}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('workspace:agentHistory.closeHistoryDrawer')}
          className={`p-1.5 rounded-lg transition-colors ${
            isLight ? 'hover:bg-slate-200 text-slate-600' : 'hover:bg-slate-800 text-slate-400'
          }`}
        >
          <X size={16} />
        </button>
      </div>

      <div
        className={`p-3.5 border-b space-y-2 ${
          isLight ? 'border-slate-200 bg-slate-50/40' : 'border-[#1B2832] bg-[#090E12]'
        }`}
      >
        <div className="flex gap-2">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('workspace:agentHistory.checkpointSummaryOptional')}
            className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none ${
              isLight
                ? 'bg-white border-slate-200 text-slate-800 focus:border-indigo-400'
                : 'bg-[#0E161C] border-[#24353F] text-slate-200 focus:border-indigo-400'
            }`}
          />
          <button
            type="button"
            onClick={() => {
              onCreateSnapshot(label.trim() || 'Manual board checkpoint');
              setLabel('');
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold shrink-0 transition-colors"
          >
            <Plus size={13} />{t('workspace:agentHistory.saveSnapshot')}</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {sorted.length === 0 ? (
          <div
            className={`rounded-xl border border-dashed p-5 text-center text-xs ${
              isLight ? 'border-slate-200 text-slate-500' : 'border-[#1E2C36] text-slate-400'
            }`}
          >{t('workspace:agentHistory.clickLdquoSaveSnapshotRdquo')}</div>
        ) : (
          sorted.map((snap) => (
            <div
              key={snap.id}
              className={`rounded-xl border p-3 transition-colors ${
                isLight
                  ? 'border-slate-200 bg-slate-50/70 hover:bg-slate-50'
                  : 'border-[#1C2A33] bg-[#0F171D]/80 hover:border-[#2C404E]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-indigo-400 tabular-nums">{t('workspace:agentHistory.versionV')}{snap.versionNumber}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                  <Clock size={11} />
                  {new Date(snap.createdAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className={`text-xs font-medium mt-1 ${isLight ? 'text-slate-800' : 'text-slate-200'}`}>
                {snap.summary}
              </p>
              <div className="flex items-center justify-between gap-2 mt-2.5">
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {snap.authorName} · {snap.nodeCount}{' '}{t('workspace:agentHistory.nodes')}{' '}{snap.groupCount}{' '}{t('workspace:agentHistory.groups')}{' '}{snap.edgeCount}{t('workspace:agentHistory.wires')}</span>
                <button
                  type="button"
                  onClick={() => onRestoreSnapshot(snap.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors ${
                    isLight
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                      : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                  }`}
                >
                  <RotateCcw size={11} />{t('workspace:agentHistory.restore')}</button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

/* 3. Categorized Keyboard Shortcuts Modal (Shift + ?) */
interface AgentShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  theme: BoardThemeMode;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ action: string; keys: string }>;
}> = [
  {
    title: 'General & Navigation',
    items: [
      { action: 'Global Quick Switcher (Boards, Cards, Chats)', keys: 'Cmd / Ctrl + K' },
      { action: 'Create New Board', keys: 'N (on dashboard)' },
      { action: 'Undo / Redo Canvas Action', keys: 'Cmd/Ctrl + Z / Shift + Z' },
      { action: 'Zoom In / Zoom Out / Fit View', keys: '=  /  -  /  1' },
      { action: 'Fullscreen Selected Note or AI Chat', keys: 'F  (ESC to exit)' },
      { action: 'Zoom Directly to Active AI Chat', keys: 'Z' },
    ],
  },
  {
    title: 'Add Canvas Blocks',
    items: [
      { action: 'Add AI Chat Node', keys: 'C' },
      { action: 'Add Image Editor Batch Studio', keys: 'I' },
      { action: 'Add Social Media Link Card', keys: 'S' },
      { action: 'Upload PDF / Audio / Video / Image', keys: 'U' },
      { action: 'Record Voice Note Card', keys: 'R' },
      { action: 'Add Text Card', keys: 'T' },
      { action: 'Add Frameless Canvas Annotation', keys: 'A' },
      { action: 'Add Website Scraper Node', keys: 'W' },
      { action: 'Add Visual Mindmap', keys: 'M' },
      { action: 'Add Group Container', keys: 'G' },
    ],
  },
  {
    title: 'Side Panels & Drawers',
    items: [
      { action: 'Discover Content & Creators Drawer', keys: 'D' },
      { action: 'Slash Prompts & Quick Commands', keys: 'P  (or / in chat)' },
      { action: 'Board Notes Scratchpad Drawer', keys: 'N' },
      { action: 'Cross-Board Vault Drawer', keys: 'V' },
      { action: 'Shortcuts Reference Overlay', keys: 'Shift + ?' },
    ],
  },
];

export const AgentShortcutsModal: React.FC<AgentShortcutsModalProps> = ({
  open,
  onClose,
  theme,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const isLight = theme === 'light';
  if (!open) return null;

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-shortcuts-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/70 backdrop-blur-sm p-4`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
        }`}
      >
        <div
          className={`flex items-center justify-between px-5 py-4 border-b ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-[#1B2832] bg-[#0F171D]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Keyboard size={18} className="text-violet-400" />
            <div>
              <h3 className="text-sm font-bold">{t('workspace:agentHistory.youtumaxAgentKeyboardShortcuts')}</h3>
              <p className="text-xs text-slate-400">{t('workspace:agentHistory.fastSpatialControlForCanvas')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('workspace:agentHistory.closeKeyboardShortcuts')}
            className="p-1.5 rounded-lg hover:bg-slate-800/40 text-slate-400"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[75dvh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((grp) => (
            <div
              key={grp.title}
              className={`rounded-xl border p-3.5 ${
                isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1C2A33] bg-[#0F171D]/70'
              }`}
            >
              <h4 className="text-xs font-bold uppercase tracking-wider text-violet-400 mb-2.5">
                {grp.title}
              </h4>
              <div className="space-y-2">
                {grp.items.map((item) => (
                  <div key={item.action} className="flex items-center justify-between gap-2 text-xs">
                    <span className={isLight ? 'text-slate-700' : 'text-slate-300'}>{item.action}</span>
                    <kbd
                      className={`px-2 py-0.5 rounded border font-mono text-[11px] shrink-0 ${
                        isLight
                          ? 'bg-white border-slate-300 text-slate-800'
                          : 'bg-[#070B0E] border-[#263744] text-violet-200'
                      }`}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};

/* 4. Interactive Guided Tour Overlay */
interface AgentGuidedTourOverlayProps {
  open: boolean;
  onClose: () => void;
  onComplete?: () => void;
  theme: BoardThemeMode;
}

const TOUR_STEPS = [
  {
    title: 'Step 1 · Drop & Group Your Research',
    body: 'Paste any YouTube, Instagram, TikTok, LinkedIn, or website URL directly on canvas—or click G to wrap multiple cards inside a resizable Group container.',
  },
  {
    title: 'Step 2 · Wire Sources & Toggle Focus',
    body: 'Drag a wire from any Card or Group handle into AI Chat. Click any wire pill to pause/mute it temporarily without losing your visual layout.',
  },
  {
    title: 'Step 3 · Prompt with /Slash, @Mentions & Brand DNA',
    body: 'Inside YouTuMax Agent Chat, pick your Brand Profile, check the transparent pre-send token meter, type / for curated prompts, or enable Sound More Human.',
  },
  {
    title: 'Step 4 · Move Straight to Repurpose',
    body: 'Click Send to Repurpose on any script or wire AI Chat into a Content Project card to compose, schedule, and track performance across all channels.',
  },
];

export const AgentGuidedTourOverlay: React.FC<AgentGuidedTourOverlayProps> = ({
  open,
  onClose,
  onComplete,
  theme,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const isLight = theme === 'light';
  const [stepIdx, setStepIdx] = useState(0);

  if (!open) return null;
  const current = TOUR_STEPS[stepIdx] || TOUR_STEPS[0];
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="agent-guided-tour-overlay" onForceClose={onClose}>
    <div className={`fixed bottom-6 left-1/2 -translate-x-1/2 ${LAYER_CLASS.MODAL_DIALOG} w-[min(94vw,460px)]`}>
      <div
        className={`rounded-2xl border shadow-2xl p-4 ${
          isLight
            ? 'bg-white border-violet-300 text-slate-900'
            : 'bg-[#0B1115] border-violet-500/45 text-slate-100'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 text-xs font-bold text-violet-400 tabular-nums">
            <Compass size={14} />
            <span>{t('workspace:agentHistory.interactiveAgentWalkthrough')}{' '}{stepIdx + 1}/{TOUR_STEPS.length}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('workspace:agentHistory.closeGuidedTour')}
            className="text-slate-400 hover:text-slate-200 p-1 rounded"
          >
            <X size={14} />
          </button>
        </div>
        <h4 className="text-sm font-bold flex items-center gap-1.5">
          <Sparkles size={14} className="text-violet-400 shrink-0" />
          {current.title}
        </h4>
        <p className={`text-xs leading-relaxed mt-1.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
          {current.body}
        </p>
        <div className="flex items-center justify-between mt-4">
          <div className="flex gap-1">
            {TOUR_STEPS.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === stepIdx ? 'w-5 bg-violet-400' : 'w-1.5 bg-slate-600'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
                className="px-2.5 py-1 rounded-lg border border-slate-600/50 text-xs font-medium"
              >{t('workspace:agentHistory.back')}</button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) {
                  setStepIdx(0);
                  onComplete?.();
                  onClose();
                } else {
                  setStepIdx((s) => s + 1);
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-xs font-bold transition-colors"
            >
              {isLast ? t('workspace:auto.finishTour') : t('workspace:auto.nextTip')}
            </button>
          </div>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
