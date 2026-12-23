import React, { useMemo, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  ArrowRight,
  BookOpen,
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Flame,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Smartphone,
  Sparkles,
  Swords,
  Wrench,
} from 'lucide-react';
import type { VoiceDnaStoryFrame } from '../utils/voiceDnaUtils';
import {
  BrainstormIdea,
  IdeaNote,
  SceneLocation,
  ScriptBlueprint,
  StyleDNA,
} from '../types/script';
import {
  BangerRemixOption,
  BrainstormToolTab,
  CAMERA_GEAR_PRESETS,
  ClusteredMiniSeries,
  DOCUMENTARY_STYLE_PLAYBOOK,
  FlopDiagnosis,
  FlopRescuePitch,
  HookArchetypeId,
  HookBattleCandidate,
  STORYTELLING_ARCS,
  StoryLocationPairIdea,
  StorytellingArcId,
  buildLocalBangerRemixes,
  buildLocalFlopRescues,
  buildLocalHookBattleMatrix,
  buildStoryLocationPairs,
  clusterNotesIntoMiniSeries,
  diagnoseFlopScript,
  scoreHookAgainstWinners,
  toDraftableBrainstormIdea,
} from '../utils/brainstormToolkitUtils';
import { compareBangersByFollowerGrowth, isBangerScript } from '../utils/vaultUtils';
import { BUILT_IN_STUDIO_ROOM_PRESETS } from '../utils/sceneDirectorUtils';
import { mergeTranscriptText } from '../utils/dictationUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { ObsidianSelect } from './ObsidianSelect';
import type { VideoTaxonomyRequestFields } from './VideoTaxonomySelectorBar';

interface BrainstormToolkitPanelProps {
  activeTool: Exclude<BrainstormToolTab, 'interview'>;
  activeStyle: StyleDNA;
  savedScripts: ScriptBlueprint[];
  referenceScripts: ScriptBlueprint[];
  ideaNotes: IdeaNote[];
  sceneLocations: SceneLocation[];
  currentRawThought: string;
  performanceContext?: string;
  ultraEcoMode?: boolean;
  draftingIdeaId: string | null;
  taxonomySelection?: VideoTaxonomyRequestFields;
  onDraftIdea: (idea: BrainstormIdea) => Promise<void>;
  onLoadIntoInterview: (rawThought: string, targetSeconds?: number) => void;
  onSaveNote?: (payload: {
    title: string;
    content: string;
    category: IdeaNote['category'];
    priority?: IdeaNote['priority'];
  }) => void;
  onOpenScenesTab?: () => void;
  onOpenVisualStudio?: (seed: import('./visual-studio/types').VisualStudioSeedPayload) => void;
}

export const BrainstormToolkitPanel: React.FC<BrainstormToolkitPanelProps> = ({
  activeTool,
  activeStyle,
  savedScripts,
  referenceScripts,
  ideaNotes,
  sceneLocations,
  currentRawThought,
  performanceContext = '',
  ultraEcoMode = true,
  draftingIdeaId,
  taxonomySelection,
  onDraftIdea,
  onLoadIntoInterview,
  onSaveNote,
  onOpenScenesTab,
  onOpenVisualStudio,
}) => {
  // Combined winners list (auto-vaulted Bangers ranked by followers gained first, then Reference Vault blueprints)
  const winnerCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: ScriptBlueprint[] = [];
    const sortedBangers = [...savedScripts.filter(isBangerScript)].sort(
      compareBangersByFollowerGrowth
    );
    for (const s of [...sortedBangers, ...referenceScripts]) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        list.push(s);
      }
    }
    return list;
  }, [savedScripts, referenceScripts]);

  // Underperformer / rescue candidates (Flops first, then Average, then active drafts)
  const rescueCandidates = useMemo(() => {
    const score = (s: ScriptBlueprint) => {
      if (s.performanceLog?.outcome === 'flop') return 0;
      if (s.performanceLog?.outcome === 'solid') return 1;
      if (!s.performanceLog?.outcome) return 2;
      return 3;
    };
    const all = savedScripts.length > 0 ? savedScripts : referenceScripts;
    return [...all].sort((a, b) => score(a) - score(b));
  }, [savedScripts, referenceScripts]);

  const effectiveLocations = useMemo(
    () => (sceneLocations.length > 0 ? sceneLocations : [BUILT_IN_STUDIO_ROOM_PRESETS[0]]),
    [sceneLocations]
  );

  // Shared AI loading & error state per active tool
  const [aiLoadingMode, setAiLoadingMode] = useState<string | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [savedSeriesFeedbackId, setSavedSeriesFeedbackId] = useState<string | null>(null);

  // --- Tool 1: Banger Remix state ---
  const [selectedBangerId, setSelectedBangerId] = useState<string>(() => winnerCandidates[0]?.id || '');
  const activeBanger = useMemo(
    () => winnerCandidates.find((s) => s.id === selectedBangerId) || winnerCandidates[0] || null,
    [winnerCandidates, selectedBangerId]
  );
  const [aiRemixesByScriptId, setAiRemixesByScriptId] = useState<Record<string, BangerRemixOption[]>>({});
  const displayedRemixes = useMemo(() => {
    if (!activeBanger) return [];
    return aiRemixesByScriptId[activeBanger.id] || buildLocalBangerRemixes(activeBanger);
  }, [activeBanger, aiRemixesByScriptId]);

  // --- Tool 2: Story + Location Pairing state (Candid Self-Documentary / Active Distraction Strategy) ---
  const defaultDocSeed =
    'Feeling hesitant to share your real work publicly before it feels perfect—and why shipping early compounds faster';
  const [storyIdeaInput, setStoryIdeaInput] = useState<string>(
    () => currentRawThought.trim() || defaultDocSeed
  );
  const [storyArcId, setStoryArcId] = useState<StorytellingArcId>('active-distraction');
  const [showDocPlaybook, setShowDocPlaybook] = useState<boolean>(false);
  const [selectedLocationId, setSelectedLocationId] = useState<string>(() => effectiveLocations[0]?.id || '');
  const activeLocation = useMemo(
    () => effectiveLocations.find((l) => l.id === selectedLocationId) || effectiveLocations[0],
    [effectiveLocations, selectedLocationId]
  );
  const [preferredZoneId, setPreferredZoneId] = useState<string>('auto');
  const [selectedGear, setSelectedGear] = useState<string>(CAMERA_GEAR_PRESETS[0]);
  const [storyLocationPairs, setStoryLocationPairs] = useState<StoryLocationPairIdea[]>(() =>
    buildStoryLocationPairs({
      storyIdea: currentRawThought.trim() || defaultDocSeed,
      arcId: 'active-distraction',
      location: effectiveLocations[0],
      preferredZoneId: 'auto',
      gearSetup: CAMERA_GEAR_PRESETS[0],
    })
  );
  const [storyPairsSource, setStoryPairsSource] = useState<'local' | 'ai'>('local');

  // --- Tool 3: Flop-to-Banger Rescue state ---
  const [selectedRescueId, setSelectedRescueId] = useState<string>(() => rescueCandidates[0]?.id || '');
  const activeRescueScript = useMemo(
    () => rescueCandidates.find((s) => s.id === selectedRescueId) || rescueCandidates[0] || null,
    [rescueCandidates, selectedRescueId]
  );
  const [aiRescueByScriptId, setAiRescueByScriptId] = useState<
    Record<string, { diagnosis: FlopDiagnosis; rescues: FlopRescuePitch[] }>
  >({});
  const localDiagnosis = useMemo(
    () => (activeRescueScript ? diagnoseFlopScript(activeRescueScript) : null),
    [activeRescueScript]
  );
  const displayedDiagnosis =
    (activeRescueScript && aiRescueByScriptId[activeRescueScript.id]?.diagnosis) || localDiagnosis;
  const displayedRescues = useMemo(() => {
    if (!activeRescueScript || !localDiagnosis) return [];
    return (
      aiRescueByScriptId[activeRescueScript.id]?.rescues ||
      buildLocalFlopRescues(activeRescueScript, localDiagnosis)
    );
  }, [activeRescueScript, localDiagnosis, aiRescueByScriptId]);

  // --- Tool 4: Swipe-File & Voice-Note Clusterer state ---
  const [rawRantDump, setRawRantDump] = useState<string>('');
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>(() =>
    ideaNotes.slice(0, 6).map((n) => n.id)
  );
  const [clusteredSeries, setClusteredSeries] = useState<ClusteredMiniSeries[]>([]);
  const [clusterSource, setClusterSource] = useState<'local' | 'ai'>('local');

  // --- Tool 5: Hook Battle Matrix state ---
  const [hookTopicInput, setHookTopicInput] = useState<string>(
    () => currentRawThought.trim() || 'The 3-step mistake killing retention in the first 3 seconds'
  );
  const [hookBattleResults, setHookBattleResults] = useState<HookBattleCandidate[]>(() =>
    buildLocalHookBattleMatrix(
      currentRawThought.trim() || 'The 3-step mistake killing retention in the first 3 seconds',
      winnerCandidates
    )
  );
  const [hookBattleSource, setHookBattleSource] = useState<'local' | 'ai'>('local');

  // --- Tool 6: Raw Instagram Story Sequences (3–5 tap-through frames in Voice DNA) ---
  const [igStoryTopic, setIgStoryTopic] = useState<string>(() => currentRawThought.trim() || '');
  const [igStoryScriptId, setIgStoryScriptId] = useState<string>('');
  const [igStorySequences, setIgStorySequences] = useState<
    Array<{ id: string; title: string; vibe: string; frames: VoiceDnaStoryFrame[] }>
  >([]);
  const [copiedStorySeqId, setCopiedStorySeqId] = useState<string | null>(null);

  const handleGenerateIgStories = async () => {
    const pickedScript = [...savedScripts, ...referenceScripts].find((s) => s.id === igStoryScriptId) || null;
    const scriptContext = pickedScript
      ? `TITLE: ${pickedScript.title}\nGOAL: ${pickedScript.goal || ''}\nBEATS:\n${(pickedScript.timeline || [])
          .slice(0, 6)
          .map((b) => `- ${b.section}: ${b.spokenScript || b.onScreenText || ''}`)
          .join('\n')}`
      : '';
    const data = await callToolkitApi('ig-stories', {
      topic: igStoryTopic.trim(),
      scriptContext,
    });
    if (Array.isArray(data?.sequences) && data.sequences.length > 0) {
      setIgStorySequences(data.sequences);
    }
  };

  const handleCopyStorySequence = (seq: { id: string; title: string; frames: VoiceDnaStoryFrame[] }) => {
    const text = [
      `IG STORY SEQUENCE: ${seq.title}`,
      ...seq.frames.map(
        (f) =>
          `Frame ${f.frameNumber} [${f.frameType}]\nVisual: ${f.visualOrClip}\nText/Talk: ${f.onScreenOrSpoken}${
            f.optionalSticker ? `\nSticker: ${f.optionalSticker}` : ''
          }`
      ),
    ].join('\n\n');
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedStorySeqId(seq.id);
    window.setTimeout(() => setCopiedStorySeqId((cur) => (cur === seq.id ? null : cur)), 2000);
  };

  // Shared server call helper for Gemini AI upgrade
  const callToolkitApi = async (
    mode: string,
    payload: Record<string, unknown>,
    options?: { forceRefresh?: boolean }
  ) => {
    setToolError(null);
    setAiLoadingMode(mode);
    try {
      const res = await aiFetch('/api/brainstorm/toolkit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          payload,
          styleDNA: activeStyle,
          performanceContext: performanceContext || undefined,
          ecoMode: ultraEcoMode,
          ...(taxonomySelection || {}),
          ...(options?.forceRefresh ? { forceRefresh: true } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not run AI upgrade right now.');
      }
      return data;
    } catch (err) {
      setToolError(err instanceof Error ? err.message : 'Unable to reach AI toolkit.');
      return null;
    } finally {
      setAiLoadingMode(null);
    }
  };

  // --- Handlers ---
  const handleRunBangerRemixAi = async () => {
    if (!activeBanger) return;
    const data = await callToolkitApi('banger-remix', { script: activeBanger });
    if (data?.remixes && Array.isArray(data.remixes) && data.remixes.length > 0) {
      setAiRemixesByScriptId((prev) => ({ ...prev, [activeBanger.id]: data.remixes }));
    }
  };

  const handleGenerateStoryPairsLocal = () => {
    setToolError(null);
    const next = buildStoryLocationPairs({
      storyIdea: storyIdeaInput,
      arcId: storyArcId,
      location: activeLocation,
      preferredZoneId,
      gearSetup: selectedGear,
    });
    setStoryLocationPairs(next);
    setStoryPairsSource('local');
  };

  const handleGenerateStoryPairsAi = async () => {
    const arc = STORYTELLING_ARCS.find((a) => a.id === storyArcId) || STORYTELLING_ARCS[0];
    const zonesPayload =
      preferredZoneId !== 'auto'
        ? [
            ...activeLocation.zones.filter((z) => z.id === preferredZoneId),
            ...activeLocation.zones.filter((z) => z.id !== preferredZoneId).slice(0, 5),
          ]
        : activeLocation.zones;
    const data = await callToolkitApi('location-story', {
      storyIdea: storyIdeaInput,
      arcLabel: arc.label,
      gearSetup: selectedGear,
      zones: zonesPayload,
    });
    if (data?.pairs && Array.isArray(data.pairs) && data.pairs.length > 0) {
      setStoryLocationPairs(data.pairs);
      setStoryPairsSource('ai');
    }
  };

  const handleRunFlopRescueAi = async () => {
    if (!activeRescueScript || !localDiagnosis) return;
    const data = await callToolkitApi('flop-rescue', { script: activeRescueScript });
    if (data?.rescues && Array.isArray(data.rescues) && data.rescues.length > 0) {
      const upgradedDiagnosis: FlopDiagnosis = {
        ...localDiagnosis,
        summary: typeof data.summary === 'string' && data.summary ? data.summary : localDiagnosis.summary,
        issues: Array.isArray(data.issues) && data.issues.length > 0 ? data.issues : localDiagnosis.issues,
      };
      setAiRescueByScriptId((prev) => ({
        ...prev,
        [activeRescueScript.id]: {
          diagnosis: upgradedDiagnosis,
          rescues: data.rescues,
        },
      }));
    }
  };

  const handleClusterLocal = () => {
    setToolError(null);
    const chosenNotes = ideaNotes.filter((n) => selectedNoteIds.includes(n.id));
    if (!rawRantDump.trim() && chosenNotes.length === 0) {
      setToolError('Drop a rough voice rant, paste a few swipe-file lines, or select saved notes first.');
      return;
    }
    const clusters = clusterNotesIntoMiniSeries(rawRantDump, chosenNotes);
    setClusteredSeries(clusters);
    setClusterSource('local');
  };

  const handleClusterAi = async () => {
    const chosenNotes = ideaNotes.filter((n) => selectedNoteIds.includes(n.id));
    if (!rawRantDump.trim() && chosenNotes.length === 0) {
      setToolError('Drop a rough voice rant, paste a few swipe-file lines, or select saved notes first.');
      return;
    }
    const data = await callToolkitApi('note-cluster', {
      rawDump: rawRantDump,
      notes: chosenNotes.map((n) => ({ title: n.title, content: n.content })),
    });
    if (data?.series && Array.isArray(data.series) && data.series.length > 0) {
      setClusteredSeries(data.series);
      setClusterSource('ai');
    }
  };

  const handleRunHookBattleLocal = () => {
    setToolError(null);
    const next = buildLocalHookBattleMatrix(hookTopicInput, winnerCandidates);
    setHookBattleResults(next);
    setHookBattleSource('local');
  };

  const handleRunHookBattleAi = async (options?: { forceRefresh?: boolean }) => {
    if (!hookTopicInput.trim()) {
      setToolError('Enter a video topic or rough angle to battle 5 opening hooks.');
      return;
    }
    const winnersSummary = winnerCandidates
      .slice(0, 6)
      .map(
        (w) =>
          `${w.title}${
            w.performanceLog?.followersGained
              ? ` [+${w.performanceLog.followersGained.toLocaleString()} followers]`
              : ''
          }: "${w.timeline?.[0]?.spokenScript || w.goal}"${
            w.performanceLog?.lesson ? ` (Lesson: ${w.performanceLog.lesson})` : ''
          }`
      );
    const data = await callToolkitApi(
      'hook-battle',
      {
        topic: hookTopicInput,
        winnersSummary,
      },
      options
    );
    if (data?.hooks && Array.isArray(data.hooks) && data.hooks.length > 0) {
      const scored: HookBattleCandidate[] = data.hooks
        .map(
          (
            h: {
              id?: string;
              archetypeId?: HookArchetypeId;
              archetypeLabel?: string;
              spokenHook?: string;
              onScreenText?: string;
              visualFirst3Seconds?: string;
            },
            idx: number
          ) => {
            const archetypeId: HookArchetypeId = (h.archetypeId || 'curiosity-gap') as HookArchetypeId;
            const evalRes = scoreHookAgainstWinners(
              {
                spokenHook: h.spokenHook || '',
                onScreenText: h.onScreenText || 'WATCH THIS',
                visualFirst3Seconds: h.visualFirst3Seconds || '',
                archetypeId,
              },
              winnerCandidates
            );
            return {
              id: h.id || `ai-hook-${Date.now()}-${idx}`,
              archetypeId,
              archetypeLabel: h.archetypeLabel || archetypeId,
              spokenHook: h.spokenHook || '',
              onScreenText: h.onScreenText || '',
              visualFirst3Seconds: h.visualFirst3Seconds || '',
              ...evalRes,
              rank: idx + 1,
            };
          }
        )
        .sort((a: HookBattleCandidate, b: HookBattleCandidate) => b.scores.overall - a.scores.overall)
        .map((item: HookBattleCandidate, idx: number) => ({ ...item, rank: idx + 1 }));
      setHookBattleResults(scored);
      setHookBattleSource('ai');
    }
  };

  return (
    <section
      data-testid={`brainstorm-tool-panel-${activeTool}`}
      className="space-y-6 animate-view-enter"
    >
      {toolError && (
        <div
          role="alert"
          className="px-4 py-3 text-sm text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-lg"
        >
          {toolError}
        </div>
      )}

      {/* =====================================================================
          TOOL 1: BANGER REMIX / SEQUEL GENERATOR
         ===================================================================== */}
      {activeTool === 'banger-remix' && (
        <div className="space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
              <div>
                <p className="text-xs font-mono text-[#34D399]">
                  Banger Remix / Sequel Generator · {winnerCandidates.filter(isBangerScript).length} logged Bangers · {winnerCandidates.length} Vault winners
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">
                  Spin a proven winner into 3 fresh angles
                </h2>
              </div>
              <button
                type="button"
                data-testid="banger-remix-ai-btn"
                onClick={() => void handleRunBangerRemixAi()}
                disabled={!activeBanger || aiLoadingMode === 'banger-remix'}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {aiLoadingMode === 'banger-remix' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {aiLoadingMode === 'banger-remix' ? 'Generating AI Remixes...' : 'Deepen 3 Angles with AI'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-2">
                <label htmlFor="banger-remix-select" className="block text-xs font-semibold text-[#A2B3BC]">
                  Select Proven Banger or Vault Winner
                </label>
                <ObsidianSelect
                  id="banger-remix-select"
                  size="sm"
                  data-testid="banger-remix-select"
                  ariaLabel="Select Proven Banger or Vault Winner"
                  value={activeBanger?.id || ''}
                  onChange={setSelectedBangerId}
                  options={winnerCandidates.map((s) => ({
                    value: s.id,
                    label: `${isBangerScript(s) ? '★ BANGER · ' : 'Vault · '}${s.title}${
                      s.performanceLog?.followersGained
                        ? ` (+${s.performanceLog.followersGained.toLocaleString()} followers)`
                        : ''
                    }`,
                  }))}
                />
              </div>

              {activeBanger && (
                <div className="lg:col-span-7 bg-[#090F13] border border-[#1E2E37] rounded-md p-4 space-y-1.5">
                  <div className="text-xs font-mono text-[#7D939E]">
                    {isBangerScript(activeBanger) ? 'Auto-Vaulted Banger' : 'Vault Blueprint'}
                    {activeBanger.performanceLog?.followersGained ? (
                      <span className="text-[#34D399] font-semibold">
                        {' '}
                        · +{activeBanger.performanceLog.followersGained.toLocaleString()} followers
                      </span>
                    ) : null}
                    {activeBanger.performanceLog?.views
                      ? ` · ${activeBanger.performanceLog.views.toLocaleString()} views`
                      : ''}
                    {activeBanger.performanceLog?.saves
                      ? ` · ${activeBanger.performanceLog.saves.toLocaleString()} saves`
                      : ''}
                  </div>
                  <p className="text-sm font-medium text-[#F1F5F6]">{activeBanger.title}</p>
                  <p className="text-xs text-[#A2B3BC] leading-relaxed">
                    {activeBanger.performanceLog?.lesson
                      ? `Winning lesson: ${activeBanger.performanceLog.lesson}`
                      : `Opening hook: "${activeBanger.timeline?.[0]?.spokenScript || activeBanger.goal}"`}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5" data-testid="banger-remix-cards">
            {displayedRemixes.map((remix) => {
              const isDrafting = draftingIdeaId === remix.id;
              return (
                <article
                  key={remix.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
                      <span className="text-[#34D399] font-semibold">{remix.angleLabel}</span>
                      <span className="text-[#7D939E]">~{remix.targetSeconds}s</span>
                    </div>
                    <h3 className="font-display text-xl font-bold text-[#F1F5F6] leading-snug">
                      {remix.title}
                    </h3>
                    <div className="space-y-2.5 pt-2 border-t border-[#1A2830] text-xs leading-relaxed">
                      <div>
                        <span className="text-[#7D939E] font-medium">Opening Hook: </span>
                        <span className="text-[#E2EBEE]">"{remix.openingHook}"</span>
                      </div>
                      <div>
                        <span className="text-[#7D939E] font-medium">Visual Proof: </span>
                        <span className="text-[#A2B3BC]">{remix.visualHookConcept}</span>
                      </div>
                      <div>
                        <span className="text-[#7D939E] font-medium">Angle Twist: </span>
                        <span className="text-[#A2B3BC]">{remix.twist}</span>
                      </div>
                      <p className="text-[#7D939E] pt-1">{remix.whyItWorks}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1A2830]">
                    <button
                      type="button"
                      disabled={Boolean(draftingIdeaId)}
                      onClick={() =>
                        void onDraftIdea(
                          toDraftableBrainstormIdea({
                            id: remix.id,
                            title: remix.title,
                            subtitle: `${remix.angleLabel} · Remix of ${activeBanger?.title || 'Banger'}`,
                            contrarianAngle: remix.openingHook,
                            visualHookConcept: remix.visualHookConcept,
                            secretSauceTwist: remix.twist,
                            whyOriginal: remix.whyItWorks,
                            nextDayBridge: remix.nextBridge,
                            targetSeconds: remix.targetSeconds,
                          })
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {isDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                      {isDrafting ? 'Drafting...' : 'Draft Script'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onLoadIntoInterview(
                          `${remix.angleLabel}: ${remix.title}. Opening hook: "${remix.openingHook}". Twist: ${remix.twist}`,
                          remix.targetSeconds
                        )
                      }
                      className="px-3 py-2 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Interview
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          TOOL 2: STORY + LOCATION — CANDID SELF-DOCUMENTARY PLAYBOOK
         ===================================================================== */}
      {activeTool === 'story-location' && (
        <div className="space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
              <div>
                <p className="text-xs font-mono text-[#2BB3C0]">
                  Candid Self-Documentary Strategy · Active Distraction + Observer Camera · {activeLocation.zones.length} mapped rooms
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">
                  Turn real behind-the-scenes moments into high-retention documentary Reels
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="toggle-doc-playbook-btn"
                  onClick={() => setShowDocPlaybook((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#E2EBEE] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#8b5cf6] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#8b5cf6]" />
                  Documentary Strategy DNA (10 Pillars)
                  {showDocPlaybook ? (
                    <ChevronUp className="w-3.5 h-3.5 text-[#7D939E]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#7D939E]" />
                  )}
                </button>
                {onOpenScenesTab && (
                  <button
                    type="button"
                    onClick={onOpenScenesTab}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    Open 2-Floor Map
                  </button>
                )}
              </div>
            </div>

            {showDocPlaybook && (
              <div
                data-testid="doc-playbook-panel"
                className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1A2830] pb-2.5">
                  <p className="text-xs font-mono text-[#8b5cf6]">
                    Self-Documentary Storytelling System · 10-Pillar Breakdown
                  </p>
                  <span className="text-[11px] font-mono text-[#7D939E]">
                    120–138 WPM · Static 5–12s Holds · Matte Film Palette · Zero CTA Begging
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                  {DOCUMENTARY_STYLE_PLAYBOOK.map((pillar) => (
                    <div
                      key={pillar.id}
                      className="bg-[#0D1418] border border-[#1A2830] rounded-md p-3 space-y-1"
                    >
                      <p className="text-[10px] font-mono text-[#2BB3C0]">{pillar.category}</p>
                      <h3 className="text-xs font-semibold text-[#F1F5F6] leading-snug">
                        {pillar.title}
                      </h3>
                      <p className="text-[11px] text-[#96AAB4] leading-relaxed">{pillar.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-3">
                <label htmlFor="story-location-idea-input" className="block text-xs font-semibold text-[#A2B3BC]">
                  Honest Thought / Internal Tension / Real Life Moment
                </label>
                <textarea
                  id="story-location-idea-input"
                  data-testid="story-location-idea-input"
                  rows={3}
                  value={storyIdeaInput}
                  onChange={(e) => setStoryIdeaInput(e.target.value)}
                  placeholder="Example: Overthinking your first post until you sound robotic, a counterintuitive lesson from your field, or why showing up on quiet days compounds..."
                  className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded-md leading-relaxed focus:outline-none"
                />

                <div>
                  <span className="block text-xs font-semibold text-[#A2B3BC] mb-2">
                    Documentary Playbook Format
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {STORYTELLING_ARCS.map((arc) => {
                      const active = storyArcId === arc.id;
                      return (
                        <button
                          key={arc.id}
                          type="button"
                          data-testid={`story-arc-${arc.id}`}
                          onClick={() => setStoryArcId(arc.id)}
                          className={`text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#111B21] border-[#8b5cf6] text-[#F1F5F6]'
                              : 'bg-[#090F13] border-[#1E2E37] text-[#A2B3BC] hover:border-[#2BB3C0]/60'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2 text-xs font-semibold">
                            <span>{arc.label}</span>
                            <span className="font-mono tabular-nums text-[#7D939E]">~{arc.pacingSeconds}s</span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#7D939E] leading-snug">{arc.subtitle}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-3.5">
                <div>
                  <label htmlFor="story-location-select" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">
                    Mapped Location
                  </label>
                  <ObsidianSelect
                    id="story-location-select"
                    size="sm"
                    ariaLabel="Mapped Location"
                    value={activeLocation.id}
                    onChange={(nextId) => {
                      setSelectedLocationId(nextId);
                      setPreferredZoneId('auto');
                    }}
                    options={effectiveLocations.map((loc) => ({
                      value: loc.id,
                      label: `${loc.name} (${loc.zones.length} rooms · ${loc.floors}F)`,
                    }))}
                  />
                </div>

                <div>
                  <label htmlFor="story-zone-select" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">
                    Target Room (or Auto-Match 3 Best Rooms)
                  </label>
                  <ObsidianSelect
                    id="story-zone-select"
                    size="sm"
                    data-testid="story-zone-select"
                    ariaLabel="Target Room or Auto-Match 3 Best Rooms"
                    value={preferredZoneId}
                    onChange={setPreferredZoneId}
                    options={[
                      {
                        value: 'auto',
                        label: 'Auto-pair 3 contrasting rooms across Floor 1 & Floor 2',
                      },
                      ...activeLocation.zones.map((z) => ({
                        value: z.id,
                        label: `Floor ${z.floor} · ${z.name}`,
                      })),
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="story-gear-select" className="block text-xs font-semibold text-[#A2B3BC] mb-1.5">
                    Solo Observer Camera Rig
                  </label>
                  <ObsidianSelect
                    id="story-gear-select"
                    size="sm"
                    ariaLabel="Solo Observer Camera Rig"
                    value={selectedGear}
                    onChange={setSelectedGear}
                    options={CAMERA_GEAR_PRESETS.map((gear) => ({
                      value: gear,
                      label: gear,
                    }))}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="story-location-local-btn"
                    onClick={handleGenerateStoryPairsLocal}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] hover:bg-[#16232B] border border-[#2BB3C0]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    Pair Rooms (Instant · 0 Tokens)
                  </button>
                  <button
                    type="button"
                    data-testid="story-location-ai-btn"
                    onClick={() => void handleGenerateStoryPairsAi()}
                    disabled={aiLoadingMode === 'location-story'}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {aiLoadingMode === 'location-story' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {aiLoadingMode === 'location-story' ? 'Pairing...' : 'AI Documentary Pair'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-baseline justify-between text-xs font-mono text-[#7D939E]">
            <span>
              {storyLocationPairs.length} self-documentary room blueprints ·{' '}
              {storyPairsSource === 'ai' ? 'AI paired' : 'Instant mapped room pairing'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5" data-testid="story-location-cards">
            {storyLocationPairs.map((pair) => {
              const isDrafting = draftingIdeaId === pair.id;
              return (
                <article
                  key={pair.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
                      <span className="text-[#2BB3C0] font-semibold truncate">{pair.filmingSpot}</span>
                      <span className="text-[#7D939E] shrink-0">~{pair.targetSeconds}s</span>
                    </div>

                    <div>
                      <p className="text-[11px] font-mono text-[#8b5cf6]">{pair.hookShapeLabel}</p>
                      <h3 className="mt-0.5 font-display text-xl font-bold text-[#F1F5F6] leading-snug">
                        {pair.title}
                      </h3>
                    </div>

                    <p className="text-xs text-[#E2EBEE] leading-relaxed bg-[#090F13] border border-[#1A2830] rounded-md px-3 py-2.5">
                      “{pair.openingHook}”
                    </p>

                    <div className="space-y-2 pt-2 border-t border-[#1A2830] text-xs leading-relaxed">
                      <div>
                        <span className="font-semibold text-[#8b5cf6]">Active Distraction: </span>
                        <span className="text-[#E2EBEE]">{pair.activeDistractionTask}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#2BB3C0]">Observer Camera: </span>
                        <span className="text-[#C6D4DB]">{pair.impossibleCameraShot}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#A2B3BC]">Lighting & Color: </span>
                        <span className="text-[#96AAB4]">{pair.lightingCue}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#A2B3BC]">Behavior & Look: </span>
                        <span className="text-[#96AAB4]">{pair.wardrobeAndBehavior}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[#A2B3BC]">Audio & Mood: </span>
                        <span className="text-[#96AAB4]">{pair.audioAndMood}</span>
                      </div>
                      <div className="text-[11px] text-[#7D939E]">
                        <span className="font-medium text-[#A2B3BC]">Rig: </span>
                        {pair.gearSetup}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-[#1A2830] text-[11px] text-[#A2B3BC] leading-relaxed">
                      <p>
                        <strong className="text-[#F1F5F6]">Open Mid-Action:</strong> {pair.storyBeats.tension}
                      </p>
                      <p>
                        <strong className="text-[#F1F5F6]">Candid Turn:</strong> {pair.storyBeats.turn}
                      </p>
                      <p>
                        <strong className="text-[#F1F5F6]">Quiet Ending:</strong> {pair.storyBeats.payoff}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1A2830]">
                    <button
                      type="button"
                      disabled={Boolean(draftingIdeaId)}
                      onClick={() =>
                        void onDraftIdea(
                          toDraftableBrainstormIdea({
                            id: pair.id,
                            title: pair.title,
                            subtitle: `${pair.storyArcLabel} (${pair.hookShapeLabel}) · ${pair.filmingSpot}`,
                            contrarianAngle: pair.openingHook,
                            visualHookConcept: `SPOT: ${pair.filmingSpot}. ACTIVE DISTRACTION: ${pair.activeDistractionTask}. OBSERVER CAMERA: ${pair.impossibleCameraShot}. LIGHTING & COLOR: ${pair.lightingCue}. LOOK/BEHAVIOR: ${pair.wardrobeAndBehavior}`,
                            secretSauceTwist: `${pair.storyBeats.turn} -> QUIET ENDING: ${pair.storyBeats.payoff}`,
                            whyOriginal: `${pair.whyItHits} AUDIO/MOOD: ${pair.audioAndMood}. RIG: ${pair.gearSetup}.`,
                            nextDayBridge:
                              'End on a quiet human beat with zero CTA begging—let the final frame linger 0.5s for replays.',
                            targetSeconds: pair.targetSeconds,
                          })
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {isDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                      {isDrafting ? 'Drafting...' : 'Draft Doc Script'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onLoadIntoInterview(
                          `Self-documentary Reel (${pair.storyArcLabel} · ${pair.hookShapeLabel}) in ${pair.filmingSpot}: ${pair.title}. Active distraction: ${pair.activeDistractionTask}. Observer camera: ${pair.impossibleCameraShot}. Lighting & color: ${pair.lightingCue}. Look/behavior: ${pair.wardrobeAndBehavior}. Audio/mood: ${pair.audioAndMood}. Opening line: "${pair.openingHook}"`,
                          pair.targetSeconds
                        )
                      }
                      className="px-3 py-2 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Interview
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          TOOL 3: FLOP-TO-BANGER RESCUE TOOL
         ===================================================================== */}
      {activeTool === 'flop-rescue' && (
        <div className="space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
              <div>
                <p className="text-xs font-mono text-[#FCA5A5]">
                  Flop-to-Banger Rescue Tool · {savedScripts.filter((s) => s.performanceLog?.outcome === 'flop').length} logged flops · {rescueCandidates.length} scripts ready to audit
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">
                  Diagnose retention leaks & rescue good ideas
                </h2>
              </div>
              <button
                type="button"
                data-testid="flop-rescue-ai-btn"
                onClick={() => void handleRunFlopRescueAi()}
                disabled={!activeRescueScript || aiLoadingMode === 'flop-rescue'}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {aiLoadingMode === 'flop-rescue' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wrench className="w-3.5 h-3.5" />
                )}
                {aiLoadingMode === 'flop-rescue' ? 'Diagnosing with AI...' : 'Deep AI Diagnosis & Rescue'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 space-y-2">
                <label htmlFor="flop-rescue-select" className="block text-xs font-semibold text-[#A2B3BC]">
                  Select Script to Diagnose & Rescue
                </label>
                <ObsidianSelect
                  id="flop-rescue-select"
                  size="sm"
                  data-testid="flop-rescue-select"
                  ariaLabel="Select Script to Diagnose and Rescue"
                  value={activeRescueScript?.id || ''}
                  onChange={setSelectedRescueId}
                  options={rescueCandidates.map((s) => ({
                    value: s.id,
                    label: `${
                      s.performanceLog?.outcome === 'flop'
                        ? 'Flop · '
                        : s.performanceLog?.outcome === 'solid'
                          ? 'Solid · '
                          : 'Draft · '
                    }${s.title}`,
                  }))}
                />
              </div>

              {displayedDiagnosis && (
                <div
                  data-testid="flop-diagnosis-box"
                  className="lg:col-span-7 bg-[#090F13] border border-[#EF4444]/35 rounded-md p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs font-mono">
                    <span className="text-[#FCA5A5] font-semibold">
                      {displayedDiagnosis.outcomeLabel} · Retention Autopsy
                    </span>
                    <span className="text-[#7D939E]">{displayedDiagnosis.summary}</span>
                  </div>
                  <div className="divide-y divide-[#1A2830]">
                    {displayedDiagnosis.issues.map((issue, idx) => (
                      <div key={idx} className="py-2 first:pt-0 last:pb-0 text-xs space-y-0.5">
                        <div className="font-semibold text-[#FDE2E2]">{issue.category}</div>
                        <p className="text-[#A2B3BC]">{issue.detail}</p>
                        <p className="text-[#2BB3C0]">Fix: {issue.fixDirection}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5" data-testid="flop-rescue-cards">
            {displayedRescues.map((rescue) => {
              const isDrafting = draftingIdeaId === rescue.id;
              return (
                <article
                  key={rescue.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
                      <span className="text-[#8b5cf6] font-semibold">{rescue.strategyLabel}</span>
                      <span className="text-[#7D939E]">~{rescue.targetSeconds}s</span>
                    </div>
                    <h3 className="font-display text-xl font-bold text-[#F1F5F6] leading-snug">
                      {rescue.title}
                    </h3>
                    <div className="space-y-2 pt-2 border-t border-[#1A2830] text-xs leading-relaxed">
                      <div>
                        <span className="text-[#7D939E] font-medium">New 0–3s Hook: </span>
                        <span className="text-[#E2EBEE]">"{rescue.rescuedHook}"</span>
                      </div>
                      <div>
                        <span className="text-[#7D939E] font-medium">Visual Fix: </span>
                        <span className="text-[#A2B3BC]">{rescue.visualFix}</span>
                      </div>
                      <div>
                        <span className="text-[#7D939E] font-medium">Payoff Upgrade: </span>
                        <span className="text-[#A2B3BC]">{rescue.tightenedPayoff}</span>
                      </div>
                      <p className="text-[#7D939E] pt-1">{rescue.whyStronger}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1A2830]">
                    <button
                      type="button"
                      disabled={Boolean(draftingIdeaId)}
                      onClick={() =>
                        void onDraftIdea(
                          toDraftableBrainstormIdea({
                            id: rescue.id,
                            title: rescue.title,
                            subtitle: `${rescue.strategyLabel} · Rescued Script`,
                            contrarianAngle: rescue.rescuedHook,
                            visualHookConcept: rescue.visualFix,
                            secretSauceTwist: rescue.tightenedPayoff,
                            whyOriginal: rescue.whyStronger,
                            nextDayBridge: 'Save this version for your next post.',
                            targetSeconds: rescue.targetSeconds,
                          })
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {isDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                      {isDrafting ? 'Drafting...' : 'Draft Rescued Script'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onLoadIntoInterview(
                          `Rescued angle (${rescue.strategyLabel}): ${rescue.title}. Hook: "${rescue.rescuedHook}". Visual fix: ${rescue.visualFix}`,
                          rescue.targetSeconds
                        )
                      }
                      className="px-3 py-2 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Interview
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          TOOL 4: SWIPE-FILE & VOICE-NOTE CLUSTERER
         ===================================================================== */}
      {activeTool === 'note-cluster' && (
        <div className="space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
              <div>
                <p className="text-xs font-mono text-[#2BB3C0]">
                  Swipe-File & Voice-Note Clusterer · {selectedNoteIds.length} of {ideaNotes.length} notes selected
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">
                  Turn messy voice rants & notes into 3-part mini-series
                </h2>
              </div>
              <VoiceDictationButton
                compact
                label="Dictate Voice Rant"
                onTranscript={(spoken) => setRawRantDump((prev) => mergeTranscriptText(prev, spoken))}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-2">
                <label htmlFor="cluster-raw-dump" className="block text-xs font-semibold text-[#A2B3BC]">
                  Raw Voice Rant / Swipe-File Brain Dump (one thought per line or paragraph)
                </label>
                <textarea
                  id="cluster-raw-dump"
                  data-testid="cluster-raw-dump"
                  rows={5}
                  value={rawRantDump}
                  onChange={(e) => setRawRantDump(e.target.value)}
                  placeholder="Example:&#10;- Stop burying the payoff in the last 10 seconds—open with the finished proof first&#10;- Turn your top 3 client FAQs into a 3-part mini-series&#10;- Call out the #1 myth beginners waste months believing in your niche&#10;- Close with one specific keyword CTA instead of a generic follow prompt"
                  className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded-md leading-relaxed focus:outline-none"
                />
              </div>

              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#A2B3BC]">
                    Include Saved Idea Notes ({ideaNotes.length})
                  </span>
                  {ideaNotes.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedNoteIds(
                          selectedNoteIds.length === ideaNotes.length ? [] : ideaNotes.map((n) => n.id)
                        )
                      }
                      className="text-xs text-[#2BB3C0] hover:underline cursor-pointer"
                    >
                      {selectedNoteIds.length === ideaNotes.length ? 'Clear all' : 'Select all'}
                    </button>
                  )}
                </div>

                {ideaNotes.length === 0 ? (
                  <div className="p-4 rounded-md bg-[#090F13] border border-[#1E2E37] text-xs text-[#7D939E] leading-relaxed">
                    No saved Idea Notes yet—paste or dictate 3–6 rough lines on the left to build instant 3-part mini-series.
                  </div>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {ideaNotes.map((note) => {
                      const checked = selectedNoteIds.includes(note.id);
                      return (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() =>
                            setSelectedNoteIds((prev) =>
                              prev.includes(note.id) ? prev.filter((id) => id !== note.id) : [...prev, note.id]
                            )
                          }
                          className={`w-full text-left px-3 py-2 rounded-md border text-xs flex items-start gap-2 transition-colors cursor-pointer ${
                            checked
                              ? 'bg-[#111B21] border-[#2BB3C0] text-[#F1F5F6]'
                              : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:border-[#2C424E]'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#2BB3C0] border-[#2BB3C0] text-[#070B0E]'
                                : 'border-[#334B57]'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="line-clamp-2">{note.title || note.content}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    data-testid="cluster-local-btn"
                    onClick={handleClusterLocal}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] hover:bg-[#16232B] border border-[#2BB3C0]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    Cluster Mini-Series (Instant)
                  </button>
                  <button
                    type="button"
                    data-testid="cluster-ai-btn"
                    onClick={() => void handleClusterAi()}
                    disabled={aiLoadingMode === 'note-cluster'}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {aiLoadingMode === 'note-cluster' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {aiLoadingMode === 'note-cluster' ? 'Clustering...' : 'Cluster with AI'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {clusteredSeries.length === 0 ? (
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[#F1F5F6]">Ready to group your rough ideas into 3-day arcs</p>
              <p className="text-xs text-[#7D939E] max-w-lg mx-auto">
                Paste a few voice rant lines above or click “Cluster Mini-Series” to organize overlapping thoughts into Day 1 → Day 2 → Day 3 escalation plans.
              </p>
            </div>
          ) : (
            <div className="space-y-5" data-testid="clustered-series-list">
              <div className="text-xs font-mono text-[#7D939E]">
                {clusteredSeries.length} 3-part mini-series built ·{' '}
                {clusterSource === 'ai' ? 'AI clustered' : 'Instant local clustering'}
              </div>

              {clusteredSeries.map((series) => (
                <div
                  key={series.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1A2830] pb-3">
                    <div>
                      <h3 className="font-display text-2xl font-bold text-[#F1F5F6]">
                        {series.themeTitle}
                      </h3>
                      <p className="text-xs text-[#A2B3BC] mt-0.5">{series.themeRationale}</p>
                    </div>
                    {onSaveNote && (
                      <button
                        type="button"
                        onClick={() => {
                          onSaveNote({
                            title: `3-Part Series: ${series.themeTitle}`,
                            content: series.episodes
                              .map((ep) => `Day ${ep.dayIndex} (${ep.title}): ${ep.hook}`)
                              .join('\n'),
                            category: 'film-idea',
                            priority: 'important',
                          });
                          setSavedSeriesFeedbackId(series.id);
                          window.setTimeout(() => setSavedSeriesFeedbackId(null), 2200);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5 text-[#2BB3C0]" />
                        {savedSeriesFeedbackId === series.id ? 'Saved to Notes' : 'Save Series to Notes'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {series.episodes.map((ep) => {
                      const draftId = `${series.id}-day-${ep.dayIndex}`;
                      const isDrafting = draftingIdeaId === draftId;
                      return (
                        <article
                          key={draftId}
                          className="bg-[#090F13] border border-[#1E2E37] rounded-md p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2">
                            <div className="flex items-baseline justify-between gap-2 text-xs font-mono tabular-nums">
                              <span className="text-[#8b5cf6] font-semibold">{ep.roleLabel}</span>
                              <span className="text-[#7D939E]">~{ep.targetSeconds}s</span>
                            </div>
                            <h4 className="text-sm font-semibold text-[#F1F5F6] leading-snug">
                              {ep.title}
                            </h4>
                            <p className="text-xs text-[#E2EBEE] leading-relaxed">"{ep.hook}"</p>
                            <p className="text-xs text-[#8CA0AB] leading-relaxed">
                              <strong className="text-[#A2B3BC]">Visual:</strong> {ep.visualConcept}
                            </p>
                            <p className="text-[11px] text-[#2BB3C0] leading-snug">
                              Escalation → {ep.escalationBridge}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={Boolean(draftingIdeaId)}
                            onClick={() =>
                              void onDraftIdea(
                                toDraftableBrainstormIdea({
                                  id: draftId,
                                  title: ep.title,
                                  subtitle: `${series.themeTitle} · Day ${ep.dayIndex} of 3`,
                                  contrarianAngle: ep.hook,
                                  visualHookConcept: ep.visualConcept,
                                  secretSauceTwist: ep.escalationBridge,
                                  whyOriginal: `Part ${ep.dayIndex} of clustered mini-series "${series.themeTitle}".`,
                                  nextDayBridge: ep.escalationBridge,
                                  targetSeconds: ep.targetSeconds,
                                })
                              )
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            {isDrafting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ArrowRight className="w-3.5 h-3.5" />
                            )}
                            {isDrafting ? 'Drafting...' : `Draft Part ${ep.dayIndex}`}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TOOL 5: HOOK BATTLE MATRIX (A/B/C/D/E)
         ===================================================================== */}
      {activeTool === 'hook-battle' && (
        <div className="space-y-6">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1A2830] pb-4">
              <div>
                <p className="text-xs font-mono text-[#8b5cf6]">
                  Hook Battle Matrix (5 Archetypes) · Benchmarked against {winnerCandidates.length} Vault & Banger winners
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[#F1F5F6]">
                  Test 5 competing hooks before writing the full script
                </h2>
              </div>
            </div>

            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1">
                <label htmlFor="hook-battle-topic" className="sr-only">
                  Video topic for hook battle
                </label>
                <input
                  id="hook-battle-topic"
                  data-testid="hook-battle-topic-input"
                  type="text"
                  value={hookTopicInput}
                  onChange={(e) => setHookTopicInput(e.target.value)}
                  placeholder="Enter your rough topic (e.g., The #1 mistake costing beginners results in my niche)"
                  className="w-full px-3.5 py-2.5 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded-md focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="hook-battle-local-btn"
                  onClick={handleRunHookBattleLocal}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] hover:bg-[#16232B] border border-[#2BB3C0]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#2BB3C0]" />
                  Battle 5 Hooks (Instant)
                </button>
                <button
                  type="button"
                  data-testid="hook-battle-ai-btn"
                  onClick={() => void handleRunHookBattleAi()}
                  disabled={aiLoadingMode === 'hook-battle'}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {aiLoadingMode === 'hook-battle' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Swords className="w-3.5 h-3.5" />
                  )}
                  {aiLoadingMode === 'hook-battle' ? 'Writing 5 AI Hooks...' : 'Generate 5 AI Hooks'}
                </button>
                {hookBattleSource === 'ai' && (
                  <button
                    type="button"
                    data-testid="hook-battle-rerun-fresh-btn"
                    disabled={aiLoadingMode === 'hook-battle'}
                    title="Re-run fresh AI hook battle (bypass cache)"
                    aria-label="Re-run fresh AI hook battle"
                    onClick={() => void handleRunHookBattleAi({ forceRefresh: true })}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-[#D7E2E7] hover:text-white bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#2BB3C0]" />
                    <span>Re-run fresh</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#7D939E]">
            <span>
              AI Rubric Estimate (1–10 scale) ·{' '}
              {hookBattleSource === 'ai' ? 'AI hooks' : 'Instant local draft'}
            </span>
            <span data-testid="hook-battle-rubric-disclaimer" className="text-[11px] text-[#8CA0AB]">
              Heuristic rubric estimate — not live audience telemetry
            </span>
          </div>

          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg overflow-hidden" data-testid="hook-battle-matrix">
            <div className="divide-y divide-[#1A2830]">
              {hookBattleResults.map((item) => {
                const isWinner = item.rank === 1;
                const draftId = `hook-battle-draft-${item.id}`;
                const isDrafting = draftingIdeaId === draftId;
                const rubric = item.rubric || {
                  overall: Math.round((item.scores.overall / 10) * 10) / 10,
                  curiosity: Math.round((item.scores.tensionScore / 10) * 10) / 10,
                  clarity: Math.round((item.scores.speedScore / 10) * 10) / 10,
                  specificity: Math.round((item.scores.winnerMatchScore / 10) * 10) / 10,
                  stopScroll: Math.round((item.scores.visualProofScore / 10) * 10) / 10,
                };
                return (
                  <div
                    key={item.id}
                    className={`p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start ${
                      isWinner ? 'bg-[#0F1B1D]' : ''
                    }`}
                  >
                    {/* Rank + Archetype + 1-10 Rubric Score */}
                    <div className="lg:col-span-3 space-y-1.5">
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span
                          className={`text-sm font-bold ${
                            isWinner ? 'text-[#34D399]' : 'text-[#7D939E]'
                          }`}
                        >
                          #{item.rank}
                        </span>
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          {item.archetypeLabel}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 font-mono tabular-nums">
                        <span
                          className={`text-2xl font-bold ${
                            isWinner ? 'text-[#34D399]' : 'text-[#8b5cf6]'
                          }`}
                        >
                          {rubric.overall.toFixed(1)}
                        </span>
                        <span className="text-xs text-[#7D939E]">
                          / 10 est. · {item.wordCount}w (~{item.estimatedSeconds}s)
                        </span>
                      </div>
                      <p className="text-[11px] text-[#7D939E]">
                        Reference benchmark: <span className="text-[#C6D4DB]">{item.closestWinnerTitle}</span>
                      </p>
                    </div>

                    {/* Spoken Hook + On-Screen Text + Visual Proof */}
                    <div className="lg:col-span-6 space-y-2">
                      <p className="text-base font-semibold text-[#F1F5F6] leading-snug">
                        "{item.spokenHook}"
                      </p>
                      <div className="text-xs text-[#A2B3BC] space-y-1">
                        <div>
                          <span className="font-mono text-[#8b5cf6]">ON-SCREEN:</span>{' '}
                          <span className="font-semibold text-[#E2EBEE]">{item.onScreenText}</span>
                        </div>
                        <div>
                          <span className="font-mono text-[#2BB3C0]">0–3s VISUAL:</span>{' '}
                          <span>{item.visualFirst3Seconds}</span>
                        </div>
                      </div>

                      {/* Transparent 1–10 Rubric Breakdown */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] font-mono tabular-nums text-[#8CA0AB]">
                        <span>Curiosity {rubric.curiosity.toFixed(1)}/10</span>
                        <span aria-hidden="true">·</span>
                        <span>Clarity {rubric.clarity.toFixed(1)}/10</span>
                        <span aria-hidden="true">·</span>
                        <span>Specificity {rubric.specificity.toFixed(1)}/10</span>
                        <span aria-hidden="true">·</span>
                        <span>Stop-Scroll {rubric.stopScroll.toFixed(1)}/10</span>
                      </div>
                      <p className="text-xs text-[#7D939E]">{item.verdict}</p>
                    </div>

                    {/* Actions */}
                    <div className="lg:col-span-3 flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={Boolean(draftingIdeaId)}
                        onClick={() =>
                          void onDraftIdea(
                            toDraftableBrainstormIdea({
                              id: draftId,
                              title: hookTopicInput.trim() || item.archetypeLabel,
                              subtitle: `Selected Hook (#${item.rank} · ${item.archetypeLabel})`,
                              contrarianAngle: item.spokenHook,
                              visualHookConcept: `ON-SCREEN: "${item.onScreenText}" · ${item.visualFirst3Seconds}`,
                              secretSauceTwist: `Build the 3-step payoff directly behind this ${item.archetypeLabel.toLowerCase()} opener.`,
                              whyOriginal: `AI Rubric Estimate ${rubric.overall.toFixed(1)}/10 against ${item.closestWinnerTitle}.`,
                              nextDayBridge: 'Save this blueprint for your next post.',
                              targetSeconds: activeStyle.targetDurationSeconds || 40,
                            })
                          )
                        }
                        className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                          isWinner
                            ? 'text-[#070B0E] bg-[#34D399] hover:bg-[#6EE7B7]'
                            : 'text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa]'
                        }`}
                      >
                        {isDrafting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isWinner ? (
                          <Flame className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5" />
                        )}
                        {isDrafting ? 'Drafting...' : isWinner ? 'Lock Winner & Draft' : 'Draft This Hook'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onLoadIntoInterview(
                            `Opening Hook (${item.archetypeLabel}): "${item.spokenHook}" | On-screen: "${item.onScreenText}" | Visual 0–3s: ${item.visualFirst3Seconds} | Topic: ${hookTopicInput}`,
                            activeStyle.targetDurationSeconds || 40
                          )
                        }
                        className="w-full px-3 py-2 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Send to Interview
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TOOL 6: RAW INSTAGRAM STORY SEQUENCES (3–5 TAP-THROUGH FRAMES)
      ===================================================================== */}
      {activeTool === 'ig-stories' && (
        <div className="space-y-4" data-testid="ig-stories-toolkit-panel">
          <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#8b5cf6]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#F1F5F6]">
                    Raw Instagram Story Sequences
                  </h2>
                </div>
                <p className="text-xs text-[#8CA0AB] mt-1">
                  Generates effortless 3–5 frame tap-through Stories written in your natural Voice DNA—never mini Reel scripts or hype monologues.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7">
                <label
                  htmlFor="ig-story-topic-input"
                  className="block text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1.5"
                >
                  Topic, moment, or angle
                </label>
                <input
                  id="ig-story-topic-input"
                  data-testid="ig-story-topic-input"
                  type="text"
                  value={igStoryTopic}
                  onChange={(e) => setIgStoryTopic(e.target.value)}
                  placeholder="e.g. Behind the scenes testing a new workflow, or reacting to a common myth..."
                  className="w-full px-3 py-2 text-sm bg-[#090F13] border border-[#24353F] focus:border-[#8b5cf6] rounded-md text-[#F1F5F6] placeholder-[#526873] outline-none"
                />
              </div>
              <div className="md:col-span-5">
                <label
                  htmlFor="ig-story-script-select"
                  className="block text-[11px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1.5"
                >
                  Optional: Tie to a saved script
                </label>
                <ObsidianSelect
                  id="ig-story-script-select"
                  size="sm"
                  ariaLabel="Tie to a saved script"
                  value={igStoryScriptId}
                  onChange={setIgStoryScriptId}
                  placeholder="No script attached (use topic only)"
                  options={[
                    { value: '', label: 'No script attached (use topic only)' },
                    ...savedScripts.slice(0, 30).map((s) => ({
                      value: s.id,
                      label: s.title,
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-[#7D939E]">
                Includes Frame Type (BTS photo, 8-sec selfie, POV clip), casual text/bullet, and optional low-pressure poll or Q&amp;A.
              </span>
              <button
                type="button"
                data-testid="ig-story-generate-btn"
                disabled={aiLoadingMode === 'ig-stories' || (!igStoryTopic.trim() && !igStoryScriptId)}
                onClick={() => void handleGenerateIgStories()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#8b5cf6] hover:bg-[#a78bfa] rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                {aiLoadingMode === 'ig-stories' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {aiLoadingMode === 'ig-stories' ? 'Building Story Sequences...' : 'Generate 3 Story Sequences'}
              </button>
            </div>
          </div>

          {igStorySequences.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-testid="ig-story-sequences-grid">
              {igStorySequences.map((seq) => (
                <div
                  key={seq.id}
                  className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 border-b border-[#1A2830] pb-2.5">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                          {seq.vibe}
                        </span>
                        <h3 className="text-sm font-bold text-[#F1F5F6] mt-0.5">{seq.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyStorySequence(seq)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] rounded cursor-pointer shrink-0"
                      >
                        {copiedStorySeqId === seq.id ? (
                          <>
                            <Check className="w-3 h-3 text-[#34D399]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>

                    <ol className="space-y-2.5">
                      {(seq.frames || []).map((frame) => (
                        <li
                          key={`${seq.id}-f-${frame.frameNumber}`}
                          className="p-2.5 rounded-md bg-[#090F13] border border-[#1A2830] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono font-semibold text-[#8b5cf6]">
                              FRAME {frame.frameNumber}
                            </span>
                            <span className="text-[10px] font-mono text-[#8CA0AB]">
                              {frame.frameType}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#7D939E]">{frame.visualOrClip}</p>
                          <p className="text-xs text-[#F1F5F6] leading-relaxed font-medium">
                            {frame.onScreenOrSpoken}
                          </p>
                          {frame.optionalSticker && frame.optionalSticker.trim() && (
                            <div className="pt-1 text-[11px] text-[#2BB3C0] font-mono">
                              Sticker: {frame.optionalSticker}
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenVisualStudio && (
                      <button
                        type="button"
                        data-testid="brainstorm-story-design-visual-btn"
                        onClick={() =>
                          onOpenVisualStudio({
                            id: `seed-ig-story-${Date.now()}`,
                            source: 'ig-story',
                            title: seq.title || 'IG Story Sequence',
                            aspectRatio: '9:16',
                            slides: seq.frames.map((f) => ({
                              title: `Frame ${f.frameNumber}`,
                              tag: `FRAME ${f.frameNumber} · ${f.frameType}`,
                              headline: f.onScreenOrSpoken,
                              subhead: f.visualOrClip,
                              cta: f.optionalSticker || '',
                            })),
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B0E11] bg-[#8b5cf6] hover:bg-[#8b5cf6] rounded-md transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Design Visual
                      </button>
                    )}
                    {onSaveNote && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveNote({
                            title: `IG Story: ${seq.title}`,
                            category: 'spark',
                            content: seq.frames
                              .map(
                                (f) =>
                                  `Frame ${f.frameNumber} (${f.frameType}): ${f.onScreenOrSpoken}${
                                    f.optionalSticker ? ` [Sticker: ${f.optionalSticker}]` : ''
                                  }`
                              )
                              .join('\n'),
                          })
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#8b5cf6] rounded-md transition-colors cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        Save Sequence to Notes
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
