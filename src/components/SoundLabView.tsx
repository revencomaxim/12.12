import React, { useEffect, useMemo, useRef, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  Activity,
  Check,
  Copy,
  Disc3,
  Download,
  FileAudio,
  Film,
  Loader2,
  Music,
  Play,
  Sliders,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { MusicTrackRecord, ScriptBlueprint } from '../types/script';
import { parseJsonResponse } from '../utils/scriptUtils';
import {
  analyzeUploadedAudioBeats,
  BeatGridAnalysis,
  encodeWavFromPcm,
  SoundStemMode,
  synthesizeCinematicTrackPcm,
} from '../utils/soundEngineUtils';
import {
  buildNleProjectFromSoundTrack,
  generateEdl,
  generateFcpxml,
  triggerTextFileDownload,
} from '../utils/nleExportUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SoundLabViewProps {
  savedScripts: ScriptBlueprint[];
  tracks: MusicTrackRecord[];
  onTrackGenerated: (track: MusicTrackRecord) => void;
  preferredAudioFormat?: 'wav' | 'm4a';
}

const SOUNDTRACK_PRESETS = [
  {
    label: 'Darkroom Focus',
    mood: 'Moody Ambient',
    prompt:
      'Minimalist moody ambient soundtrack for an educational creator reel, deep warm analog sub bass, subtle vinyl crackle, soft Rhodes chord swells, sparse crisp percussion, 96 BPM, leave headroom for voiceover.',
  },
  {
    label: 'High-Contrast Drive',
    mood: 'Dark Electronic Energy',
    prompt:
      'Modern dark electronic track for a high-energy short-form video, atmospheric intro with distant piano and risers, hard minimalist beat drop at 0:06, pulsing bassline, 122 BPM.',
  },
  {
    label: 'Golden Hour Travel',
    mood: 'Nostalgic Indie',
    prompt:
      'Warm indie-electronic travel montage blueprint, acoustic guitar harmonics, soft analog synth pads, crisp rimshot groove, sunrise cinematic vibe, 108 BPM.',
  },
  {
    label: 'Tension Story Hook',
    mood: 'Suspense & Payoff',
    prompt:
      'Clean documentary tension cue for a contrarian 40-second story reel, ticking muted synth pulse, subtle brass swell, decisive snare hit and clean beat drop at 0:18, 114 BPM.',
  },
];

const STEM_MODES: Array<{ id: SoundStemMode; label: string }> = [
  { id: 'full', label: 'Full Mix' },
  { id: 'riser', label: 'Riser (4s)' },
  { id: 'subdrop', label: 'Sub-Drop (3s)' },
  { id: 'ambient', label: 'Ambient Bed' },
];

export const SoundLabView: React.FC<SoundLabViewProps> = ({
  savedScripts,
  tracks,
  onTrackGenerated,
  preferredAudioFormat = 'wav',
}) => {
  useRequireNamespace('explore');
  const { t: tUi } = useLanguage();
  const activeScript = savedScripts.find((s) => !s.archived) || savedScripts[0] || null;
  const [title, setTitle] = useState('Darkroom Edit Cue');
  const [prompt, setPrompt] = useState(SOUNDTRACK_PRESETS[0].prompt);
  const [mood, setMood] = useState(SOUNDTRACK_PRESETS[0].mood);
  const [mode, setMode] = useState<'clip' | 'pro'>('clip');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTrack, setActiveTrack] = useState<MusicTrackRecord | null>(tracks[0] || null);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [activeStem, setActiveStem] = useState<SoundStemMode>('full');
  const [playProgressPct, setPlayProgressPct] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [uploadedBeatGrid, setUploadedBeatGrid] = useState<{
    fileName: string;
    analysis: BeatGridAnalysis;
  } | null>(null);
  const [isAnalyzingAudio, setIsAnalyzingAudio] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const auditionTimerRef = useRef<number | null>(null);
  const playRafRef = useRef<number | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const synthPreview = useMemo(() => {
    if (!activeTrack) return null;
    return synthesizeCinematicTrackPcm(activeTrack, activeStem, 24000);
  }, [activeTrack, activeStem]);

  const stopAudition = () => {
    if (auditionTimerRef.current !== null) {
      window.clearTimeout(auditionTimerRef.current);
      auditionTimerRef.current = null;
    }
    if (playRafRef.current !== null) {
      window.cancelAnimationFrame(playRafRef.current);
      playRafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // ignore stop errors
      }
      sourceNodeRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsAuditioning(false);
    setPlayProgressPct(0);
  };

  useEffect(() => {
    return () => {
      stopAudition();
    };
  }, []);

  const handleAuditionSynthMix = (track: MusicTrackRecord, stemOverride?: SoundStemMode) => {
    if (isAuditioning && !stemOverride) {
      stopAudition();
      return;
    }
    stopAudition();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const targetStem = stemOverride || activeStem;
    const synth = synthesizeCinematicTrackPcm(track, targetStem, 24000);

    const ctx = new AudioCtx({ sampleRate: 24000 });
    audioCtxRef.current = ctx;
    const buffer = ctx.createBuffer(2, synth.left.length, 24000);
    buffer.copyToChannel(new Float32Array(synth.left), 0);
    buffer.copyToChannel(new Float32Array(synth.right), 1);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    sourceNodeRef.current = src;

    const startedAt = performance.now();
    const totalMs = Math.max(500, Math.round(synth.beatGrid.durationSec * 1000));
    setIsAuditioning(true);
    setPlayProgressPct(0);
    src.start(0);

    const tick = () => {
      const elapsed = performance.now() - startedAt;
      const pct = Math.min(100, (elapsed / totalMs) * 100);
      setPlayProgressPct(pct);
      if (elapsed < totalMs) {
        playRafRef.current = window.requestAnimationFrame(tick);
      }
    };
    playRafRef.current = window.requestAnimationFrame(tick);

    auditionTimerRef.current = window.setTimeout(() => {
      stopAudition();
    }, totalMs + 120);
  };

  const handleDownloadWavStem = (stem: SoundStemMode) => {
    if (!activeTrack) return;
    const synth = synthesizeCinematicTrackPcm(activeTrack, stem, 24000);
    const wavBuffer = encodeWavFromPcm([synth.left, synth.right], 24000);
    const blob = new Blob([wavBuffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = (activeTrack.title || 'sound-cue')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    link.href = url;
    link.download = `${slug || 'sound-cue'}-${stem}.wav`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleUploadAudioForBeatDetect = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setIsAnalyzingAudio(true);
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio decoding unavailable in this browser.');
      const arr = await file.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(arr);
        const channelData = decoded.getChannelData(0);
        const analysis = analyzeUploadedAudioBeats(channelData, decoded.sampleRate);
        setUploadedBeatGrid({ fileName: file.name, analysis });
      } finally {
        ctx.close().catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not decode uploaded audio file.');
    } finally {
      setIsAnalyzingAudio(false);
    }
  };

  const handleExportSoundMarkers = (format: 'fcpxml' | 'edl') => {
    const targetTrack: MusicTrackRecord =
      activeTrack || {
        id: 'uploaded-audio',
        title: uploadedBeatGrid?.fileName || 'Uploaded Beat Grid',
        prompt: '',
        model: 'gemini-4-hydrogen',
        mood: 'Beat Grid',
        lyrics: '',
        blueprint: {
          bpm: uploadedBeatGrid?.analysis.bpm || 110,
          musicalKey: 'Custom',
          genreStyle: 'Uploaded Audio',
          durationSeconds: uploadedBeatGrid?.analysis.durationSec || 20,
          instrumentLayers: [],
          mixGuide: '',
          royaltyFreeSearchTerms: [],
          beatCues: uploadedBeatGrid
            ? [
                {
                  timestamp: `${uploadedBeatGrid.analysis.dropTimeSec}s`,
                  section: 'Peak Drop',
                  energyLevel: 'Peak',
                  sfxLayer: 'Impact / Cut',
                  editCue: `Main drop detected at ${uploadedBeatGrid.analysis.dropTimeSec}s`,
                },
              ]
            : [],
        },
        createdAt: new Date().toISOString(),
      };

    const beatTimes =
      uploadedBeatGrid?.analysis.beatTimesSec ||
      synthPreview?.beatGrid.beatTimesSec ||
      [];
    const nleProj = buildNleProjectFromSoundTrack(targetTrack, beatTimes, 24);
    const slug = (targetTrack.title || 'sound-markers')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    if (format === 'fcpxml') {
      triggerTextFileDownload(`${slug || 'beat-grid'}.fcpxml`, generateFcpxml(nleProj), 'application/xml');
    } else {
      triggerTextFileDownload(`${slug || 'beat-grid'}.edl`, generateEdl(nleProj), 'text/plain');
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePullFromScript = () => {
    if (!activeScript) return;
    setTitle(`${activeScript.title} — Sound Blueprint`);
    setMood(activeScript.category || 'Cinematic Reel');
    setPrompt(
      `Soundtrack & SFX cue sheet for a ${activeScript.targetLength} short-form reel titled "${activeScript.title}". Goal: ${activeScript.goal}. Focused atmosphere, subtle pulse during voiceover, crisp riser + sub-drop on the payoff beat, clean headroom for dialogue.`
    );
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    stopAudition();
    setIsGenerating(true);
    setError(null);

    try {
      const res = await aiFetch('/api/music/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), mode }),
      });
      const data = await parseJsonResponse<{
        error?: string;
        title?: string;
        mood?: string;
        lyrics?: string;
        blueprint?: MusicTrackRecord['blueprint'];
      }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not generate soundtrack blueprint.');

      const newTrack: MusicTrackRecord = {
        id: `track-${Date.now()}`,
        title: title.trim() || data.title || 'Untitled Sound Blueprint',
        prompt: prompt.trim(),
        model: 'gemini-4-hydrogen',
        mood: data.mood || mood || 'Cinematic',
        lyrics: data.lyrics || '',
        blueprint: data.blueprint,
        createdAt: new Date().toISOString(),
      };
      setActiveTrack(newTrack);
      onTrackGenerated(newTrack);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build soundtrack blueprint.');
    } finally {
      setIsGenerating(false);
    }
  };

  const displayBars =
    uploadedBeatGrid?.analysis.energyBars || synthPreview?.beatGrid.energyBars || [];
  const displayBpm =
    uploadedBeatGrid?.analysis.bpm || synthPreview?.beatGrid.bpm || activeTrack?.blueprint?.bpm || 108;
  const displayDropSec =
    uploadedBeatGrid?.analysis.dropTimeSec ?? synthPreview?.beatGrid.dropTimeSec ?? 6;
  const displayDurationSec =
    uploadedBeatGrid?.analysis.durationSec || synthPreview?.beatGrid.durationSec || 16;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1A2830] pb-5">
        <div>
          <p className="text-xs font-mono text-[#2BB3C0] mb-1">{tUi('explore:soundLab.multiStemWavSynthBeatGrid')}{' '}</p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#F1F5F6] leading-tight">{tUi('explore:soundLab.soundLab')}{' '}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <input
            ref={uploadInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg"
            className="sr-only"
            onChange={(e) => {
              void handleUploadAudioForBeatDetect(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isAnalyzingAudio}
            onClick={() => uploadInputRef.current?.click()}
            data-testid="sound-upload-beat-btn"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#E2EBEE] bg-[#111B21] hover:bg-[#192830] border border-[#24353F] hover:border-[#2BB3C0] rounded-md transition-colors cursor-pointer"
          >
            {isAnalyzingAudio ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
            ) : (
              <Upload className="w-3.5 h-3.5 text-[#2BB3C0]" />
            )}
            <span>{tUi('explore:soundLab.detectBpmDrop')}</span>
          </button>

          {activeScript && (
            <button
              type="button"
              onClick={handlePullFromScript}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#F1F5F6] bg-[#111B21] hover:bg-[#192830] border border-[#24353F] rounded-md transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />{tUi('explore:soundLab.scoreActiveScript')}{' '}</button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Composer Form */}
        <section className="lg:col-span-6 bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('clip')}
              className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                mode === 'clip'
                  ? 'bg-[#122028] border-[#2BB3C0] text-[#F1F5F6]'
                  : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              <div className="text-xs font-mono text-[#2BB3C0]">{tUi('explore:soundLab.n35sReelCueSheet')}</div>
              <div className="text-sm font-semibold mt-0.5">{tUi('explore:soundLab.shortFormReel')}</div>
              <div className="text-xs text-[#7D939E] mt-0.5">{tUi('explore:soundLab.tightHookToDropPacing')}</div>
            </button>
            <button
              type="button"
              onClick={() => setMode('pro')}
              className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                mode === 'pro'
                  ? 'bg-[#122028] border-[#2BB3C0] text-[#F1F5F6]'
                  : 'bg-[#090F13] border-[#1E2E37] text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              <div className="text-xs font-mono text-[#2BB3C0]">{tUi('explore:soundLab.n90sMiniDocScore')}</div>
              <div className="text-sm font-semibold mt-0.5">{tUi('explore:soundLab.fullStoryArc')}</div>
              <div className="text-xs text-[#7D939E] mt-0.5">{tUi('explore:soundLab.multiActDynamicsSfx')}</div>
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono text-[#8CA0AB]">{tUi('explore:soundLab.quickMoodStarters')}</p>
            <div className="grid grid-cols-2 gap-2">
              {SOUNDTRACK_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setTitle(preset.label);
                    setMood(preset.mood);
                    setPrompt(preset.prompt);
                  }}
                  className="text-left px-3 py-2 bg-[#090F13] hover:bg-[#121D24] border border-[#1E2E37] rounded-md transition-colors cursor-pointer"
                >
                  <div className="text-xs font-medium text-[#E2EBEE]">{preset.label}</div>
                  <div className="text-[11px] text-[#7D939E]">{preset.mood}</div>
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleGenerate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="track-title" className="block text-xs font-mono text-[#8CA0AB] mb-1.5">{tUi('explore:soundLab.cueSheetTitle')}{' '}</label>
                <input
                  id="track-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070B0E] border border-[#24353F] rounded-md text-sm text-[#F1F5F6] focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
              <div>
                <label htmlFor="track-mood" className="block text-xs font-mono text-[#8CA0AB] mb-1.5">{tUi('explore:soundLab.moodVibeTag')}{' '}</label>
                <input
                  id="track-mood"
                  type="text"
                  value={mood}
                  onChange={(e) => setMood(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070B0E] border border-[#24353F] rounded-md text-sm text-[#F1F5F6] focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="track-prompt" className="block text-xs font-mono text-[#8CA0AB] mb-1.5">{tUi('explore:soundLab.soundtrackSfxDirectionPrompt')}{' '}</label>
              <textarea
                id="track-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={tUi('explore:soundLab.describeTempoBpmInstrumentsBeatDrops')}
                className="w-full px-3 py-2.5 bg-[#070B0E] border border-[#24353F] rounded-md text-sm text-[#F1F5F6] placeholder-[#5A707C] focus:outline-none focus:border-[#2BB3C0] resize-none"
              />
            </div>

            {error && (
              <div className="p-3 bg-[#241313] border border-[#6E2C2C] rounded-md text-xs text-[#F7B4B4]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={!prompt.trim() || isGenerating}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#38bdf8] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />{tUi('explore:soundLab.designingSoundtrackSfxBlueprint')}{' '}</>
              ) : (
                <>
                  <Music className="w-4 h-4" />{tUi('explore:soundLab.generate')}{' '}{mode === 'pro' ? tUi('explore:auto.k90sMiniDocCueSheet') : tUi('explore:auto.k35sReelCueSheet')}
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right: Active Cue Sheet Blueprint + Multi-Stem WAV Synth + Saved Library */}
        <section className="lg:col-span-6 space-y-5">
          {/* Interactive Stem Waveform & Beat-Grid Card */}
          {(activeTrack || uploadedBeatGrid) && (
            <div
              data-testid="sound-stem-studio"
              className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Activity className="w-4 h-4 text-[#2BB3C0] shrink-0" />
                  <span className="text-xs font-mono uppercase tracking-wider text-[#F1F5F6] truncate">
                    {uploadedBeatGrid
                      ? tUi('explore:auto.uploadedBeatGrid', { v1: uploadedBeatGrid.fileName })
                      : tUi('explore:auto.multiStemSynthEngine', { v1: activeTrack?.title ?? '' })}
                  </span>
                </div>
                {uploadedBeatGrid && (
                  <button
                    type="button"
                    onClick={() => setUploadedBeatGrid(null)}
                    className="text-[11px] font-mono text-[#7D939E] hover:text-white cursor-pointer"
                  >{tUi('explore:soundLab.backToSynth')}{' '}</button>
                )}
              </div>

              {/* 40-Bar Waveform + Beat Drop Marker */}
              <div className="p-3 bg-[#090F13] border border-[#1E2E37] rounded-md space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <span className="text-[#2BB3C0] tabular-nums">{displayBpm}{' '}{tUi('explore:soundLab.bpm')}</span>
                  <span className="text-[#38bdf8] tabular-nums">{tUi('explore:soundLab.drop')}{' '}{displayDropSec}s</span>
                  <span className="text-[#7D939E] tabular-nums">{displayDurationSec}{tUi('explore:soundLab.sWindow')}</span>
                </div>
                <div className="relative h-16 flex items-end gap-[2px] pt-1">
                  {displayBars.map((barVal, idx) => {
                    const barPct = ((idx + 0.5) / Math.max(1, displayBars.length)) * 100;
                    const barSec = (idx / Math.max(1, displayBars.length)) * displayDurationSec;
                    const isNearDrop = Math.abs(barSec - displayDropSec) <= displayDurationSec / 28;
                    const isPlayed = isAuditioning && barPct <= playProgressPct;
                    return (
                      <div
                        key={idx}
                        title={tUi('explore:auto.sEnergy', { v1: barSec.toFixed(1), v2: barVal })}
                        style={{ height: `${Math.max(10, barVal)}%` }}
                        className={`flex-1 rounded-t-xs transition-colors ${
                          isPlayed
                            ? 'bg-[#2BB3C0]'
                            : isNearDrop
                              ? 'bg-[#38bdf8]'
                              : 'bg-[#28404C] hover:bg-[#3A5B6B]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Stem Selector & Download WAV Controls */}
              {activeTrack && !uploadedBeatGrid && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STEM_MODES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setActiveStem(st.id);
                          if (isAuditioning) {
                            handleAuditionSynthMix(activeTrack, st.id);
                          }
                        }}
                        className={`min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1 text-xs md:text-[11px] font-mono rounded border cursor-pointer transition-colors ${
                          activeStem === st.id
                            ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0] font-semibold'
                            : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:text-[#F1F5F6]'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="sound-audition-btn"
                      onClick={() => handleAuditionSynthMix(activeTrack)}
                      className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-2 md:py-1.5 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                        isAuditioning
                          ? 'bg-[#2B1712] border-[#38bdf8] text-[#38bdf8]'
                          : 'bg-[#0C1D22] border-[#2BB3C0]/60 text-[#2BB3C0] hover:border-[#2BB3C0]'
                      }`}
                    >
                      {isAuditioning ? (
                        <>
                          <Square className="w-3 h-3" />{tUi('explore:soundLab.stopStereoPreview')}{' '}</>
                      ) : (
                        <>
                          <Play className="w-3 h-3" />{tUi('explore:soundLab.playSynthStem')}{' '}</>
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="sound-download-wav-btn"
                      onClick={() => handleDownloadWavStem(activeStem)}
                      className={`inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-2 md:py-1.5 text-xs font-semibold text-[#08090a] bg-[#ffffff] hover:bg-[#e5e7eb] rounded-lg cursor-pointer ${
                        preferredAudioFormat === 'wav'
                          ? 'ring-2 ring-[#7c3aed]/60'
                          : ''
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />{tUi('explore:soundLab.download')}{' '}{STEM_MODES.find((s) => s.id === activeStem)?.label.split(' ')[0]}{' '}{tUi('explore:soundLab.wav')}{' '}{preferredAudioFormat === 'wav' && (
                        <span className="inline text-[9px] font-mono uppercase tracking-wider px-1 py-0.5 rounded bg-black/20 text-[#070B0E]">{tUi('explore:soundLab.pref')}{' '}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadWavStem('riser')}
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 text-xs md:text-[11px] font-mono text-[#D8E3E8] bg-[#090F13] hover:bg-[#14232C] border border-[#24353F] rounded-md cursor-pointer"
                    >
                      <FileAudio className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#2BB3C0]" />{tUi('explore:soundLab.riserWav')}{' '}</button>

                    <button
                      type="button"
                      onClick={() => handleDownloadWavStem('subdrop')}
                      className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 text-xs md:text-[11px] font-mono text-[#D8E3E8] bg-[#090F13] hover:bg-[#14232C] border border-[#24353F] rounded-md cursor-pointer"
                    >
                      <FileAudio className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#38bdf8]" />{tUi('explore:soundLab.subDropWav')}{' '}</button>
                  </div>
                </div>
              )}

              {/* Export Cut Markers to DaVinci Resolve / Premiere */}
              <div className="pt-2 border-t border-[#18252D] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-[#7D939E]">{tUi('explore:soundLab.nleBeatMarkers')}{uploadedBeatGrid?.analysis.beatTimesSec.length || synthPreview?.beatGrid.beatTimesSec.length || 0}{' '}{tUi('explore:soundLab.beats')}{' '}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="sound-export-fcpxml-btn"
                    onClick={() => handleExportSoundMarkers('fcpxml')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1 text-xs md:text-[11px] font-mono font-semibold text-[#7DE3ED] bg-[#0F242D] hover:bg-[#163440] border border-[#2BB3C0]/45 rounded cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5 md:w-3 md:h-3" />{tUi('explore:soundLab.resolveFcpxml')}{' '}</button>
                  <button
                    type="button"
                    onClick={() => handleExportSoundMarkers('edl')}
                    className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1 text-xs md:text-[11px] font-mono text-[#D8E3E8] bg-[#090F13] hover:bg-[#14232C] border border-[#24353F] rounded cursor-pointer"
                  >{tUi('explore:soundLab.markerEdl')}{' '}</button>
                </div>
              </div>
            </div>
          )}

          <div className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Disc3
                  className={`w-4 h-4 text-[#2BB3C0] ${isGenerating || isAuditioning ? 'animate-spin' : ''}`}
                />
                <h2 className="text-sm font-semibold text-[#F1F5F6]">
                  {activeTrack ? activeTrack.title : tUi('explore:auto.activeSoundtrackBlueprint')}
                </h2>
              </div>
            </div>

            {activeTrack ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="px-2 py-0.5 bg-[#090F13] border border-[#24353F] rounded text-[#2BB3C0]">
                    {activeTrack.blueprint?.bpm || 105}{' '}{tUi('explore:soundLab.bpm')}{' '}</span>
                  <span className="px-2 py-0.5 bg-[#090F13] border border-[#24353F] rounded text-[#38bdf8]">
                    {activeTrack.blueprint?.musicalKey || 'D minor'}
                  </span>
                  <span className="px-2 py-0.5 bg-[#090F13] border border-[#24353F] rounded text-[#A2B3BC]">
                    {activeTrack.blueprint?.genreStyle || activeTrack.mood}
                  </span>
                </div>

                {activeTrack.blueprint?.mixGuide && (
                  <div className="p-3 bg-[#090F13] border border-[#1E2E37] rounded-md space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#2BB3C0]">
                      <Sliders className="w-3.5 h-3.5" />{tUi('explore:soundLab.proAudioMixGuide')}{' '}</div>
                    <p className="text-xs text-[#D8E3E8] leading-relaxed">
                      {activeTrack.blueprint.mixGuide}
                    </p>
                  </div>
                )}

                {activeTrack.blueprint?.beatCues && activeTrack.blueprint.beatCues.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-mono text-[#8CA0AB]">{tUi('explore:soundLab.timecodedSfxBeatDrops')}</p>
                    <div className="space-y-2">
                      {activeTrack.blueprint.beatCues.map((cue, idx) => (
                        <div
                          key={`${cue.timestamp}-${idx}`}
                          className="p-2.5 bg-[#090F13] border border-[#1E2E37] rounded-md grid grid-cols-12 gap-2 items-start"
                        >
                          <div className="col-span-3 font-mono text-[11px] text-[#38bdf8] tabular-nums">
                            {cue.timestamp}
                            <div className="text-[#7D939E] font-sans mt-0.5">{cue.section}</div>
                          </div>
                          <div className="col-span-9 space-y-1 text-xs">
                            <div className="text-[#F1F5F6] font-medium">{tUi('explore:soundLab.sfx')}{' '}<span className="text-[#2BB3C0]">{cue.sfxLayer}</span>
                            </div>
                            <div className="text-[#A2B3BC]">{cue.editCue}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTrack.blueprint?.royaltyFreeSearchTerms &&
                  activeTrack.blueprint.royaltyFreeSearchTerms.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-mono text-[#8CA0AB]">{tUi('explore:soundLab.royaltyFreeStemSearchQueriesClick')}{' '}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeTrack.blueprint.royaltyFreeSearchTerms.map((term, idx) => {
                          const key = `term-${idx}`;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => handleCopyText(key, term)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-[#090F13] hover:bg-[#132028] border border-[#24353F] rounded text-[#D8E3E8] cursor-pointer"
                            >
                              {copiedId === key ? (
                                <Check className="w-3 h-3 text-[#2BB3C0]" />
                              ) : (
                                <Copy className="w-3 h-3 text-[#7D939E]" />
                              )}
                              <span>{term}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {activeTrack.lyrics && (
                  <div className="p-3 bg-[#090F13] border border-[#1E2E37] rounded-md text-xs text-[#C7D4DB] leading-relaxed">
                    <p className="font-mono text-[#2BB3C0] mb-1">{tUi('explore:soundLab.productionNotes')}</p>
                    {activeTrack.lyrics}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-10 text-center space-y-2">
                <Volume2 className="w-8 h-8 text-[#2BB3C0] mx-auto opacity-80" />
                <p className="text-sm text-[#D7E2E7]">{tUi('explore:soundLab.noSoundtrackBlueprintGeneratedYet')}</p>
                <p className="text-xs text-[#7D939E] max-w-sm mx-auto">{tUi('explore:soundLab.generateASoundtrackBlueprintToUnlock')}{' '}</p>
              </div>
            )}
          </div>

          <div className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F1F5F6]">{tUi('explore:soundLab.savedSoundBlueprints')}{tracks.length})
            </h2>
            {tracks.length === 0 ? (
              <p className="text-xs text-[#7D939E]">{tUi('explore:soundLab.generatedCueSheetsAreSavedHere')}{' '}</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {tracks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      stopAudition();
                      setUploadedBeatGrid(null);
                      setActiveTrack(t);
                      setTitle(t.title);
                      setPrompt(t.prompt);
                      setMood(t.mood);
                    }}
                    className={`w-full text-left p-3 rounded-md border transition-colors cursor-pointer ${
                      activeTrack?.id === t.id
                        ? 'bg-[#122028] border-[#2BB3C0]/60'
                        : 'bg-[#090F13] border-[#1E2E37] hover:border-[#2C404C]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F1F5F6] truncate">{t.title}</span>
                      <span className="text-[11px] font-mono text-[#2BB3C0] shrink-0">
                        {t.blueprint?.bpm ? `${t.blueprint.bpm} BPM` : t.mood || tUi('explore:auto.cue')}
                      </span>
                    </div>
                    <p className="text-xs text-[#7D939E] line-clamp-1 mt-1">{t.prompt}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
