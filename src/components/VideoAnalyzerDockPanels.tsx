import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Copy,
  Film,
  History,
  Loader2,
  Play,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BrainstormIdea,
  VideoAnalysisJobState,
  VideoAnalysisResult,
} from '../types/script';
import {
  formatFileSizeLabel,
  MAX_VIDEO_UPLOAD_BYTES,
  VIDEO_LENGTH_PRESETS,
} from '../utils/scriptUtils';
import {
  AnalyzerDockGroupId,
  parseTimestampToSeconds,
} from '../utils/studioDockUtils';
import { computeVideoPacingProfile } from '../utils/videoPacingUtils';
import {
  buildNleProjectFromVideoAnalysis,
  generateEdl,
  generateFcpxml,
  generateSrt,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { sanitizeDownloadFilename } from '../utils/visualI18nUtils.ts';

interface VideoAnalyzerDockPanelsProps {
  activeGroup: AnalyzerDockGroupId;
  selectedFile: File | null;
  hasLiveVideo: boolean;
  brandNotes: string;
  targetSeconds: number;
  highDetail?: boolean;
  onHighDetailChange?: (next: boolean) => void;
  jobState: VideoAnalysisJobState | null;
  isRunning: boolean;
  analysis: VideoAnalysisResult | null;
  savedAnalyses: VideoAnalysisResult[];
  draftingIdeaId: string | null;
  onTriggerFilePicker: () => void;
  onClearFile: () => void;
  onBrandNotesChange: (notes: string) => void;
  onTargetSecondsChange: (sec: number) => void;
  onStartAnalysis: (options?: { forceRefresh?: boolean }) => void;
  onSeekVideoTo: (seconds: number) => void;
  onDraftFromIdea: (idea: BrainstormIdea, targetSeconds: number, sourceNotes: string) => Promise<void>;
  onSendIdeaToBrainstorm: (idea: BrainstormIdea, targetSeconds: number) => void;
  onSelectSavedAnalysis?: (item: VideoAnalysisResult) => void;
  onDeleteSavedAnalysis?: (analysisId: string) => void;
  onClonePacingToStoryboard?: (analysis: VideoAnalysisResult, customTopic?: string) => void;
  onClonePacingToScript?: (analysis: VideoAnalysisResult, customTopic?: string) => void;
}

export const VideoAnalyzerDockPanels: React.FC<VideoAnalyzerDockPanelsProps> = ({
  activeGroup,
  selectedFile,
  hasLiveVideo,
  brandNotes,
  targetSeconds,
  highDetail = false,
  onHighDetailChange,
  jobState,
  isRunning,
  analysis,
  savedAnalyses,
  draftingIdeaId,
  onTriggerFilePicker,
  onClearFile,
  onBrandNotesChange,
  onTargetSecondsChange,
  onStartAnalysis,
  onSeekVideoTo,
  onDraftFromIdea,
  onSendIdeaToBrainstorm,
  onSelectSavedAnalysis,
  onDeleteSavedAnalysis,
  onClonePacingToStoryboard,
  onClonePacingToScript,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const [cloneTopic, setCloneTopic] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const pacingProfile = useMemo(
    () => (analysis ? computeVideoPacingProfile(analysis) : null),
    [analysis]
  );

  const handleExportCutMap = (format: 'fcpxml' | 'edl' | 'srt') => {
    if (!analysis) return;
    const project = buildNleProjectFromVideoAnalysis(analysis, 30);
    const slug = sanitizeDownloadFilename((analysis.fileName || 'video-cut-map').replace(/\.[^.]+$/, ''), 'cut-map', 48);
    if (format === 'fcpxml') {
      triggerTextFileDownload(`${slug || 'cut-map'}.fcpxml`, generateFcpxml(project), 'application/xml');
    } else if (format === 'edl') {
      triggerTextFileDownload(`${slug || 'cut-map'}.edl`, generateEdl(project), 'text/plain');
    } else {
      triggerTextFileDownload(`${slug || 'cut-map'}.srt`, generateSrt(project), 'text/plain');
    }
  };
  if (activeGroup === 'setup') {
    return (
      <div className="space-y-3" data-testid="analyzer-dock-panel-setup">
        {/* Clip & Length Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              disabled={isRunning}
              onClick={onTriggerFilePicker}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{selectedFile ? t('visual:auto.replaceClip') : t('visual:auto.chooseVideo')}</span>
            </button>
            <span className="text-[11px] text-[#9FB3BE] truncate max-w-[200px] sm:max-w-[320px]">
              {selectedFile
                ? `${selectedFile.name} (${formatFileSizeLabel(selectedFile.size)})`
                : t('visual:auto.upToMp4MovWebm', { v1: formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES) })}
            </span>
            {selectedFile && !isRunning && (
              <button
                type="button"
                onClick={onClearFile}
                aria-label={t('visual:videoAnalyzerDock.clearClip')}
                className="p-1 text-[#7D939E] hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {onHighDetailChange && (
              <label
                title={t('visual:videoAnalyzerDock.enableTextHeavyHighDetail')}
                className="inline-flex items-center gap-1 px-2 py-0.5 mr-1 text-[11px] text-[#C6D4DB] bg-[#090F13] border border-[#24353F] rounded cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={highDetail}
                  disabled={isRunning}
                  onChange={(e) => onHighDetailChange(e.target.checked)}
                  className="accent-[#2BB3C0] rounded cursor-pointer"
                />
                <span>{t('visual:videoAnalyzerDock.textHeavyHighDetailVideo')}</span>
              </label>
            )}
            <span className="text-[10px] font-mono uppercase text-[#7D939E] mr-1">{t('visual:videoAnalyzerDock.target')}</span>
            {VIDEO_LENGTH_PRESETS.map((sec) => (
              <button
                key={sec}
                type="button"
                disabled={isRunning}
                onClick={() => onTargetSecondsChange(sec)}
                className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border transition-colors cursor-pointer disabled:opacity-60 ${
                  targetSeconds === sec
                    ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                    : 'bg-[#090F13] text-[#C6D4DB] border-[#24353F] hover:border-[#2BB3C0]'
                }`}
              >
                {sec}s
              </button>
            ))}
            <input
              id="analyzer-custom-sec"
              aria-label={t('visual:videoAnalyzerDock.customTargetLengthInSeconds')}
              type="number"
              min={15}
              max={180}
              disabled={isRunning}
              value={targetSeconds}
              onChange={(e) =>
                onTargetSecondsChange(Math.max(15, Math.min(180, Number(e.target.value) || 40)))
              }
              className="w-14 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
            />
          </div>
        </div>

        {/* Brand Notes + Dictation + Primary Analyze CTA */}
        <div className="flex flex-col sm:flex-row items-stretch gap-2">
          <div className="flex-1 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="video-brand-notes" className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">{t('visual:videoAnalyzerDock.whatToAdaptForYour')}</label>
              <VoiceDictationButton
                compact
                disabled={isRunning}
                label={t('visual:auto.dictate')}
                onTranscript={(text) =>
                  onBrandNotesChange(brandNotes.trim() ? `${brandNotes.trim()} ${text}` : text)
                }
              />
            </div>
            <textarea
              id="video-brand-notes"
              rows={2}
              disabled={isRunning}
              value={brandNotes}
              onChange={(e) => onBrandNotesChange(e.target.value)}
              placeholder={t('visual:videoAnalyzerDock.eGStudyTheFirst')}
              className="w-full px-2.5 py-1.5 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded leading-snug focus:outline-none focus:border-[#2BB3C0] disabled:opacity-60"
            />
          </div>

          <button
            type="button"
            disabled={isRunning || !selectedFile}
            onClick={() => onStartAnalysis()}
            className="sm:w-[230px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded transition-colors cursor-pointer disabled:opacity-45 shrink-0"
          >
            {isRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{jobState ? `${jobState.progressPercent}%` : 'Analyzing...'}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{t('visual:videoAnalyzerDock.analyzeAmpGenerateIdeas')}</span>
              </>
            )}
          </button>
        </div>

        {/* Live Background Progress Bar */}
        {isRunning && jobState && (
          <div className="p-2.5 rounded bg-[#090F13] border border-[#2BB3C0]/40 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[#E2EBEE]">
                <Loader2 className="w-3 h-3 text-[#2BB3C0] animate-spin" />
                {jobState.stageLabel}
              </span>
              <span className="font-mono text-[#2BB3C0] tabular-nums">{jobState.progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#16232B] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#2BB3C0] transition-all duration-300"
                style={{ width: `${Math.max(4, Math.min(100, jobState.progressPercent))}%` }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeGroup === 'history') {
    const query = historySearch.trim().toLowerCase();
    const filteredHistory = query
      ? savedAnalyses.filter(
          (item) =>
            (item.fileName || '').toLowerCase().includes(query) ||
            (item.summary || '').toLowerCase().includes(query) ||
            (item.blueprintSummary?.pacingStyle || '').toLowerCase().includes(query)
        )
      : savedAnalyses;

    return (
      <div className="space-y-2.5" data-testid="analyzer-dock-panel-history">
        {savedAnalyses.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t('visual:videoAnalyzerDock.searchSavedAnalyses')}
                className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-[#090C11] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#38bdf8]/50"
              />
            </div>
            <span className="text-[11px] font-mono text-zinc-500">
              {filteredHistory.length} / {savedAnalyses.length}{t('visual:videoAnalyzerDock.saved')}</span>
          </div>
        )}

        {savedAnalyses.length === 0 ? (
          <p className="text-xs text-zinc-400 py-4 text-center">{t('visual:videoAnalyzerDock.noSavedVideoBreakdownsYet')}</p>
        ) : filteredHistory.length === 0 ? (
          <p className="text-xs text-zinc-400 py-4 text-center">{t('visual:videoAnalyzerDock.noSavedAnalysesMatchLdquo')}{historySearch}{t('visual:videoAnalyzerDock.rdquo')}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {filteredHistory.slice(0, 18).map((item) => {
              const isCurrent = analysis?.id === item.id;
              const thumb = item.scenes?.find((sc) => Boolean(sc.thumbnailDataUrl))?.thumbnailDataUrl;
              const cutCount = item.blueprintSummary?.totalCuts ?? item.scenes?.length ?? item.shotByShot.length;
              const paceLabel = item.blueprintSummary?.pacingStyle || item.estimatedDuration || 'Analyzed';
              const dateLabel = item.analyzedAt
                ? new Date(item.analyzedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })
                : '';

              return (
                <div
                  key={item.id}
                  className={`group flex items-center gap-2.5 p-2 rounded-xl border transition-colors ${
                    isCurrent
                      ? 'bg-[#38bdf8]/12 border-[#38bdf8]/45 text-white'
                      : 'bg-[#111419]/90 border-white/[0.08] text-zinc-200 hover:border-white/[0.18]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSavedAnalysis?.(item)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="w-10 h-12 rounded-lg overflow-hidden bg-[#090C11] border border-white/[0.08] shrink-0 flex items-center justify-center">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={item.fileName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-4 h-4 text-zinc-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate text-[#F8FAFC]">
                        {item.fileName}
                      </div>
                      <div className="mt-0.5 text-[10px] font-mono text-zinc-400 truncate">
                        {item.estimatedDuration || `${item.blueprintSummary?.totalDurationSec || 0}s`} · {cutCount}{' '}{t('visual:videoAnalyzerDock.cuts')}{' '}{paceLabel}
                      </div>
                      {dateLabel && (
                        <div className="text-[10px] text-zinc-500 mt-0.5">{dateLabel}</div>
                      )}
                    </div>
                  </button>

                  {onDeleteSavedAnalysis && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSavedAnalysis(item.id);
                      }}
                      title={t('visual:videoAnalyzerDock.deleteSavedAnalysis')}
                      aria-label={t('visual:auto.delete2', { v1: item.fileName })}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Remaining tabs require an active analysis
  if (!analysis) {
    return (
      <div className="py-4 text-center space-y-1.5" data-testid={`analyzer-dock-panel-${activeGroup}-empty`}>
        <p className="text-xs text-[#9FB3BE]">{t('visual:videoAnalyzerDock.noBreakdownLoadedYetUpload')}</p>
      </div>
    );
  }

  if (activeGroup === 'hooks') {
    return (
      <div className="space-y-2.5" data-testid="analyzer-dock-panel-hooks">
        <div className="rounded-lg border border-[#1B2A33] bg-[#0B1217] p-2.5 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:videoAnalyzerDock.whyItWorked')}{analysis.fileName} ({analysis.estimatedDuration})
            </span>
          </div>
          <p className="text-xs font-medium text-[#F1F5F6] leading-relaxed">
            {analysis.overallScoreWhyItWorked}
          </p>
          <p className="text-[11px] text-[#9FB3BE] leading-snug">{analysis.summary}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 space-y-0.5">
            <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.k01VisualHook')}</div>
            <p className="text-[11px] text-[#E2EBEE] leading-snug">
              {analysis.hookDeconstruction.visualHook}
            </p>
          </div>
          <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 space-y-0.5">
            <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.k02SpokenHook')}</div>
            <p className="text-[11px] text-[#E2EBEE] leading-snug">
              {analysis.hookDeconstruction.spokenHook}
            </p>
          </div>
          <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 space-y-0.5">
            <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.k03OnScreenText')}</div>
            <p className="text-[11px] text-[#E2EBEE] leading-snug">
              {analysis.hookDeconstruction.onScreenTextStyle}
            </p>
          </div>
          <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-2.5 space-y-0.5">
            <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.k04AudioAmpSfx')}</div>
            <p className="text-[11px] text-[#E2EBEE] leading-snug">
              {analysis.hookDeconstruction.audioAndSfxHook}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'pacing') {
    return (
      <div className="space-y-3" data-testid="analyzer-dock-panel-pacing">
        {/* Cut-Rhythm & Retention ECG Waveform + Clone Pacing + NLE Export */}
        {pacingProfile && (
          <div className="rounded-lg border border-[#1E2E37] bg-[#090F13] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1 text-[#2BB3C0] font-semibold">
                  <Activity className="w-3.5 h-3.5" />{t('visual:videoAnalyzerDock.cutRhythmEcg')}</span>
                <span className="px-2 py-0.5 bg-[#0D161C] border border-[#24353F] rounded text-[#F1F5F6]">
                  {pacingProfile.pacingVerdict}
                </span>
                <span className="text-[#38bdf8] tabular-nums">
                  {pacingProfile.avgShotLengthSec}{t('visual:videoAnalyzerDock.sAvgCut')}{' '}{pacingProfile.cutsPerMinute}{t('visual:videoAnalyzerDock.cutsMin')}</span>
                <span className="text-[#7DE3ED] tabular-nums">
                  {pacingProfile.hookCutsFirst3Sec}{t('visual:videoAnalyzerDock.hookCutsLt3s')}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="analyzer-export-fcpxml-btn"
                  onClick={() => handleExportCutMap('fcpxml')}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-mono font-semibold text-[#7DE3ED] bg-[#0F242D] hover:bg-[#173642] border border-[#2BB3C0]/45 rounded cursor-pointer"
                >
                  <Film className="w-3 h-3" />{t('visual:videoAnalyzerDock.resolveFcpxml')}</button>
                <button
                  type="button"
                  onClick={() => handleExportCutMap('edl')}
                  className="px-2 py-1 text-[10px] font-mono text-[#C6D4DB] bg-[#0D1418] hover:bg-[#142027] border border-[#24353F] rounded cursor-pointer"
                >{t('visual:videoAnalyzerDock.edl')}</button>
                <button
                  type="button"
                  onClick={() => handleExportCutMap('srt')}
                  className="px-2 py-1 text-[10px] font-mono text-[#C6D4DB] bg-[#0D1418] hover:bg-[#142027] border border-[#24353F] rounded cursor-pointer"
                >{t('visual:videoAnalyzerDock.srt')}</button>
              </div>
            </div>

            {/* Interactive 48-Bar Pacing ECG */}
            <div className="h-14 flex items-end gap-[2px] pt-1">
              {pacingProfile.points.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={!hasLiveVideo}
                  onClick={() => onSeekVideoTo(pt.timeSec)}
                  title={`${pt.timeSec}s · ${pt.label || `Energy ${pt.energy}%`}`}
                  style={{ height: `${Math.max(12, pt.energy)}%` }}
                  className={`flex-1 rounded-t-xs transition-colors ${
                    pt.isCut
                      ? 'bg-[#38bdf8] hover:bg-[#7dd3fc]'
                      : 'bg-[#1D3B47] hover:bg-[#2BB3C0]'
                  } ${hasLiveVideo ? 'cursor-pointer' : 'cursor-default'}`}
                />
              ))}
            </div>

            {/* Clone This Pacing Actions */}
            {(onClonePacingToStoryboard || onClonePacingToScript) && (
              <div className="pt-2 border-t border-[#18252E] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={cloneTopic}
                  onChange={(e) => setCloneTopic(e.target.value)}
                  placeholder={t('visual:videoAnalyzerDock.optionalTopicForClonedCadence')}
                  className="flex-1 min-w-[180px] px-2.5 py-1 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                />
                {onClonePacingToStoryboard && (
                  <button
                    type="button"
                    data-testid="clone-pacing-storyboard-btn"
                    onClick={() => onClonePacingToStoryboard(analysis, cloneTopic)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Clapperboard className="w-3 h-3" />{t('visual:videoAnalyzerDock.cloneToStoryboard')}</button>
                )}
                {onClonePacingToScript && (
                  <button
                    type="button"
                    data-testid="clone-pacing-script-btn"
                    onClick={() => onClonePacingToScript(analysis, cloneTopic)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />{t('visual:videoAnalyzerDock.cloneToScript')}</button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="rounded border border-[#1B2A33] bg-[#0B1217] p-2">
              <dt className="text-[10px] font-mono uppercase text-[#7D939E]">{t('visual:videoAnalyzerDock.cutCadence')}</dt>
              <dd className="mt-0.5 text-[11px] text-[#E2EBEE] leading-snug">
                {analysis.pacingAndEditing.averageCutCadence}
              </dd>
            </div>
            <div className="rounded border border-[#1B2A33] bg-[#0B1217] p-2">
              <dt className="text-[10px] font-mono uppercase text-[#7D939E]">{t('visual:videoAnalyzerDock.bRollRatio')}</dt>
              <dd className="mt-0.5 text-[11px] text-[#E2EBEE] leading-snug">
                {analysis.pacingAndEditing.bRollRatio}
              </dd>
            </div>
            <div className="rounded border border-[#1B2A33] bg-[#0B1217] p-2">
              <dt className="text-[10px] font-mono uppercase text-[#7D939E]">{t('visual:videoAnalyzerDock.cameraAmpLighting')}</dt>
              <dd className="mt-0.5 text-[11px] text-[#E2EBEE] leading-snug">
                {analysis.pacingAndEditing.cameraAndLighting}
              </dd>
            </div>
            <div className="rounded border border-[#1B2A33] bg-[#0B1217] p-2">
              <dt className="text-[10px] font-mono uppercase text-[#7D939E]">{t('visual:videoAnalyzerDock.soundAmpMusic')}</dt>
              <dd className="mt-0.5 text-[11px] text-[#E2EBEE] leading-snug">
                {analysis.pacingAndEditing.soundDesignAndMusic}
              </dd>
            </div>
          </dl>

          <div className="space-y-1.5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:videoAnalyzerDock.retentionTriggersDetected')}</div>
            <ul className="space-y-1.5">
              {analysis.pacingAndEditing.retentionTriggers.map((trigger, i) => (
                <li
                  key={i}
                  className="text-[11px] text-[#E2EBEE] bg-[#090F13] border border-[#1E2E37] rounded px-2.5 py-1.5 leading-snug"
                >
                  <span className="font-mono text-[10px] text-[#38bdf8] mr-1.5">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  {trigger}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  if (activeGroup === 'shots') {
    return (
      <div className="space-y-2" data-testid="analyzer-dock-panel-shots">
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#7D939E]">
          <span>
            {analysis.shotByShot.length}{t('visual:videoAnalyzerDock.beatsDissected')}{hasLiveVideo ? t('visual:auto.tapAnyTimestampToJump') : ''}
          </span>
        </div>
        <div className="flex items-stretch gap-2 overflow-x-auto pb-1 no-scrollbar">
          {analysis.shotByShot.map((shot, idx) => {
            const seekSec = parseTimestampToSeconds(shot.timestamp);
            return (
              <div
                key={idx}
                className="shrink-0 w-[250px] sm:w-[275px] bg-[#090F13] border border-[#1E2E37] rounded-lg p-2.5 space-y-1.5 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#18252E] pb-1.5">
                  <button
                    type="button"
                    disabled={!hasLiveVideo || seekSec === null}
                    onClick={() => {
                      if (seekSec !== null) onSeekVideoTo(seekSec);
                    }}
                    title={hasLiveVideo ? t('visual:auto.jumpMonitorTo', { v1: shot.timestamp }) : shot.timestamp}
                    className={`inline-flex items-center gap-1 font-mono text-[11px] tabular-nums rounded px-1.5 py-0.5 ${
                      hasLiveVideo && seekSec !== null
                        ? 'bg-[#10242D] text-[#7DE3ED] hover:bg-[#2BB3C0] hover:text-[#070B0E] cursor-pointer transition-colors'
                        : 'text-[#2BB3C0]'
                    }`}
                  >
                    {hasLiveVideo && seekSec !== null && <Play className="w-2.5 h-2.5" />}
                    <span>{shot.timestamp}</span>
                  </button>
                  <span className="text-[10px] font-semibold text-[#38bdf8] truncate">
                    {shot.shotType}
                  </span>
                </div>
                <div className="space-y-1 text-[11px] leading-snug">
                  <p className="text-[#E2EBEE] line-clamp-2">
                    <span className="text-[#7D939E] font-semibold">{t('visual:videoAnalyzerDock.visual')}{' '}</span>
                    {shot.visualDetail}
                  </p>
                  <p className="text-[#A2B3BC] line-clamp-2">
                    <span className="text-[#7D939E] font-semibold">{t('visual:videoAnalyzerDock.audio')}{' '}</span>
                    {shot.audioAndText}
                  </p>
                  <p className="text-[#C6D4DB] line-clamp-2">
                    <span className="text-[#7D939E] font-semibold">{t('visual:videoAnalyzerDock.why')}{' '}</span>
                    {shot.retentionPurpose}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (activeGroup === 'adapt') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2" data-testid="analyzer-dock-panel-adapt">
        {analysis.brandAdaptationChecklist.map((item, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-[#1B2A33] bg-[#0B1217] p-2.5 space-y-1.5"
          >
            <div className="flex items-start gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0 mt-0.5" />
              <div>
                <div className="text-[10px] font-mono text-[#7D939E]">{t('visual:videoAnalyzerDock.winningElement')}</div>
                <p className="text-xs font-medium text-[#E2EBEE] leading-snug">
                  {item.elementFromVideo}
                </p>
              </div>
            </div>
            <div className="pl-5">
              <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.applyToYourChannel')}</div>
              <p className="text-[11px] text-[#C6D4DB] leading-snug">
                {(item as { howToApplyToChannel?: string; howToApplyToRevencoFilm?: string }).howToApplyToChannel ||
                  item.howToApplyToRevencoFilm}
              </p>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (activeGroup === 'ideas') {
    return (
      <div
        className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 items-stretch"
        data-testid="analyzer-dock-panel-ideas"
      >
        {analysis.adaptedIdeas.map((idea, idx) => {
          const isDrafting = draftingIdeaId === idea.id;
          return (
            <article
              key={idea.id || idx}
              className="bg-[#0B1217] border border-[#1C2A32] rounded-lg p-3 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono text-[#2BB3C0]">{t('visual:videoAnalyzerDock.pitch')}{String(idx + 1).padStart(2, '0')} · {idea.targetLength}
                </div>
                <h3 className="text-sm font-bold text-[#F1F5F6] leading-snug">{idea.title}</h3>
                <p className="text-[11px] text-[#9FB3BE] line-clamp-2">{idea.subtitle}</p>
                <p className="text-[11px] text-[#D7E2E7] pt-1 border-t border-[#18252E] line-clamp-2">
                  <span className="text-[#7D939E] font-semibold">{t('visual:videoAnalyzerDock.hook')}{' '}</span>
                  {idea.contrarianAngle}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={draftingIdeaId !== null}
                  onClick={() =>
                    void onDraftFromIdea(
                      idea,
                      targetSeconds,
                      `Adapted from analyzed viral video "${analysis.fileName}". Key winning mechanics: ${analysis.overallScoreWhyItWorked}`
                    )
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isDrafting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />{t('visual:videoAnalyzerDock.drafting')}</>
                  ) : (
                    <>{t('visual:videoAnalyzerDock.draft')}{targetSeconds}s
                      <ArrowRight className="w-3 h-3" />
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onSendIdeaToBrainstorm(idea, targetSeconds)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-[#D7E2E7] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded transition-colors cursor-pointer whitespace-nowrap"
                >{t('visual:videoAnalyzerDock.brainstorm')}</button>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return null;
};
