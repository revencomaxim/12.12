import React, { useState } from 'react';
import { Radio, LifeBuoy, Wrench, Sparkles } from 'lucide-react';
import type { CopilotQuickModeId } from '../utils/todayHqUtils';
import {
  CalendarPlanCategory,
  ChatModelId,
  ChatThread,
  DirectorRolePreset,
  DirectorToolId,
  IdeaNoteCategory,
  IdeaNotePriority,
  ReasoningLevel,
  ScriptBlueprint,
  StyleDNA,
} from '../types/script';
import { LiveVoicePanel, VoiceToolExecutionResult } from './LiveVoicePanel';
import { LiveToolCallPayload } from '../utils/liveVoiceUtils';
import { DirectorProToolkit } from './DirectorProToolkit';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AIDirectorViewProps {
  threads: ChatThread[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onCreateThread: (model: ChatModelId, rolePreset: DirectorRolePreset) => void;
  onUpdateThread: (thread: ChatThread) => void;
  onDeleteThread: (id: string) => void;
  activeStyle: StyleDNA;
  scripts: ScriptBlueprint[];
  activeScript?: ScriptBlueprint;
  notesCount?: number;
  performanceDigest?: string;
  onSaveToNotes: (payload: {
    title: string;
    content: string;
    category: IdeaNoteCategory;
    priority?: IdeaNotePriority;
    remindAt: string | null;
  }) => void;
  onAddToCalendar: (payload: {
    dateKey: string;
    title: string;
    notes?: string;
    category: CalendarPlanCategory;
    priority: IdeaNotePriority;
    linkedScriptId?: string;
    linkedNoteId?: string;
  }) => void;
  onSendToBrainstorm: (rawThought: string) => void;
  onExecuteVoiceTool?: (call: LiveToolCallPayload) => VoiceToolExecutionResult;
  onLiveStatusChange?: (active: boolean) => void;
  endLiveSignal?: number;
  ultraEcoMode?: boolean;
  reasoningLevel?: ReasoningLevel;
  onChangeReasoningLevel?: (level: ReasoningLevel) => void;
  advancedMode?: boolean;
  onOpenCopilotWithMode?: (mode: CopilotQuickModeId, autoPrompt?: string) => void;
}

export const AIDirectorView: React.FC<AIDirectorViewProps> = ({
  activeStyle,
  scripts,
  activeScript,
  notesCount = 0,
  performanceDigest,
  onSaveToNotes,
  onAddToCalendar,
  onSendToBrainstorm,
  onExecuteVoiceTool,
  onLiveStatusChange,
  endLiveSignal,
  ultraEcoMode = true,
  reasoningLevel = 'LOW',
  advancedMode = false,
  onOpenCopilotWithMode,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [mode, setMode] = useState<'toolkit' | 'voice'>('toolkit');
  const [activeTool, setActiveTool] = useState<DirectorToolId>('frame-doctor');

  const hasAuditableOpenScript = Boolean(
    activeScript &&
      Array.isArray(activeScript.timeline) &&
      activeScript.timeline.some(
        (b) =>
          (b.spokenScript || '').trim().length > 0 ||
          (b.onScreenText || '').trim().length > 0 ||
          (b.visualCue || '').trim().length > 0
      )
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-6">
      {/* Header + Mode Switcher + Unified YouTuMax Copilot Handoff + 1-Tap Set Rescue */}
      <section className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-[#1A2830] pb-5 sm:pb-6">
        <div className="space-y-1.5 sm:space-y-2">
          <p className="text-xs font-mono text-[#2BB3C0]">{t('visual:aiDirector.aiContentStrategistAmpCreative')}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-tight">{t('visual:aiDirector.aiCreativeDirector')}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
          <button
            type="button"
            data-testid="director-header-rescue-btn"
            onClick={() => {
              setMode('toolkit');
              setActiveTool('set-rescue');
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#8b5cf6] bg-[#16120C] border border-[#8b5cf6]/60 hover:bg-[#ffffff] hover:text-[#070B0E] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <LifeBuoy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('visual:aiDirector.k30sSetRescue')}</span>
          </button>

          {onOpenCopilotWithMode && (
            <button
              type="button"
              data-testid="director-open-copilot-btn"
              onClick={() => onOpenCopilotWithMode('director-audit')}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('visual:aiDirector.youtumaxAiAgent')}</span>
            </button>
          )}

          <div
            role="tablist"
            aria-label={t('visual:aiDirector.aiDirectorWorkspaceMode')}
            className="inline-flex bg-[#0D1418] border border-[#1C2A32] rounded-md p-1"
          >
            <button
              type="button"
              role="tab"
              data-testid="director-mode-toolkit"
              aria-selected={mode === 'toolkit'}
              onClick={() => setMode('toolkit')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'toolkit'
                  ? 'bg-[#8b5cf6] text-[#070B0E]'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('visual:aiDirector.proToolkit')}</span>
            </button>
            <button
              type="button"
              role="tab"
              data-testid="director-mode-voice"
              aria-selected={mode === 'voice'}
              onClick={() => setMode('voice')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'voice'
                  ? 'bg-[#8b5cf6] text-[#070B0E]'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('visual:aiDirector.liveVoice')}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Unified YouTuMax Copilot Quick Handoff Bar */}
      {onOpenCopilotWithMode && (
        <section
          data-testid="director-unified-copilot-banner"
          className="bg-[#0D1418] border border-[#1C2A32] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F1F5F6]">{t('visual:aiDirector.allDirectorCoachingNowLives')}</p>
            <p className="text-[11px] text-[#8CA0AB] mt-0.5">
              {hasAuditableOpenScript && activeScript
                ? `Active script loaded: "${activeScript.title}" (${activeScript.timeline.length} beats) — audit it or generate a recording recipe with full context.`
                : 'Open a script in Script Studio or launch YouTuMax AI Agent for hooks, strategy, and filming recipes.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="director-quick-prompt-audit-script"
              disabled={!hasAuditableOpenScript}
              onClick={() =>
                onOpenCopilotWithMode(
                  'director-audit',
                  'Audit my currently open script beat by beat and tell me where viewers might drop off.'
                )
              }
              className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#8b5cf6] hover:bg-[#a78bfa] text-[#070B0E] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >{t('visual:aiDirector.auditOpenScript')}</button>
            <button
              type="button"
              data-testid="director-quick-prompt-recording-recipe"
              onClick={() =>
                onOpenCopilotWithMode(
                  'recording-recipe',
                  'Build a practical Recording Recipe (framing, lighting, camera settings, and 3-shot plan) for my current project.'
                )
              }
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#111B21] hover:bg-[#16232B] text-[#E2EBEE] border border-[#24353F] hover:border-[#2BB3C0] transition-colors cursor-pointer whitespace-nowrap"
            >{t('visual:aiDirector.recordingRecipe')}</button>
          </div>
        </section>
      )}

      {mode === 'toolkit' ? (
        <DirectorProToolkit
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          scripts={scripts}
          activeScript={activeScript}
          activeStyle={activeStyle}
          performanceDigest={performanceDigest}
          ultraEcoMode={ultraEcoMode}
          onSaveToNotes={onSaveToNotes}
          onAddToCalendar={onAddToCalendar}
          onSendToBrainstorm={onSendToBrainstorm}
        />
      ) : (
        <LiveVoicePanel
          activeStyle={activeStyle}
          activeScript={activeScript || null}
          notesCount={notesCount}
          reasoningLevel={reasoningLevel}
          rolePreset="pro-all-in-one"
          onExecuteStudioTool={onExecuteVoiceTool}
          onLiveStatusChange={onLiveStatusChange}
          endLiveSignal={endLiveSignal}
        />
      )}
    </div>
  );
};

