export type VoicePolishPreset = 'off' | 'clean_voice' | 'broadcast';

export interface VoicePolishPresetConfig {
  id: VoicePolishPreset;
  label: string;
  description: string;
  highPassHz: number;
  lowMidCutDb: number;
  presenceBoostDb: number;
  compressorThresholdDb: number;
  compressorRatio: number;
  makeupGain: number;
}

export const VOICE_POLISH_PRESETS: readonly VoicePolishPresetConfig[] = [
  {
    id: 'off',
    label: 'Raw',
    description: 'True bypass original camera mic',
    highPassHz: 20,
    lowMidCutDb: 0,
    presenceBoostDb: 0,
    compressorThresholdDb: 0,
    compressorRatio: 1,
    makeupGain: 1,
  },
  {
    id: 'clean_voice',
    label: 'Clean Voice',
    description: '80Hz rumble cut, gentle mud trim & level control',
    highPassHz: 80,
    lowMidCutDb: -2.5,
    presenceBoostDb: 2.5,
    compressorThresholdDb: -20,
    compressorRatio: 3.5,
    makeupGain: 1.25,
  },
  {
    id: 'broadcast',
    label: 'Studio Broadcast',
    description: 'Punchy presence + tighter broadcast leveling',
    highPassHz: 95,
    lowMidCutDb: -3.5,
    presenceBoostDb: 4.0,
    compressorThresholdDb: -24,
    compressorRatio: 4.5,
    makeupGain: 1.45,
  },
];

interface ElementAudioGraph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  dryGain: GainNode;
  wetGain: GainNode;
  highPass: BiquadFilterNode;
  lowMidCut: BiquadFilterNode;
  presenceBoost: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  makeupGain: GainNode;
}

/**
 * WeakMap prevents `InvalidStateError: HTMLMediaElement already connected`
 * across React re-renders or StrictMode double-invocations.
 */
const mediaElementGraphMap = new WeakMap<HTMLVideoElement, ElementAudioGraph>();

export interface VoicePolishController {
  setPreset: (preset: VoicePolishPreset) => void;
  getPreset: () => VoicePolishPreset;
  resumeOnPlay: () => Promise<void>;
  destroy: () => void;
}

function getOrCreateAudioGraph(videoEl: HTMLVideoElement): ElementAudioGraph | null {
  const existing = mediaElementGraphMap.get(videoEl);
  if (existing && existing.ctx.state !== 'closed') {
    return existing;
  }

  const AudioCtxCtor =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtxCtor) return null;

  try {
    const ctx = new AudioCtxCtor();
    const source = ctx.createMediaElementSource(videoEl);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0;

    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 80;
    highPass.Q.value = 0.7;

    const lowMidCut = ctx.createBiquadFilter();
    lowMidCut.type = 'peaking';
    lowMidCut.frequency.value = 250;
    lowMidCut.Q.value = 1.1;
    lowMidCut.gain.value = -2.5;

    const presenceBoost = ctx.createBiquadFilter();
    presenceBoost.type = 'peaking';
    presenceBoost.frequency.value = 3500;
    presenceBoost.Q.value = 1.0;
    presenceBoost.gain.value = 2.5;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 12;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;

    const makeupGain = ctx.createGain();
    makeupGain.gain.value = 1.25;

    // Parallel clean bypass path + processed DSP path
    source.connect(dryGain);
    dryGain.connect(ctx.destination);

    source.connect(highPass);
    highPass.connect(lowMidCut);
    lowMidCut.connect(presenceBoost);
    presenceBoost.connect(compressor);
    compressor.connect(makeupGain);
    makeupGain.connect(wetGain);
    wetGain.connect(ctx.destination);

    const graph: ElementAudioGraph = {
      ctx,
      source,
      dryGain,
      wetGain,
      highPass,
      lowMidCut,
      presenceBoost,
      compressor,
      makeupGain,
    };

    mediaElementGraphMap.set(videoEl, graph);
    return graph;
  } catch {
    return null;
  }
}

function applyPresetToGraph(graph: ElementAudioGraph, preset: VoicePolishPreset): void {
  const now = graph.ctx.currentTime;
  const cfg =
    VOICE_POLISH_PRESETS.find((p) => p.id === preset) ?? VOICE_POLISH_PRESETS[0];

  if (preset === 'off') {
    graph.dryGain.gain.setTargetAtTime(1, now, 0.015);
    graph.wetGain.gain.setTargetAtTime(0, now, 0.015);
    return;
  }

  graph.highPass.frequency.setTargetAtTime(cfg.highPassHz, now, 0.02);
  graph.lowMidCut.gain.setTargetAtTime(cfg.lowMidCutDb, now, 0.02);
  graph.presenceBoost.gain.setTargetAtTime(cfg.presenceBoostDb, now, 0.02);
  graph.compressor.threshold.setTargetAtTime(cfg.compressorThresholdDb, now, 0.02);
  graph.compressor.ratio.setTargetAtTime(cfg.compressorRatio, now, 0.02);
  graph.makeupGain.gain.setTargetAtTime(cfg.makeupGain, now, 0.02);

  graph.dryGain.gain.setTargetAtTime(0, now, 0.015);
  graph.wetGain.gain.setTargetAtTime(1, now, 0.015);
}

/**
 * Attaches leak-free real-time WebAudio Studio Voice Polish chain to a preview <video>.
 */
export function attachVoicePolishController(
  videoEl: HTMLVideoElement,
  initialPreset: VoicePolishPreset = 'off'
): VoicePolishController {
  let currentPreset: VoicePolishPreset = initialPreset;
  let graph: ElementAudioGraph | null = null;

  if (initialPreset !== 'off') {
    graph = getOrCreateAudioGraph(videoEl);
    if (graph) applyPresetToGraph(graph, initialPreset);
  }

  const ensureGraph = (): ElementAudioGraph | null => {
    if (!graph) {
      graph = getOrCreateAudioGraph(videoEl);
    }
    return graph;
  };

  return {
    setPreset(preset: VoicePolishPreset) {
      currentPreset = preset;
      const g = preset === 'off' && !graph ? null : ensureGraph();
      if (g) {
        applyPresetToGraph(g, preset);
        if (g.ctx.state === 'suspended') {
          void g.ctx.resume().catch(() => {});
        }
      }
    },
    getPreset() {
      return currentPreset;
    },
    async resumeOnPlay() {
      if (currentPreset === 'off' && !graph) return;
      const g = ensureGraph();
      if (g) {
        applyPresetToGraph(g, currentPreset);
        if (g.ctx.state === 'suspended') {
          try {
            await g.ctx.resume();
          } catch {
            // Browser autoplay policy blocked before user gesture
          }
        }
      }
    },
    destroy() {
      // Keep MediaElementAudioSourceNode alive in WeakMap because WebAudio spec
      // forbids recreating createMediaElementSource on the same HTMLVideoElement,
      // but safely restore true dry bypass when unmounting editor.
      if (graph && graph.ctx.state !== 'closed') {
        applyPresetToGraph(graph, 'off');
      }
    },
  };
}
