import React, { useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { motion } from 'motion/react';
import { GenerationStepProgress } from './GenerationStepProgress';
import {
  BarChart3,
  Check,
  ChevronDown,
  Clapperboard,
  Copy,
  FileText,
  Gauge,
  Loader2,
  MessageSquareText,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ProductionFormat,
  ProductionSettings,
  ScriptBlueprint,
  ScriptLearningInsight,
  ScriptPerformanceLog,
  StyleDNA,
  TextHookOption,
} from '../types/script';
import {
  ALL_PRODUCTION_FORMATS,
  PRODUCTION_FORMAT_META,
} from '../utils/productionFormatUtils';
import { VIDEO_LENGTH_PRESETS, type ScriptPaceReport } from '../utils/scriptUtils';
import type { VideoTaxonomyUiState } from '../constants/videoTaxonomy';
import {
  buildCreativeBriefSummaryItems,
  type DesktopInspectorTab,
} from '../utils/scriptStudioUtils';
import { extractPointsFromScript, type CaptionListStyle } from '../utils/captionUtils';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ObsidianSelect } from './ObsidianSelect';
import { VideoTaxonomySelectorBar } from './VideoTaxonomySelectorBar';
import { BeatTimelineBar } from './BeatTimelineBar';
import { MatchedSfxPackBar } from './MatchedSfxPackBar';
import { AttachedVisualNotesStrip } from './AttachedVisualNotesStrip';
import { InstagramCaptionToolbar } from './InstagramCaptionToolbar';
import { GravityEditPromptCard } from './GravityEditPromptCard';
import {
  PerformanceLogCard,
} from './PerformanceLogCard';
import {
  serializeScriptForPerformanceAnalysis,
  type AnalyzeScriptPerformanceInput,
} from './ScriptLearningAnalyzerSection';

interface ScriptStudioDesktopInspectorProps {
  script: ScriptBlueprint;
  activeTab: DesktopInspectorTab;
  onChangeTab: (tab: DesktopInspectorTab) => void;
  activeFormat: ProductionFormat;
  activeStyle: StyleDNA;
  availableStyleProfiles: StyleDNA[];
  onSelectStyle?: (id: string) => void;
  scriptTargetSeconds: number;
  taxonomyState: VideoTaxonomyUiState;
  onChangeTaxonomyState: (next: VideoTaxonomyUiState) => void;
  onFieldChange: <K extends keyof ScriptBlueprint>(field: K, value: ScriptBlueprint[K]) => void;
  onStudioSetupChange: (field: 'framingAndLighting' | 'bRollNeeded', value: string) => void;
  onOpenBriefModal: () => void;
  // Tab 2: Shoot & SFX
  paceReport: ScriptPaceReport | null;
  focusedPaceBeatId: string | null;
  onFocusPaceBeat: (beatId: string) => void;
  onReorderBeats: (fromIndex: number, toIndex: number) => void;
  onResizeBeatDuration: (beatId: string, nextSeconds: number) => void;
  isGeneratingHooks: boolean;
  hooksError: string | null;
  copiedHookId: string | null;
  onGenerateTextHooks: () => Promise<void>;
  onApplyTextHook: (text: string) => void;
  onCopyTextHook: (hook: TextHookOption) => Promise<void>;
  matchedSfxInput: { contentText: string; explicitCues: string[]; packTitle: string };
  onOpenSfxVault?: () => void;
  activeProfileId?: string;
  imageNotesRefreshKey: number;
  onOpenImageNoteForScript?: (scriptId: string, scriptTitle: string) => void;
  // Tab 3: Caption & Edit
  captionTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  copiedCaption: boolean;
  onCopyCaption: () => Promise<void>;
  defaultCaptionListStyle: CaptionListStyle;
  savedCtas: Array<{ id: string; label?: string; text: string }>;
  creatorHandle?: string;
  productionSettings: ProductionSettings;
  ultraEcoMode: boolean;
  editingSoftware?: string;
  onUpdateScript: (script: ScriptBlueprint) => void;
  onUpdateProductionSettings?: (next: ProductionSettings) => void;
  activeScriptLearning: ScriptLearningInsight | null;
  isAnalyzingScriptPerformance: boolean;
  scriptAnalysisError: string | null;
  onAnalyzeScriptPerformance?: (input: AnalyzeScriptPerformanceInput) => Promise<void>;
  /** Optional close button handler when rendered inside slide-over drawer on tablet */
  onCloseDrawer?: () => void;
  /** When true, rendered inside Wave 1 MobileSheet (skips redundant outer chrome/header and lets MobileSheet scroll) */
  embeddedInSheet?: boolean;
}

const INSPECTOR_TABS: Array<{
  id: DesktopInspectorTab;
  label: string;
  Icon: React.FC<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'brief', label: 'Brief', Icon: FileText },
  { id: 'shoot', label: 'Shot List', Icon: Clapperboard },
  { id: 'caption', label: 'Caption', Icon: MessageSquareText },
  { id: 'edit', label: 'Edit', Icon: SlidersHorizontal },
  { id: 'results', label: 'Results', Icon: BarChart3 },
];

export const ScriptStudioDesktopInspector: React.FC<ScriptStudioDesktopInspectorProps> = ({
  script,
  activeTab,
  onChangeTab,
  activeFormat,
  activeStyle,
  availableStyleProfiles,
  onSelectStyle,
  scriptTargetSeconds,
  taxonomyState,
  onChangeTaxonomyState,
  onFieldChange,
  onStudioSetupChange,
  onOpenBriefModal,
  paceReport,
  focusedPaceBeatId,
  onFocusPaceBeat,
  onReorderBeats,
  onResizeBeatDuration,
  isGeneratingHooks,
  hooksError,
  copiedHookId,
  onGenerateTextHooks,
  onApplyTextHook,
  onCopyTextHook,
  matchedSfxInput,
  onOpenSfxVault,
  activeProfileId,
  imageNotesRefreshKey,
  onOpenImageNoteForScript,
  captionTextareaRef,
  copiedCaption,
  onCopyCaption,
  defaultCaptionListStyle,
  savedCtas,
  creatorHandle,
  productionSettings,
  ultraEcoMode,
  editingSoftware,
  onUpdateScript,
  onUpdateProductionSettings,
  activeScriptLearning,
  isAnalyzingScriptPerformance,
  scriptAnalysisError,
  onAnalyzeScriptPerformance,
  onCloseDrawer,
  embeddedInSheet = false,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [paceExpanded, setPaceExpanded] = useState(false);

  const brief = script.creativeBrief;
  const briefAnswers = buildCreativeBriefSummaryItems(brief);
  const captionCharCount = (script.caption || '').length;

  return (
    <aside
      data-testid="desktop-script-inspector"
      aria-label={t('studio:desktopInspector.scriptStudioInspector')}
      className={
        embeddedInSheet
          ? 'flex flex-col bg-transparent min-w-0 max-w-full overflow-x-clip'
          : onCloseDrawer
            ? 'h-full flex flex-col bg-[#090F13] overflow-hidden'
            : 'sticky top-4 max-h-[calc(100dvh-2rem)] flex flex-col rounded-xl border border-white/[0.08] bg-[#090F13] overflow-hidden'
      }
    >
      {/* Optional Drawer Header on Tablet */}
      {onCloseDrawer && !embeddedInSheet && (
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08] bg-[#0B1217] shrink-0">
          <span className="text-xs font-mono uppercase tracking-[0.12em] text-[#A2B3BC]">
            {t('studio:desktopInspector.scriptInspector')}
          </span>
          <button
            type="button"
            data-testid="inspector-drawer-close-btn"
            onClick={onCloseDrawer}
            aria-label={t('studio:desktopInspector.closeInspector')}
            className="p-1.5 rounded-lg text-[#8CA0AB] hover:text-[#F1F5F6] hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 5 Crisp Single-Row Segmented Tabs (>= 44px touch target on mobile, zero horizontal overflow) */}
      <div
        role="tablist"
        aria-label={t('studio:desktopInspector.inspectorSections')}
        className={
          embeddedInSheet
            ? 'sticky top-0 z-10 mx-0 px-1 py-1 mb-3 grid grid-cols-5 rounded-xl border border-white/[0.08] bg-[#11151B]/95 backdrop-blur-md gap-1 shrink-0'
            : 'grid grid-cols-5 border-b border-white/[0.08] bg-[#0B1217] p-1 gap-0.5 shrink-0'
        }
      >
        {INSPECTOR_TABS.map(({ id, label, Icon }) => {
          const isSelected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              data-testid={`inspector-tab-${id}`}
              onClick={() => onChangeTab(id)}
              className={`min-w-0 min-h-[44px] md:min-h-0 inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 px-0.5 py-1.5 sm:px-1 sm:py-2 text-[10px] xl:text-[10.5px] leading-none rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'bg-[#14232C] text-[#F1F5F6] border border-[#2BB3C0]/45 font-semibold'
                  : 'text-[#8CA0AB] hover:text-[#F1F5F6] border border-transparent font-medium'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 sm:w-3 sm:h-3 shrink-0 ${
                  isSelected ? 'text-[#2BB3C0]' : 'text-[#6D828D]'
                }`}
                aria-hidden={true}
              />
              <span className="truncate max-w-full">
                {t(`studio:desktopInspector.tabs.${id}`, { defaultValue: label })}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Tab Content */}
      <div
        className={
          embeddedInSheet
            ? 'space-y-5 min-w-0 overflow-x-clip pb-2'
            : 'flex-1 overflow-y-auto overflow-x-clip p-4 space-y-5'
        }
      >
        {/* TAB 1: Brief & DNA */}
        {activeTab === 'brief' && (
          <div data-testid="inspector-panel-brief" className="space-y-5">
            {brief ? (
              <section className="space-y-3 pb-4 border-b border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                    {t('studio:desktopInspector.creativeBrief')}
                  </div>
                  <button
                    type="button"
                    data-testid="inspector-edit-brief-btn"
                    onClick={onOpenBriefModal}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#7DE3ED] bg-[#10242A] hover:bg-[#153139] border border-[#2BB3C0]/40 rounded-md cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>{t('studio:desktopInspector.editBriefRegenerate')}</span>
                  </button>
                </div>

                {brief.referenceBlueprint && (
                  <div className="rounded-lg bg-[#0D1418] border border-white/[0.07] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#8CA0AB]">
                      <span className="font-semibold text-[#38bdf8]">
                        {brief.referenceReel?.creatorHandle
                          ? t('studio:auto.structureFrom', { v1: brief.referenceReel.creatorHandle.replace(/^@+/, '') })
                          : t('studio:auto.referenceBlueprint')}
                      </span>
                      <span className="font-mono tabular-nums text-[#7D939E]">
                        {brief.targetDurationSec}s
                      </span>
                    </div>
                    {brief.referenceBlueprint.whyItWorked && (
                      <p className="text-xs leading-relaxed text-[#C6D4DB]">
                        {brief.referenceBlueprint.whyItWorked}
                      </p>
                    )}
                    {brief.referenceBlueprint.beatRhythm &&
                      brief.referenceBlueprint.beatRhythm.length > 0 && (
                        <p className="text-[11px] font-mono text-[#7D939E] leading-relaxed">
                          {brief.referenceBlueprint.beatRhythm.join(' → ')}
                        </p>
                      )}
                  </div>
                )}

                {briefAnswers.length > 0 && (
                  <dl className="space-y-2">
                    {briefAnswers.map((item) => (
                      <div key={item.key} className="space-y-0.5">
                        <dt className="text-[11px] font-medium text-[#7D939E]">{item.label}</dt>
                        <dd className="text-xs text-[#E2EBEE] leading-snug">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            ) : (
              <section className="rounded-lg bg-[#0D1418] border border-white/[0.07] p-3.5 space-y-2">
                <div className="text-xs font-semibold text-[#F1F5F6]">
                  {t('studio:desktopInspector.noCreativeBriefLinked')}
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {t('studio:desktopInspector.launchA5QuestionGuidedBrief')}
                </p>
                <button
                  type="button"
                  onClick={onOpenBriefModal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('studio:desktopInspector.openGuidedBrief')}</span>
                </button>
              </section>
            )}

            {/* Compact Script Settings */}
            <section className="space-y-3.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                {t('studio:desktopInspector.scriptSettings')}
              </div>

              <div>
                <label
                  htmlFor="inspector-script-goal"
                  className="block text-xs font-medium text-[#A2B3BC] mb-1"
                >
                  {t('studio:desktopInspector.episodeGoal')}
                </label>
                <AutoResizeTextarea
                  id="inspector-script-goal"
                  rows={2}
                  value={script.goal}
                  onChange={(e) => onFieldChange('goal', e.target.value)}
                  placeholder={t('studio:desktopInspector.whatSingleOutcomeShouldThisEpisode')}
                  className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#4B606B] bg-[#0D1418] border border-white/[0.08] rounded-lg leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div>
                <label
                  htmlFor="inspector-target-length"
                  className="block text-xs font-medium text-[#A2B3BC] mb-1"
                >
                  {t('studio:desktopInspector.targetLength')}
                </label>
                <input
                  id="inspector-target-length"
                  type="text"
                  value={script.targetLength}
                  onChange={(e) => onFieldChange('targetLength', e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums text-[#F1F5F6] bg-[#0D1418] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {VIDEO_LENGTH_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onFieldChange('targetLength', `~${sec} seconds`)}
                      className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border cursor-pointer transition-colors ${
                        scriptTargetSeconds === sec
                          ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                          : 'bg-[#0D1418] text-[#8CA0AB] border-white/[0.08] hover:border-[#2BB3C0]'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <span className="block text-xs font-medium text-[#A2B3BC] mb-1">
                    {t('studio:desktopInspector.productionFormat')}
                  </span>
                  <ObsidianSelect
                    ariaLabel={t('studio:ariaLabels.productionFormat')}
                    data-testid="studio-format-select-desktop"
                    size="sm"
                    value={activeFormat}
                    onChange={(nextVal) =>
                      onFieldChange('productionFormat', nextVal as ProductionFormat)
                    }
                    options={ALL_PRODUCTION_FORMATS.map((fmtId) => ({
                      value: fmtId,
                      label: PRODUCTION_FORMAT_META[fmtId].label,
                    }))}
                    className="text-xs"
                  />
                </div>

                {availableStyleProfiles.length > 0 && (
                  <div>
                    <span className="block text-xs font-medium text-[#A2B3BC] mb-1">
                      {t('studio:desktopInspector.scriptStyle')}
                    </span>
                    <ObsidianSelect
                      ariaLabel={t('studio:ariaLabels.scriptStyle')}
                      data-testid="studio-style-select"
                      size="sm"
                      value={activeStyle.id}
                      onChange={(nextVal) => onSelectStyle?.(nextVal)}
                      options={availableStyleProfiles.map((profile) => ({
                        value: profile.id,
                        label: profile.name,
                      }))}
                      className="text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="pt-1">
                <VideoTaxonomySelectorBar
                  testIdPrefix="script-studio-taxonomy"
                  value={taxonomyState}
                  onChange={onChangeTaxonomyState}
                  stacked
                />
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: Shoot & SFX */}
        {activeTab === 'shoot' && (
          <div data-testid="inspector-panel-shoot" className="space-y-5">
            {/* Compact Visual Pace Meter */}
            {paceReport && paceReport.beats.length > 0 && (
              <section
                data-testid="script-pace-indicator"
                className="rounded-lg bg-[#0D1418] border border-white/[0.08] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Gauge
                      className={`w-3.5 h-3.5 shrink-0 ${
                        paceReport.draggingCount > 0
                          ? 'text-[#F87171]'
                          : paceReport.overallStatus === 'tight'
                            ? 'text-[#2BB3C0]'
                            : 'text-[#34D399]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold text-[#F1F5F6] whitespace-nowrap">
                      {paceReport.draggingCount > 0
                        ? `${paceReport.draggingCount} slow`
                        : paceReport.overallStatus === 'tight'
                          ? t('studio:auto.tightPace')
                          : t('studio:auto.lockedPace')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#8CA0AB] shrink-0">
                    <span>
                      ~{paceReport.totalEstimatedSeconds}s / {paceReport.targetSeconds}s
                    </span>
                    {paceReport.draggingCount > 0 && (
                      <button
                        type="button"
                        aria-expanded={paceExpanded}
                        onClick={() => setPaceExpanded((prev) => !prev)}
                        className="inline-flex items-center gap-0.5 text-[#FCA5A5] hover:text-white cursor-pointer"
                      >
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${
                            paceExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto pb-0.5">
                  <BeatTimelineBar
                    beats={paceReport.beats}
                    rawTimeline={script.timeline}
                    targetSeconds={paceReport.targetSeconds}
                    totalEstimatedSeconds={paceReport.totalEstimatedSeconds}
                    focusedBeatId={focusedPaceBeatId}
                    onFocusBeat={onFocusPaceBeat}
                    onReorderBeats={onReorderBeats}
                    onResizeBeatDuration={onResizeBeatDuration}
                  />
                </div>

                {paceReport.draggingCount > 0 && paceExpanded && (
                  <ul className="pt-1 space-y-1 text-[11px] text-[#FECACA] border-t border-white/[0.06]">
                    {paceReport.beats
                      .filter((b) => b.status === 'dragging')
                      .map((b) => (
                        <li key={b.beatId}>
                          <button
                            type="button"
                            onClick={() => onFocusPaceBeat(b.beatId)}
                            className="font-mono font-semibold text-[#F87171] hover:underline cursor-pointer mr-1"
                          >
                            [{b.section} · ~{b.estimatedSeconds}s]
                          </button>
                          <span>{b.reason}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </section>
            )}

            {/* Framing, Lighting & B-Roll Checklist */}
            <section className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                {t('studio:desktopInspector.framingLightingBRoll')}
              </div>
              <div>
                <label
                  htmlFor="inspector-studio-framing"
                  className="block text-xs font-medium text-[#A2B3BC] mb-1"
                >
                  {t('studio:desktopInspector.framingLighting')}
                </label>
                <AutoResizeTextarea
                  id="inspector-studio-framing"
                  rows={2}
                  value={script.studioSetup.framingAndLighting}
                  onChange={(e) => onStudioSetupChange('framingAndLighting', e.target.value)}
                  placeholder={t('studio:desktopInspector.cameraPlacementLensAndKeyLight')}
                  className="w-full px-3 py-2 text-xs text-[#E2EBEE] placeholder:text-[#4B606B] bg-[#0D1418] border border-white/[0.08] rounded-lg leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
              <div>
                <label
                  htmlFor="inspector-studio-broll"
                  className="block text-xs font-medium text-[#A2B3BC] mb-1"
                >
                  {t('studio:desktopInspector.bRollChecklist')}
                </label>
                <AutoResizeTextarea
                  id="inspector-studio-broll"
                  rows={2}
                  value={script.studioSetup.bRollNeeded}
                  onChange={(e) => onStudioSetupChange('bRollNeeded', e.target.value)}
                  placeholder={t('studio:desktopInspector.cutawaysOrPropsToGrabBefore')}
                  className="w-full px-3 py-2 text-xs text-[#E2EBEE] placeholder:text-[#4B606B] bg-[#0D1418] border border-white/[0.08] rounded-lg leading-relaxed focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </section>

            {/* On-Screen Hook Alternatives */}
            {activeFormat !== 'cinematic_visual' && (
              <section data-testid="text-hooks-picker" className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB]">
                    {t('studio:desktopInspector.onScreenHookOptions')}
                  </div>
                  <button
                    type="button"
                    disabled={isGeneratingHooks}
                    onClick={() => void onGenerateTextHooks()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isGeneratingHooks ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Wand2 className="w-3 h-3" />
                    )}
                    <span>
                      {isGeneratingHooks
                        ? 'Generating...'
                        : script.textHooks && script.textHooks.length > 0
                          ? t('studio:briefInterview.refresh')
                          : t('studio:auto.k6HookStyles')}
                    </span>
                  </button>
                </div>

                {hooksError && (
                  <p role="alert" className="text-xs text-[#FCA5A5]">
                    {hooksError}
                  </p>
                )}

                <GenerationStepProgress
                  flow="viral_hooks"
                  active={isGeneratingHooks}
                  variant="compact"
                />

                {script.textHooks && script.textHooks.length > 0 ? (
                  <div
                    className={`space-y-1.5 transition-opacity duration-200 ${
                      isGeneratingHooks ? 'opacity-45 pointer-events-none' : 'opacity-100'
                    }`}
                  >
                    {script.textHooks.map((hook, idx) => {
                      const currentBeatHook = (script.timeline[0]?.onScreenText || '')
                        .trim()
                        .toLowerCase();
                      const isActive = currentBeatHook === hook.text.trim().toLowerCase();
                      const isCopied = copiedHookId === hook.id;
                      return (
                        <motion.div
                          key={hook.id}
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22, delay: idx * 0.04 }}
                          role="button"
                          tabIndex={0}
                          data-testid={`text-hook-card-${hook.id}`}
                          onClick={() => onApplyTextHook(hook.text)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onApplyTextHook(hook.text);
                            }
                          }}
                          className={`p-2.5 rounded-lg border transition-colors cursor-pointer space-y-1 ${
                            isActive
                              ? 'bg-[#13222B] border-[#38bdf8]/70'
                              : 'bg-[#0D1418] border-white/[0.08] hover:border-[#2BB3C0]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                            <span className={isActive ? 'text-[#38bdf8] font-semibold' : 'text-[#2BB3C0]'}>
                              {hook.label}
                              {isActive ? t('studio:auto.activeInBeat01') : ''}
                            </span>
                            <button
                              type="button"
                              aria-label={t('studio:desktopInspector.copyHook')}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onCopyTextHook(hook);
                              }}
                              className="p-0.5 text-[#7D939E] hover:text-[#F1F5F6] cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3 text-[#34D399]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                          <div className="text-xs font-medium text-[#F1F5F6] leading-snug">
                            {hook.text}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#7D939E]">
                    {t('studio:desktopInspector.activeBeat01Text')}{' '}
                    <span className="font-mono text-[#E2EBEE]">
                      {script.timeline[0]?.onScreenText || t('studio:auto.notSet')}
                    </span>
                  </p>
                )}
              </section>
            )}

            {/* Matched SFX Pack Bar */}
            <MatchedSfxPackBar
              contentText={matchedSfxInput.contentText}
              explicitCues={matchedSfxInput.explicitCues}
              packTitle={matchedSfxInput.packTitle}
              onOpenVault={onOpenSfxVault}
              testIdPrefix="script-studio-matched-sfx"
            />

            {/* Attached Visual Notes */}
            {activeProfileId && onOpenImageNoteForScript && (
              <AttachedVisualNotesStrip
                profileId={activeProfileId}
                targetType="script"
                targetId={script.id}
                targetLabel={script.title || 'Untitled Script'}
                refreshKey={imageNotesRefreshKey}
                onAddImageNote={() =>
                  onOpenImageNoteForScript(script.id, script.title || 'Untitled Script')
                }
                testIdPrefix="script-studio-visual-notes"
              />
            )}
          </div>
        )}

        {/* TAB 3: Dedicated Social Caption Workspace */}
        {activeTab === 'caption' && (
          <div data-testid="inspector-panel-caption" className="space-y-4">
            <section className="space-y-3">
              {/* Clean Caption Header: Title + Live Char Counter + Primary Amber Copy for IG */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#F1F5F6]">
                    {t('studio:desktopInspector.socialCaption')}
                  </h3>
                  <span
                    data-testid="inspector-caption-char-count"
                    className={`text-[11px] font-mono tabular-nums ${
                      captionCharCount > 2200
                        ? 'text-[#FCA5A5]'
                        : captionCharCount > 1800
                          ? 'text-[#7dd3fc]'
                          : 'text-[#7D939E]'
                    }`}
                  >
                    {captionCharCount} / 2200
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="inspector-copy-for-ig-btn"
                  onClick={() => void onCopyCaption()}
                  disabled={!script.caption?.trim()}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] rounded-lg cursor-pointer transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  {copiedCaption ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('studio:desktopInspector.copiedForIg')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('studio:desktopInspector.copyForIg')}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Spacious Auto-Sizing Caption Textarea */}
              <label htmlFor="inspector-script-caption" className="sr-only">
                {t('studio:desktopInspector.socialCaption2')}
              </label>
              <AutoResizeTextarea
                id="inspector-script-caption"
                ref={captionTextareaRef}
                rows={7}
                value={script.caption}
                onChange={(e) => onFieldChange('caption', e.target.value)}
                placeholder={t('studio:desktopInspector.pasteReadyCaptionBulletsCtaAnd')}
                className="w-full px-3.5 py-3 text-[13px] text-[#E6EEF2] placeholder:text-[#526570] leading-relaxed bg-[#0D1418] border border-white/[0.1] rounded-xl focus:outline-none focus:border-[#2BB3C0]"
              />

              {/* Organized Action Bar Below */}
              <InstagramCaptionToolbar
                value={script.caption}
                onChange={(nextCaption) => onFieldChange('caption', nextCaption)}
                textareaRef={captionTextareaRef}
                defaultHook={
                  script.title?.trim() ||
                  script.timeline[0]?.spokenScript?.trim() ||
                  script.timeline[0]?.onScreenText?.trim() ||
                  ''
                }
                sourceBuildLabel="Build from Beats"
                onBuildFromSource={() => extractPointsFromScript(script)}
                defaultListStyle={defaultCaptionListStyle}
                savedCtas={savedCtas}
                creatorHandle={creatorHandle}
                testIdPrefix="script-ig-caption"
                compactInspector
              />
            </section>
          </div>
        )}

        {/* TAB 4: Dedicated Edit Guide & Gravity Prompt */}
        {activeTab === 'edit' && (
          <div data-testid="inspector-panel-edit" className="space-y-4">
            <GravityEditPromptCard
              script={script}
              effectiveTotalSeconds={paceReport?.totalEstimatedSeconds ?? 0}
              productionSettings={productionSettings}
              ultraEcoMode={ultraEcoMode}
              editingSoftware={editingSoftware}
              compactInspector
              onUpdateScript={onUpdateScript}
              onUpdateProductionSettings={onUpdateProductionSettings}
            />
          </div>
        )}

        {/* TAB 5: Dedicated Published Reel Results & AI Learning Lab */}
        {activeTab === 'results' && (
          <div data-testid="inspector-panel-results" className="space-y-4">
            <PerformanceLogCard
              script={script}
              activeProfileId={activeProfileId}
              existingLearning={activeScriptLearning}
              isAnalyzingWithAI={isAnalyzingScriptPerformance}
              analyzeError={scriptAnalysisError}
              compactInspector
              onSavePerformanceLog={(log: ScriptPerformanceLog) => {
                const hasRealMetrics =
                  Boolean(log.publishedReelUrl) ||
                  (log.views ?? 0) > 0 ||
                  (log.likes ?? 0) > 0 ||
                  (log.comments ?? 0) > 0 ||
                  (log.saves ?? 0) > 0 ||
                  (log.followersGained ?? 0) > 0;
                onUpdateScript({
                  ...script,
                  performanceLog: log,
                  productionStage: hasRealMetrics ? 'posted' : script.productionStage,
                  updatedAt: new Date().toISOString(),
                });
              }}
              onAnalyzeWithAI={
                onAnalyzeScriptPerformance
                  ? async (log: ScriptPerformanceLog) => {
                      await onAnalyzeScriptPerformance({
                        sourceScriptId: script.id,
                        title: script.title || 'Analyzed Script',
                        scriptText: serializeScriptForPerformanceAnalysis(script),
                        outcome: log.outcome,
                        views: log.views,
                        likes: log.likes,
                        saves: log.saves,
                        followersGained: log.followersGained,
                        creatorNotes: log.lesson || undefined,
                      });
                    }
                  : undefined
              }
            />
          </div>
        )}
      </div>
    </aside>
  );
};
