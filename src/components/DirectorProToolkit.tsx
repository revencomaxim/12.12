import React, { useMemo, useRef, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  AlertCircle,
  Aperture,
  ArrowRight,
  CalendarPlus,
  Camera,
  Check,
  Clapperboard,
  Copy,
  Flame,
  Film,
  LifeBuoy,
  Loader2,
  PackageCheck,
  Scissors,
  Sliders,
  StickyNote,
  Upload,
  X,
} from 'lucide-react';
import type {
  CalendarPlanCategory,
  CameraRecipeResult,
  DirectorToolId,
  FrameDoctorResult,
  HookAutopsyResult,
  IdeaNoteCategory,
  IdeaNotePriority,
  PackagingResult,
  ScriptBlueprint,
  SetRescueResult,
  ShotListPlanResult,
  StyleDNA,
  TransitionPlanResult,
} from '../types/script';
import {
  buildDirectorScriptDigest,
  CAMERA_GEAR_PRESETS,
  CAMERA_LOCATION_PRESETS,
  DIRECTOR_TOOLS_META,
  formatDirectorResultAsCalendarTask,
  formatDirectorResultAsNote,
  SET_RESCUE_PRESETS,
  stripDataUrlPrefix,
} from '../utils/directorToolsUtils';
import { toLocalDateKey } from '../utils/plannerUtils';
import { VoiceDictationButton } from './VoiceDictationButton';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface DirectorProToolkitProps {
  activeTool: DirectorToolId;
  onSelectTool: (tool: DirectorToolId) => void;
  scripts: ScriptBlueprint[];
  activeScript?: ScriptBlueprint;
  activeStyle: StyleDNA;
  performanceDigest?: string;
  ultraEcoMode?: boolean;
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
  }) => void;
  onSendToBrainstorm: (rawThought: string) => void;
}

const TOOL_ICONS: Record<DirectorToolId, React.ComponentType<{ className?: string }>> = {
  'frame-doctor': Camera,
  'camera-recipe': Sliders,
  'shot-list': Clapperboard,
  transitions: Scissors,
  'set-rescue': LifeBuoy,
  'hook-autopsy': Flame,
  packaging: PackageCheck,
};

async function compressImageFileToDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

export const DirectorProToolkit: React.FC<DirectorProToolkitProps> = ({
  activeTool,
  onSelectTool,
  scripts,
  activeScript,
  activeStyle,
  performanceDigest = '',
  ultraEcoMode = true,
  onSaveToNotes,
  onAddToCalendar,
  onSendToBrainstorm,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const todayKey = useMemo(() => toLocalDateKey(), []);
  const [selectedScriptId, setSelectedScriptId] = useState<string>(activeScript?.id || scripts[0]?.id || '');

  // Shared loading/error & save feedback
  const [loadingTool, setLoadingTool] = useState<DirectorToolId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [scheduleDateKey, setScheduleDateKey] = useState<string>(todayKey);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  // 1. Frame Doctor state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [framePreviewUrl, setFramePreviewUrl] = useState<string | null>(null);
  const [frameShotGoal, setFrameShotGoal] = useState('');
  const [frameGearNote, setFrameGearNote] = useState(CAMERA_GEAR_PRESETS[0]);
  const [frameResult, setFrameResult] = useState<FrameDoctorResult | null>(null);

  // 2. Camera Recipe state
  const [recipeLocation, setRecipeLocation] = useState(CAMERA_LOCATION_PRESETS[0]);
  const [recipeGear, setRecipeGear] = useState(CAMERA_GEAR_PRESETS[0]);
  const [customRecipeGear, setCustomRecipeGear] = useState('');
  const [recipeMood, setRecipeMood] = useState('Moody darkroom contrast, clean skin, warm practical accent');
  const [recipeLighting, setRecipeLighting] = useState('Single window key light + practical lamp');
  const [recipeResult, setRecipeResult] = useState<CameraRecipeResult | null>(null);

  // 3. Shot List state
  const [shotListCustomConcept, setShotListCustomConcept] = useState('');
  const [shotListConstraints, setShotListConstraints] = useState('Filming solo with compact tripod + handheld phone');
  const [shotListResult, setShotListResult] = useState<ShotListPlanResult | null>(null);
  const [checkedShotCodes, setCheckedShotCodes] = useState<Record<string, boolean>>({});

  // 4. Hook Autopsy state
  const [hookDraftText, setHookDraftText] = useState('');
  const [hookGoal, setHookGoal] = useState('Maximize 3-second hold rate and saves');
  const [hookResult, setHookResult] = useState<HookAutopsyResult | null>(null);

  // 5. Pre-Post Packaging state
  const [packagingTopic, setPackagingTopic] = useState('');
  const [packagingResult, setPackagingResult] = useState<PackagingResult | null>(null);

  // 6. Set Rescue state
  const [rescueBlocker, setRescueBlocker] = useState(SET_RESCUE_PRESETS[0].blocker);
  const [rescueTimeLeft, setRescueTimeLeft] = useState('10 minutes');
  const [rescueGearLoc, setRescueGearLoc] = useState('iPhone on tripod / windowsill, natural light');
  const [rescueResult, setRescueResult] = useState<SetRescueResult | null>(null);

  // 7. Transitions state
  const [transitionCustomText, setTransitionCustomText] = useState('');
  const [transitionStyle, setTransitionStyle] = useState('Physical match-cuts, whip pans, and J-cut sound bridges');
  const [transitionResult, setTransitionResult] = useState<TransitionPlanResult | null>(null);

  const selectedScript = useMemo(
    () => scripts.find((s) => s.id === selectedScriptId) || activeScript || scripts[0],
    [scripts, selectedScriptId, activeScript]
  );

  const activeMeta = useMemo(
    () => DIRECTOR_TOOLS_META.find((t) => t.id === activeTool) || DIRECTOR_TOOLS_META[0],
    [activeTool]
  );

  const currentResult = useMemo(() => {
    switch (activeTool) {
      case 'frame-doctor':
        return frameResult;
      case 'camera-recipe':
        return recipeResult;
      case 'shot-list':
        return shotListResult;
      case 'hook-autopsy':
        return hookResult;
      case 'packaging':
        return packagingResult;
      case 'set-rescue':
        return rescueResult;
      case 'transitions':
        return transitionResult;
    }
  }, [
    activeTool,
    frameResult,
    recipeResult,
    shotListResult,
    hookResult,
    packagingResult,
    rescueResult,
    transitionResult,
  ]);

  const flashFeedback = (label: string) => {
    setSavedFeedback(label);
    setTimeout(() => {
      setSavedFeedback((prev) => (prev === label ? null : prev));
    }, 2200);
  };

  const handlePickFrameFile = async (file?: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setFramePreviewUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load frame image.');
    }
  };

  const runToolRequest = async <T,>(
    tool: DirectorToolId,
    endpoint: string,
    payload: Record<string, unknown>,
    onSuccess: (result: T) => void
  ) => {
    setErrorMsg(null);
    setScheduleOpen(false);
    setLoadingTool(tool);
    try {
      const res = await aiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ecoMode: ultraEcoMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI Director could not complete this request.');
      }
      onSuccess(data.result as T);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error calling AI Director.');
    } finally {
      setLoadingTool(null);
    }
  };

  const handleRunFrameDoctor = () => {
    if (!framePreviewUrl) {
      setErrorMsg('Upload or snap a test frame photo first.');
      return;
    }
    const { mimeType, base64 } = stripDataUrlPrefix(framePreviewUrl);
    void runToolRequest<FrameDoctorResult>(
      'frame-doctor',
      '/api/director/frame-doctor',
      {
        imageBase64: base64,
        mimeType,
        shotGoal: frameShotGoal,
        gearNote: frameGearNote,
      },
      setFrameResult
    );
  };

  const handleRunCameraRecipe = () => {
    const resolvedGear =
      recipeGear === '__custom__'
        ? customRecipeGear.trim() || 'Custom camera / microphone setup'
        : recipeGear;
    void runToolRequest<CameraRecipeResult>(
      'camera-recipe',
      '/api/director/camera-recipe',
      {
        location: recipeLocation,
        mood: recipeMood,
        gear: resolvedGear,
        lightingCondition: recipeLighting,
      },
      setRecipeResult
    );
  };

  const handleRunShotList = () => {
    const digest = shotListCustomConcept.trim()
      ? shotListCustomConcept.trim()
      : selectedScript
        ? buildDirectorScriptDigest(selectedScript)
        : '';
    void runToolRequest<ShotListPlanResult>(
      'shot-list',
      '/api/director/shot-list',
      {
        scriptDigest: digest,
        soloConstraints: shotListConstraints,
      },
      (res) => {
        setShotListResult(res);
        setCheckedShotCodes({});
      }
    );
  };

  const handleRunHookAutopsy = () => {
    const input = hookDraftText.trim()
      ? hookDraftText.trim()
      : selectedScript
        ? buildDirectorScriptDigest(selectedScript)
        : '';
    void runToolRequest<HookAutopsyResult>(
      'hook-autopsy',
      '/api/director/hook-autopsy',
      {
        hookOrScript: input,
        performanceContext: performanceDigest,
        platformGoal: hookGoal,
      },
      setHookResult
    );
  };

  const handleRunPackaging = () => {
    const input = packagingTopic.trim()
      ? packagingTopic.trim()
      : selectedScript
        ? buildDirectorScriptDigest(selectedScript)
        : '';
    void runToolRequest<PackagingResult>(
      'packaging',
      '/api/director/packaging',
      {
        scriptOrTopic: input,
        niche: activeStyle.name,
      },
      setPackagingResult
    );
  };

  const handleRunSetRescue = (overrideBlocker?: string) => {
    const blockerText = (overrideBlocker ?? rescueBlocker).trim();
    if (overrideBlocker) setRescueBlocker(overrideBlocker);
    void runToolRequest<SetRescueResult>(
      'set-rescue',
      '/api/director/set-rescue',
      {
        blocker: blockerText,
        timeLeft: rescueTimeLeft,
        gearAndLocation: rescueGearLoc,
        activeScriptTitle: selectedScript?.title || '',
      },
      setRescueResult
    );
  };

  const handleRunTransitions = () => {
    const input = transitionCustomText.trim()
      ? transitionCustomText.trim()
      : selectedScript
        ? buildDirectorScriptDigest(selectedScript)
        : '';
    void runToolRequest<TransitionPlanResult>(
      'transitions',
      '/api/director/transitions',
      {
        scriptDigest: input,
        transitionStyle,
      },
      setTransitionResult
    );
  };

  const handleSaveCurrentResultToNotes = (priority: IdeaNotePriority = 'normal') => {
    if (!currentResult) return;
    const formatted = formatDirectorResultAsNote(activeTool, currentResult);
    const categoryMap: Record<DirectorToolId, IdeaNoteCategory> = {
      'frame-doctor': 'gear-edit',
      'camera-recipe': 'gear-edit',
      'shot-list': 'b-roll',
      transitions: 'gear-edit',
      'set-rescue': 'b-roll',
      'hook-autopsy': 'hook',
      packaging: 'film-idea',
    };
    onSaveToNotes({
      title: formatted.title,
      content: formatted.content,
      category: categoryMap[activeTool],
      priority: priority === 'important' || activeTool === 'set-rescue' ? 'important' : 'normal',
      remindAt: null,
    });
    flashFeedback(priority === 'important' ? 'Saved as Important Note' : 'Saved to Notes');
  };

  const handleScheduleCurrentResult = () => {
    if (!currentResult) return;
    const calTask = formatDirectorResultAsCalendarTask(activeTool, currentResult);
    onAddToCalendar({
      dateKey: scheduleDateKey || todayKey,
      title: calTask.title,
      notes: calTask.notes,
      category: calTask.category,
      priority: activeTool === 'set-rescue' ? 'important' : 'normal',
      linkedScriptId: selectedScript?.id,
    });
    setScheduleOpen(false);
    flashFeedback(`Added to ${scheduleDateKey}`);
  };

  const handleCopyText = async (text: string, label = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      flashFeedback(label);
    } catch {
      // ignore clipboard errors
    }
  };

  const groupedTools = useMemo(
    () => [
      {
        id: 'cameraman',
        label: tVis('visual:directorToolkit.groups.cameraman'),
        tools: DIRECTOR_TOOLS_META.filter((t) => t.group === 'cameraman'),
      },
      {
        id: 'filmmaker',
        label: tVis('visual:directorToolkit.groups.filmmaker'),
        tools: DIRECTOR_TOOLS_META.filter((t) => t.group === 'filmmaker'),
      },
      {
        id: 'social',
        label: tVis('visual:directorToolkit.groups.social'),
        tools: DIRECTOR_TOOLS_META.filter((t) => t.group === 'social'),
      },
    ],
    [tVis]
  );

  const isRunning = loadingTool === activeTool;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
      {/* Left Role-Grouped Tool Selector */}
      <aside
        aria-label={tVis('visual:directorToolkit.aiDirectorProTools')}
        className="lg:col-span-3 bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-4"
      >
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#2BB3C0]">{tVis('visual:directorToolkit.proDirectorSuite')}</p>
          <p className="text-xs text-[#8CA0AB] leading-relaxed">{tVis('visual:directorToolkit.pickOneFocusedToolInstead')}</p>
        </div>

        <div className="space-y-4">
          {groupedTools.map((group) => (
            <div key={group.id} className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#6D828D] px-1">
                {group.label}
              </div>
              <div className="space-y-1">
                {group.tools.map((tool) => {
                  const Icon = TOOL_ICONS[tool.id];
                  const isActive = activeTool === tool.id;
                  const isRescue = tool.id === 'set-rescue';
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      data-testid={`director-tool-tab-${tool.id}`}
                      onClick={() => {
                        onSelectTool(tool.id);
                        setErrorMsg(null);
                        setScheduleOpen(false);
                      }}
                      className={`w-full min-h-[42px] px-3 py-2 rounded-lg border text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                        isActive
                          ? isRescue
                            ? 'bg-[#2A170C] border-[#38bdf8] text-[#F1F5F6]'
                            : 'bg-[#12242C] border-[#2BB3C0] text-[#F1F5F6]'
                          : 'bg-[#090F13] border-[#1A2830] text-[#A2B3BC] hover:border-[#2C404C] hover:text-[#F1F5F6]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? isRescue
                              ? 'text-[#38bdf8]'
                              : 'text-[#2BB3C0]'
                            : 'text-[#6D828D]'
                        }`}
                      />
                      <span className="text-xs font-semibold truncate">{tool.shortTitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Main Active Tool Workspace */}
      <section
        aria-label={activeMeta.title}
        className="lg:col-span-9 bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 sm:p-6 space-y-5"
      >
        {/* Tool Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#1A2830] pb-4">
          <div className="space-y-1">
            <p className="text-[11px] font-mono text-[#2BB3C0]">
              {activeMeta.groupLabel}{tVis('visual:directorToolkit.youtumaxDirector')}</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F1F5F6] leading-tight">
              {activeMeta.title}
            </h2>
          </div>

          {scripts.length > 0 &&
            (activeTool === 'shot-list' ||
              activeTool === 'hook-autopsy' ||
              activeTool === 'packaging' ||
              activeTool === 'transitions') && (
              <div className="shrink-0 space-y-1 min-w-[210px]">
                <label
                  htmlFor="director-script-context-select"
                  className="block text-[11px] font-mono text-[#7D939E]"
                >{tVis('visual:directorToolkit.activeScriptContext')}</label>
                <ObsidianSelect
                  id="director-script-context-select"
                  size="sm"
                  ariaLabel={tVis('visual:ariaLabels.activeScriptContext')}
                  value={selectedScript?.id || ''}
                  onChange={setSelectedScriptId}
                  options={scripts.slice(0, 20).map((sc) => ({
                    value: sc.id,
                    label: sc.title,
                  }))}
                />
              </div>
            )}
        </div>

        {/* === TOOL 1: LIVE FRAME & LIGHTING DOCTOR === */}
        {activeTool === 'frame-doctor' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-5 space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  aria-label={tVis('visual:directorToolkit.uploadOrSnapTestFrame')}
                  onChange={(e) => void handlePickFrameFile(e.target.files?.[0])}
                  className="hidden"
                />
                {framePreviewUrl ? (
                  <div className="relative rounded-lg overflow-hidden border border-[#24353F] bg-[#090F13]">
                    <img
                      src={framePreviewUrl}
                      alt={tVis('visual:directorToolkit.uploadedTestFrameForLighting')}
                      className="w-full max-h-[280px] object-cover"
                    />
                    <button
                      type="button"
                      aria-label={tVis('visual:directorToolkit.removeTestFrame')}
                      onClick={() => {
                        setFramePreviewUrl(null);
                        setFrameResult(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="absolute top-2 right-2 p-1.5 rounded-md bg-[#070B0E]/85 text-[#F1F5F6] hover:text-[#FCA5A5] border border-[#24353F] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="frame-doctor-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full min-h-[190px] rounded-lg border border-dashed border-[#2C424F] hover:border-[#2BB3C0] bg-[#090F13] p-5 flex flex-col items-center justify-center text-center gap-2 transition-colors cursor-pointer"
                  >
                    <Upload className="w-6 h-6 text-[#2BB3C0]" />
                    <span className="text-sm font-semibold text-[#F1F5F6]">{tVis('visual:directorToolkit.snapPhotoOrUploadTest')}</span>
                    <span className="text-xs text-[#7D939E]">{tVis('visual:directorToolkit.jpegPngOrWebpAuto')}</span>
                  </button>
                )}
              </div>

              <div className="md:col-span-7 space-y-3">
                <div className="space-y-1">
                  <label htmlFor="frame-goal-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.whatShotIsThisOptional')}</label>
                  <input
                    id="frame-goal-input"
                    type="text"
                    value={frameShotGoal}
                    onChange={(e) => setFrameShotGoal(e.target.value)}
                    placeholder={tVis('visual:directorToolkit.eGTalkingHeadAt')}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="frame-gear-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.cameraLens')}</label>
                  <input
                    id="frame-gear-input"
                    type="text"
                    value={frameGearNote}
                    onChange={(e) => setFrameGearNote(e.target.value)}
                    className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="run-frame-doctor-btn"
                    disabled={isRunning || !framePreviewUrl}
                    onClick={handleRunFrameDoctor}
                    className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
                  >
                    {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Aperture className="w-4 h-4" />}
                    <span>{isRunning ? tVis('visual:auto.inspectingFrame') : tVis('visual:auto.critiqueFrameLighting')}</span>
                  </button>
                  {framePreviewUrl && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[42px] px-3.5 py-2 text-xs font-medium text-[#C6D4DB] bg-[#090F13] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer"
                    >{tVis('visual:directorToolkit.replacePhoto')}</button>
                  )}
                </div>
              </div>
            </div>

            {frameResult && (
              <div data-testid="frame-doctor-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <div className="p-4 rounded-lg bg-[#0B171D] border border-[#2BB3C0]/40 space-y-1">
                  <span className="text-[11px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.dpVerdict')}</span>
                  <p className="text-sm sm:text-base font-semibold text-[#F1F5F6]">
                    {frameResult.overallVerdict}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[11px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.composition')}</div>
                    <p className="text-xs text-[#D7E2E7] leading-relaxed">{frameResult.compositionAudit}</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[11px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.lighting')}</div>
                    <p className="text-xs text-[#D7E2E7] leading-relaxed">{frameResult.lightingAudit}</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[11px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.background')}</div>
                    <p className="text-xs text-[#D7E2E7] leading-relaxed">{frameResult.backgroundAudit}</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:directorToolkit.k3Instant30SecondFixes')}</h3>
                  <div className="space-y-2">
                    {frameResult.quickFixes.map((fix) => (
                      <div
                        key={fix.step}
                        className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] flex items-start gap-3"
                      >
                        <span className="w-6 h-6 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/40 text-[#38bdf8] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                          {fix.step}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#F1F5F6]">{fix.action}</span>
                            <span className="font-mono text-[11px] text-[#2BB3C0]">{fix.timeEstimate}</span>
                          </div>
                          <p className="text-xs text-[#8CA0AB]">{fix.why}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37]">
                  <span className="text-[11px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.cameraTweak')}{' '}</span>
                  <span className="text-xs sm:text-sm text-[#E2EBEE]">{frameResult.cameraTweak}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TOOL 2: EXACT GEAR & CAMERA RECIPE === */}
        {activeTool === 'camera-recipe' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-[#7D939E]">{tVis('visual:directorToolkit.quickLocationPresets')}</span>
              <div className="flex flex-wrap gap-1.5">
                {CAMERA_LOCATION_PRESETS.map((loc, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRecipeLocation(loc)}
                    className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors cursor-pointer text-left ${
                      recipeLocation === loc
                        ? 'bg-[#12242C] border-[#2BB3C0] text-[#F1F5F6]'
                        : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
                    }`}
                  >
                    {loc.slice(0, 42)}
                    {loc.length > 42 ? '…' : ''}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="recipe-location-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.locationAmpScene')}</label>
                <input
                  id="recipe-location-input"
                  data-testid="camera-recipe-location"
                  type="text"
                  value={recipeLocation}
                  onChange={(e) => setRecipeLocation(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="recipe-gear-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.yourCameraGear')}</label>
                <ObsidianSelect
                  id="recipe-gear-input"
                  size="sm"
                  data-testid="camera-recipe-gear-select"
                  ariaLabel={tVis('visual:ariaLabels.yourCameraOrGear')}
                  value={
                    recipeGear === '__custom__' || CAMERA_GEAR_PRESETS.includes(recipeGear)
                      ? recipeGear
                      : '__custom__'
                  }
                  onChange={setRecipeGear}
                  options={[
                    ...CAMERA_GEAR_PRESETS.map((g) => ({ value: g, label: g })),
                    { value: '__custom__', label: 'Other / Custom Setup...' },
                  ]}
                />
                {recipeGear === '__custom__' && (
                  <input
                    id="recipe-custom-gear-input"
                    data-testid="camera-recipe-custom-gear-input"
                    type="text"
                    value={customRecipeGear}
                    onChange={(e) => setCustomRecipeGear(e.target.value)}
                    placeholder={tVis('visual:directorToolkit.eGSonyZvE10')}
                    className="mt-1.5 w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#2BB3C0]/60 rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="recipe-mood-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.moodVisualTarget')}</label>
                <input
                  id="recipe-mood-input"
                  type="text"
                  value={recipeMood}
                  onChange={(e) => setRecipeMood(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="recipe-lighting-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.lightingCondition')}</label>
                <input
                  id="recipe-lighting-input"
                  type="text"
                  value={recipeLighting}
                  onChange={(e) => setRecipeLighting(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>

            <button
              type="button"
              data-testid="run-camera-recipe-btn"
              disabled={isRunning || !recipeLocation.trim()}
              onClick={handleRunCameraRecipe}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sliders className="w-4 h-4" />}
              <span>{isRunning ? tVis('visual:auto.dialingSettings') : tVis('visual:auto.generateExactCameraRecipe')}</span>
            </button>

            {recipeResult && (
              <div data-testid="camera-recipe-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <h3 className="font-display text-xl font-bold text-[#F1F5F6]">
                  {recipeResult.recipeTitle}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[
                    { label: 'LENS', value: recipeResult.lensChoice },
                    { label: 'FRAME RATE', value: recipeResult.frameRate },
                    { label: 'SHUTTER (180°)', value: recipeResult.shutterSpeed },
                    { label: 'ND FILTER', value: recipeResult.ndFilter },
                    { label: 'COLOR PROFILE', value: recipeResult.colorProfile },
                    { label: 'WHITE BALANCE', value: recipeResult.whiteBalanceKelvin },
                    { label: 'EXPOSURE', value: recipeResult.exposureTarget },
                    { label: 'AUDIO TIP', value: recipeResult.audioTip },
                  ].map((spec) => (
                    <div
                      key={spec.label}
                      className="p-3 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1"
                    >
                      <div className="text-[10px] font-mono text-[#2BB3C0]">{spec.label}</div>
                      <p className="text-xs text-[#E2EBEE] leading-snug">{spec.value}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:directorToolkit.k3ShotInstantMiniPlan')}</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {recipeResult.threeShotMiniPlan.map((shot) => (
                      <div
                        key={shot.shotNumber}
                        className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="text-[#38bdf8] font-semibold">{tVis('visual:directorToolkit.shot')}{' '}{shot.shotNumber}</span>
                          <span className="text-[#8CA0AB] tabular-nums">{shot.duration}</span>
                        </div>
                        <p className="text-xs font-semibold text-[#F1F5F6]">{shot.framing}</p>
                        <p className="text-xs text-[#2BB3C0]">{shot.movement}</p>
                        <p className="text-xs text-[#8CA0AB] leading-snug">{shot.purpose}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TOOL 3: SOLO SHOOT-DAY SHOT LIST & BLOCKING === */}
        {activeTool === 'shot-list' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="shotlist-custom-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.optionalCustomIdeaLeaveBlank')}</label>
                <textarea
                  id="shotlist-custom-input"
                  rows={2}
                  value={shotListCustomConcept}
                  onChange={(e) => setShotListCustomConcept(e.target.value)}
                  placeholder={
                    selectedScript
                      ? tVis('visual:auto.usingAutomaticallyOrTypeCustom', { v1: selectedScript.title })
                      : tVis('visual:auto.describeYourReelIdeaOr')
                  }
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="shotlist-constraints-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.soloShootSetupConstraints')}</label>
                <textarea
                  id="shotlist-constraints-input"
                  rows={2}
                  value={shotListConstraints}
                  onChange={(e) => setShotListConstraints(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>

            <button
              type="button"
              data-testid="run-shot-list-btn"
              disabled={isRunning || (!selectedScript && !shotListCustomConcept.trim())}
              onClick={handleRunShotList}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clapperboard className="w-4 h-4" />}
              <span>{isRunning ? tVis('visual:auto.blockingSoloSetups') : tVis('visual:auto.directThisShootBatchShot')}</span>
            </button>

            {shotListResult && (
              <div data-testid="shot-list-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-lg bg-[#0B171D] border border-[#2BB3C0]/40">
                  <p className="text-sm text-[#F1F5F6] font-medium">{shotListResult.shootSummary}</p>
                  <span className="font-mono text-xs text-[#2BB3C0] tabular-nums shrink-0">
                    ~{shotListResult.estimatedShootMinutes}{tVis('visual:directorToolkit.minTotalShoot')}</span>
                </div>

                <div className="space-y-3">
                  {shotListResult.setupGroups.map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="rounded-lg bg-[#090F13] border border-[#1E2E37] p-4 space-y-3"
                    >
                      <div className="space-y-1 border-b border-[#18252D] pb-2.5">
                        <h3 className="font-display text-lg font-bold text-[#38bdf8]">
                          {group.setupName}
                        </h3>
                        <p className="text-xs text-[#C6D4DB]">
                          <span className="font-mono text-[#7D939E]">{tVis('visual:directorToolkit.camera')}{' '}</span>
                          {group.cameraPlacement}
                        </p>
                        <p className="text-xs text-[#8CA0AB]">
                          <span className="font-mono text-[#7D939E]">{tVis('visual:directorToolkit.light')}{' '}</span>
                          {group.lightingNote}
                        </p>
                      </div>

                      <div className="space-y-2">
                        {group.shots.map((shot) => {
                          const shotKey = `${gIdx}-${shot.shotCode}`;
                          const done = Boolean(checkedShotCodes[shotKey]);
                          return (
                            <div
                              key={shotKey}
                              className={`p-3 rounded-md border flex items-start gap-3 transition-colors ${
                                done
                                  ? 'bg-[#091512] border-[#1E3B2B] opacity-75'
                                  : 'bg-[#0D1418] border-[#1E2E37]'
                              }`}
                            >
                              <button
                                type="button"
                                aria-label={tVis('visual:auto.markShotFilmed', { v1: shot.shotCode })}
                                onClick={() =>
                                  setCheckedShotCodes((prev) => ({ ...prev, [shotKey]: !prev[shotKey] }))
                                }
                                className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                                  done
                                    ? 'bg-[#34D399] border-[#34D399] text-[#070B0E]'
                                    : 'border-[#344A56] hover:border-[#34D399]'
                                }`}
                              >
                                {done && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                              </button>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono">
                                  <span className="text-[#2BB3C0] font-semibold">{shot.shotCode}</span>
                                  <span className="text-[#5B707B]">·</span>
                                  <span className="text-[#A2B3BC]">{shot.beatRef}</span>
                                  <span className="text-[#5B707B]">·</span>
                                  <span className="text-[#38bdf8]">{shot.movement}</span>
                                </div>
                                <p className={`text-sm font-medium ${done ? 'line-through text-[#6D828D]' : 'text-[#F1F5F6]'}`}>
                                  {shot.framing} — {shot.spokenOrAction}
                                </p>
                                <p className="text-xs text-[#8CA0AB]">{tVis('visual:directorToolkit.soloTip')}{' '}{shot.soloTip}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TOOL 4: VIRAL HOOK & RETENTION AUTOPSY === */}
        {activeTool === 'hook-autopsy' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="hook-autopsy-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.pasteADraftHookScript')}</label>
                <VoiceDictationButton
                  compact
                  label={tVis('visual:auto.dictate')}
                  onTranscript={(txt) =>
                    setHookDraftText((prev) => (prev.trim() ? `${prev.trim()} ${txt}` : txt))
                  }
                />
              </div>
              <textarea
                id="hook-autopsy-input"
                rows={3}
                value={hookDraftText}
                onChange={(e) => setHookDraftText(e.target.value)}
                placeholder={
                  selectedScript
                    ? tVis('visual:auto.leaveEmptyToAuditOr', { v1: selectedScript.title })
                    : tVis('visual:auto.pasteYourOpening3Seconds')
                }
                className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                aria-label={tVis('visual:directorToolkit.retentionGoal')}
                value={hookGoal}
                onChange={(e) => setHookGoal(e.target.value)}
                className="flex-1 min-w-[220px] px-3 py-2 text-xs text-[#E2EBEE] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
              />
              <button
                type="button"
                data-testid="run-hook-autopsy-btn"
                disabled={isRunning || (!selectedScript && !hookDraftText.trim())}
                onClick={handleRunHookAutopsy}
                className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
                <span>{isRunning ? tVis('visual:auto.auditingRetention') : tVis('visual:auto.runHookRetentionAutopsy')}</span>
              </button>
            </div>

            {hookResult && (
              <div data-testid="hook-autopsy-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-8 p-4 rounded-lg bg-[#0B171D] border border-[#2BB3C0]/40 space-y-1">
                    <div className="text-[11px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.first3SecondsVerdict')}</div>
                    <p className="text-sm font-semibold text-[#F1F5F6]">{hookResult.first3SecondsVerdict}</p>
                  </div>
                  <div className="md:col-span-4 p-4 rounded-lg bg-[#1D110E] border border-[#38bdf8]/45 space-y-1">
                    <div className="text-[11px] font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.predictedSwipePoint')}</div>
                    <p className="font-mono text-xl font-bold text-[#F1F5F6] tabular-nums">
                      {hookResult.predictedDropOffSecond}
                    </p>
                    <p className="text-xs text-[#D7E2E7]">{hookResult.whyViewersSwipe}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[10px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.visualInterrupt')}</div>
                    <p className="text-xs text-[#D7E2E7]">{hookResult.visualInterruptNote}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[10px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.curiosityGap')}</div>
                    <p className="text-xs text-[#D7E2E7]">{hookResult.curiosityGapNote}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                    <div className="text-[10px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.pacingAmpCadence')}</div>
                    <p className="text-xs text-[#D7E2E7]">{hookResult.pacingNote}</p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:directorToolkit.k3SharperOpeningRewrites')}</h3>
                  <div className="space-y-2.5">
                    {hookResult.sharperOpeners.map((op, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-mono text-[#2BB3C0] font-semibold">
                            0{idx + 1}. {op.angleName}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onSendToBrainstorm(
                                `${op.angleName}\nOn-Screen: ${op.onScreenText}\nVisual: ${op.visualShot}\nOpening Line: ${op.spokenLine}`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
                          >
                            <span>{tVis('visual:directorToolkit.brainstormThis')}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-xs font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.onScreen')}{' '}{op.onScreenText}</p>
                        <p className="text-sm font-medium text-[#F1F5F6]">{tVis('visual:directorToolkit.ldquo')}{op.spokenLine}{tVis('visual:directorToolkit.rdquo')}</p>
                        <p className="text-xs text-[#A2B3BC]">{tVis('visual:directorToolkit.visual')}{' '}{op.visualShot}</p>
                        <p className="text-xs text-[#7D939E]">{tVis('visual:directorToolkit.whyItHolds')}{' '}{op.whyItHolds}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {hookResult.provenStructures.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {hookResult.provenStructures.map((st, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1"
                      >
                        <div className="text-xs font-semibold text-[#F1F5F6]">{st.name}</div>
                        <p className="text-xs text-[#8CA0AB]">{st.howToApply}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* === TOOL 5: PRE-POST PACKAGING & ALGORITHM CO-PILOT === */}
        {activeTool === 'packaging' && (
          <div className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="packaging-topic-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.optionalReelTopicCutSummary')}</label>
              <textarea
                id="packaging-topic-input"
                rows={2}
                value={packagingTopic}
                onChange={(e) => setPackagingTopic(e.target.value)}
                placeholder={
                  selectedScript
                    ? tVis('visual:auto.usingAutomaticallyOrPasteYour', { v1: selectedScript.title })
                    : tVis('visual:auto.describeYourFinishedReel')
                }
                className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
              />
            </div>

            <button
              type="button"
              data-testid="run-packaging-btn"
              disabled={isRunning || (!selectedScript && !packagingTopic.trim())}
              onClick={handleRunPackaging}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageCheck className="w-4 h-4" />}
              <span>{isRunning ? tVis('visual:auto.buildingLaunchKit') : tVis('visual:auto.buildPrePostPackagingKit')}</span>
            </button>

            {packagingResult && (
              <div data-testid="packaging-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <div className="space-y-2">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0]">{tVis('visual:directorToolkit.k45GridSafeCover')}</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {packagingResult.coverFrameConcepts.map((c, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] space-y-1.5"
                      >
                        <div className="font-display text-lg font-bold text-[#38bdf8]">
                          {c.gridSafeHeadline}
                        </div>
                        <p className="text-xs text-[#E2EBEE]">{c.visualFraming}</p>
                        <p className="text-[11px] text-[#7D939E]">{c.colorContrastNote}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-4 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.readyToPostCaption')}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            `${packagingResult.captionHook}\n\n${packagingResult.captionBody}`,
                            'Caption Copied'
                          )
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />{tVis('visual:directorToolkit.copy')}</button>
                    </div>
                    <p className="text-sm font-semibold text-[#F1F5F6]">{packagingResult.captionHook}</p>
                    <p className="text-xs text-[#C6D4DB] whitespace-pre-wrap leading-relaxed">
                      {packagingResult.captionBody}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.pinnedCommentSparkReplies')}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(packagingResult.pinnedComment, 'Comment Copied')
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />{tVis('visual:directorToolkit.copy')}</button>
                    </div>
                    <p className="text-sm text-[#F1F5F6] leading-relaxed">
                      {packagingResult.pinnedComment}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-[#38bdf8]">{tVis('visual:directorToolkit.k3AngleRepurposePlays')}</h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {packagingResult.repurposePlays.map((play, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37] flex flex-col justify-between gap-2.5"
                      >
                        <div className="space-y-1">
                          <span className="text-[10px] font-mono text-[#2BB3C0]">{play.format}</span>
                          <h4 className="text-sm font-semibold text-[#F1F5F6]">{play.angleTitle}</h4>
                          <p className="text-xs text-[#8CA0AB]">{play.hookIdea}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToBrainstorm(`${play.format}: ${play.angleTitle}\nHook: ${play.hookIdea}`)
                          }
                          className="self-start inline-flex items-center gap-1 text-xs font-semibold text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer"
                        >
                          <span>{tVis('visual:directorToolkit.sendToBrainstorm')}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TOOL 6: STUCK ON SET 30-SECOND RESCUE MODE (ADHD ANTI-FREEZE) === */}
        {activeTool === 'set-rescue' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className="text-[11px] font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.k1TapEmergencySituationsInstant')}</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SET_RESCUE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`rescue-preset-${preset.id}`}
                    disabled={isRunning}
                    onClick={() => handleRunSetRescue(preset.blocker)}
                    className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors cursor-pointer ${
                      rescueBlocker === preset.blocker
                        ? 'bg-[#2A170C] border-[#38bdf8] text-[#F1F5F6]'
                        : 'bg-[#090F13] border-[#24353F] text-[#D7E2E7] hover:border-[#38bdf8]'
                    }`}
                  >
                    {tVis(`visual:directorToolkit.rescuePresets.${preset.id}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6 space-y-1">
                <label htmlFor="rescue-blocker-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.orSayTypeWhatWent')}</label>
                <input
                  id="rescue-blocker-input"
                  type="text"
                  value={rescueBlocker}
                  onChange={(e) => setRescueBlocker(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>
              <div className="md:col-span-3 space-y-1">
                <label htmlFor="rescue-time-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.timeLeft')}</label>
                <input
                  id="rescue-time-input"
                  type="text"
                  value={rescueTimeLeft}
                  onChange={(e) => setRescueTimeLeft(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>
              <div className="md:col-span-3 space-y-1">
                <label htmlFor="rescue-gear-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.locationGear')}</label>
                <input
                  id="rescue-gear-input"
                  type="text"
                  value={rescueGearLoc}
                  onChange={(e) => setRescueGearLoc(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#38bdf8]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="run-set-rescue-btn"
                disabled={isRunning || !rescueBlocker.trim()}
                onClick={() => handleRunSetRescue()}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <LifeBuoy className="w-4 h-4" />}
                <span>{isRunning ? tVis('visual:auto.building30sRescue') : tVis('visual:auto.giveMeOneShotRight')}</span>
              </button>
              <VoiceDictationButton
                compact
                label={tVis('visual:auto.speakBlocker')}
                onTranscript={(txt) => setRescueBlocker(txt)}
              />
            </div>

            {rescueResult && (
              <div
                data-testid="set-rescue-result"
                className="p-5 rounded-xl bg-[#14100C] border border-[#38bdf8]/60 space-y-4"
              >
                <div className="space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#38bdf8]">{tVis('visual:directorToolkit.oneSingleStepNoOverthinking')}</span>
                  <h3 className="font-display text-2xl sm:text-3xl font-bold text-[#F1F5F6]">
                    {rescueResult.calmHeadline}
                  </h3>
                </div>

                <p className="text-base text-[#F1F5F6] font-medium leading-relaxed">
                  {rescueResult.singleActionNow}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] space-y-1">
                    <div className="text-[10px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.exactCameraPlacement')}</div>
                    <p className="text-sm text-[#E2EBEE]">{rescueResult.exactCameraPlacement}</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#24353F] space-y-1">
                    <div className="text-[10px] font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.sayRecordThis')}</div>
                    <p className="text-sm text-[#E2EBEE]">{rescueResult.exactSpokenOrVisualLine}</p>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-[#090F13] border border-[#1E2E37] space-y-1">
                  <div className="text-[10px] font-mono text-[#8CA0AB]">{tVis('visual:directorToolkit.k60SecondFallbackIfLow')}</div>
                  <p className="text-xs text-[#C6D4DB]">{rescueResult.sixtySecondFallback}</p>
                  <p className="text-xs text-[#2BB3C0] pt-1">{rescueResult.whyThisSavesTheShoot}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* === TOOL 7: VISUAL MATCH-CUT & TRANSITION PLANNER === */}
        {activeTool === 'transitions' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="transitions-beats-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.optionalCustomBeatsLeaveBlank')}</label>
                <textarea
                  id="transitions-beats-input"
                  rows={2}
                  value={transitionCustomText}
                  onChange={(e) => setTransitionCustomText(e.target.value)}
                  placeholder={
                    selectedScript
                      ? tVis('visual:auto.usingBeatsAutomaticallyOrDescribe', { v1: selectedScript.title })
                      : tVis('visual:auto.describeBeat1Beat2')
                  }
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="transitions-style-input" className="text-xs font-medium text-[#A2B3BC]">{tVis('visual:directorToolkit.transitionStyle')}</label>
                <textarea
                  id="transitions-style-input"
                  rows={2}
                  value={transitionStyle}
                  onChange={(e) => setTransitionStyle(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md resize-none focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>

            <button
              type="button"
              data-testid="run-transitions-btn"
              disabled={isRunning || (!selectedScript && !transitionCustomText.trim())}
              onClick={handleRunTransitions}
              className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
            >
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
              <span>{isRunning ? tVis('visual:auto.choreographingCuts') : tVis('visual:auto.planMatchCutsTransitions')}</span>
            </button>

            {transitionResult && (
              <div data-testid="transitions-result" className="space-y-4 pt-3 border-t border-[#1A2830]">
                <div className="p-3.5 rounded-lg bg-[#0B171D] border border-[#2BB3C0]/40 text-sm text-[#F1F5F6]">
                  <span className="font-mono text-xs text-[#2BB3C0] mr-2">{tVis('visual:directorToolkit.editRhythm')}</span>
                  {transitionResult.editRhythmTip}
                </div>

                <div className="space-y-3">
                  {transitionResult.transitions.map((tr, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-lg bg-[#090F13] border border-[#24353F] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-lg font-bold text-[#F1F5F6]">{tr.name}</h3>
                        <span className="font-mono text-xs text-[#38bdf8]">
                          {tr.betweenBeats} · {tr.type}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        <div className="p-3 rounded-md bg-[#0D1418] border border-[#1E2E37] space-y-1">
                          <div className="text-[10px] font-mono text-[#2BB3C0]">{tVis('visual:directorToolkit.filmShotAOutFrame')}</div>
                          <p className="text-xs text-[#E2EBEE] leading-relaxed">{tr.inFrameInstructions}</p>
                        </div>
                        <div className="p-3 rounded-md bg-[#0D1418] border border-[#1E2E37] space-y-1">
                          <div className="text-[10px] font-mono text-[#38bdf8]">{tVis('visual:directorToolkit.filmShotBInFrame')}</div>
                          <p className="text-xs text-[#E2EBEE] leading-relaxed">{tr.outFrameInstructions}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                        <div className="text-[#C6D4DB]">
                          <span className="font-mono text-[#7D939E]">{tVis('visual:directorToolkit.editingColor')}{' '}</span>
                          {tr.resolveEditTip}
                        </div>
                        <div className="text-[#C6D4DB]">
                          <span className="font-mono text-[#7D939E]">{tVis('visual:directorToolkit.soundBridge')}{' '}</span>
                          {tr.soundBridge}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Error Display */}
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-md"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Unified Action Footer when a result is present */}
        {currentResult && (
          <div className="pt-4 border-t border-[#1A2830] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="director-save-important-note-btn"
                onClick={() => handleSaveCurrentResultToNotes('important')}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#191a1f] border border-[#38bdf8]/65 hover:border-[#38bdf8] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <StickyNote className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{tVis('visual:directorToolkit.saveImportantNote')}</span>
              </button>

              <button
                type="button"
                data-testid="director-save-to-notes-btn"
                onClick={() => handleSaveCurrentResultToNotes('normal')}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#12242C] border border-[#2BB3C0]/55 hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <StickyNote className="w-3.5 h-3.5 text-[#2BB3C0]" />
                <span>{tVis('visual:directorToolkit.saveToNotes')}</span>
              </button>

              <button
                type="button"
                data-testid="director-schedule-toggle-btn"
                onClick={() => setScheduleOpen((prev) => !prev)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F1F5F6] bg-[#090F13] border border-[#24353F] hover:border-[#38bdf8] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{tVis('visual:directorToolkit.addToCalendar')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const formatted = formatDirectorResultAsNote(activeTool, currentResult);
                  void handleCopyText(`${formatted.title}\n\n${formatted.content}`, 'Copied');
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#090F13] border border-[#1E2E37] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{tVis('visual:directorToolkit.copy')}</span>
              </button>
            </div>

            {savedFeedback && (
              <span
                role="status"
                className="inline-flex items-center gap-1 text-xs font-mono text-[#34D399]"
              >
                <Check className="w-3.5 h-3.5" />
                {savedFeedback}
              </span>
            )}

            {scheduleOpen && (
              <div className="w-full pt-2 flex flex-wrap items-center gap-2">
                <label htmlFor="director-schedule-date" className="text-xs text-[#8CA0AB]">{tVis('visual:directorToolkit.pickDay')}</label>
                <input
                  id="director-schedule-date"
                  type="date"
                  value={scheduleDateKey}
                  onChange={(e) => setScheduleDateKey(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono text-[#F1F5F6] bg-[#090F13] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
                <button
                  type="button"
                  onClick={handleScheduleCurrentResult}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                >{tVis('visual:directorToolkit.scheduleOnDay')}</button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
