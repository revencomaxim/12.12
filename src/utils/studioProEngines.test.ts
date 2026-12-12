import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNleProjectFromScript,
  buildNleProjectFromStoryboard,
  buildNleProjectFromVideoAnalysis,
  generateEdl,
  generateFcpxml,
  generateSrt,
} from './nleExportUtils';
import {
  FILM_EMULATION_PRESETS,
  colorDnaToCarouselAdjustments,
  extractColorDnaFromPixels,
  generateCube3DLut,
  transformRgbWithColorDna,
} from './colorLutUtils';
import {
  clonePacingToScriptBlueprint,
  clonePacingToStoryboardBoard,
  computeVideoPacingProfile,
} from './videoPacingUtils';
import {
  analyzeUploadedAudioBeats,
  encodeWavFromPcm,
  synthesizeCinematicTrackPcm,
} from './soundEngineUtils';
import {
  detectFilmingVoiceCommand,
  matchSpokenTeleprompterProgress,
} from './teleprompterSyncUtils';
import { computePersonalViralFormula } from './viralFormulaUtils';
import type {
  ScriptBlueprint,
  ScriptLearningInsight,
  VideoAnalysisResult,
} from '../types/script';

const SAMPLE_SCRIPT: ScriptBlueprint = {
  id: 's1',
  dayNumber: 1,
  seriesTotal: 30,
  title: 'Why 60fps Ruins Cinema',
  subtitle: '24fps motion blur secret',
  category: 'Filmmaking Myth',
  targetLength: '35s',
  goal: 'Educate solo creators on 24fps motion blur',
  studioSetup: {
    framingAndLighting: 'Darkroom single window key',
    bRollNeeded: 'Shutter dial macro',
  },
  productionStage: 'posted',
  timeline: [
    {
      id: 'b1',
      timeSegment: '0:00 – 0:04',
      section: 'Hook',
      visualCue: 'Whip pan to camera shutter dial',
      onScreenText: 'STOP SHOOTING 60FPS',
      spokenScript: 'Stop filming your cinematic reels in sixty frames per second.',
    },
    {
      id: 'b2',
      timeSegment: '0:04 – 0:14',
      section: 'Secret Sauce',
      visualCue: 'Side-by-side 24fps vs 60fps motion blur',
      onScreenText: '180° SHUTTER',
      spokenScript: 'Movies feel expensive because of natural 180 degree motion blur.',
    },
  ],
  caption: 'Shoot 24fps.',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-02T00:00:00.000Z',
  performanceLog: {
    views: 84000,
    saves: 4200,
    followersGained: 620,
    outcome: 'banger',
    lesson: 'Contrarian 60fps myth opener',
    loggedAt: '2026-12-02T00:00:00.000Z',
  },
};

test('NLE Exporter generates valid FCPXML 1.10, CMX 3600 EDL, and SRT with markers', () => {
  const project = buildNleProjectFromScript(SAMPLE_SCRIPT, 24);
  assert.equal(project.markers.length, 2);

  const fcpxml = generateFcpxml(project);
  assert.ok(fcpxml.includes('<fcpxml version="1.10">'));
  assert.ok(fcpxml.includes('<marker start="0/24s"'));
  assert.ok(fcpxml.includes('Why 60fps Ruins Cinema'));

  const edl = generateEdl(project);
  assert.ok(edl.includes('FCM: NON-DROP FRAME'));
  assert.ok(edl.includes('ResolveColorYellow'));

  const srt = generateSrt(project);
  assert.ok(srt.includes('00:00:00,000 --> 00:00:04,000'));
  assert.ok(srt.includes('Stop filming your cinematic reels'));
});

test('Color DNA & 3D .cube LUT extractor produces exact 17x17x17 LUT triplets', () => {
  const rgba = new Uint8ClampedArray([
    16, 40, 52, 255,
    120, 122, 124, 255,
    248, 212, 174, 255,
    20, 44, 56, 255,
  ]);
  const dna = extractColorDnaFromPixels(rgba, 'Test Film Look');
  assert.equal(dna.histogram.length, 16);
  assert.ok(dna.shadowsHex.startsWith('#'));
  assert.ok(dna.highlightsHex.startsWith('#'));

  const [r, g, b] = transformRgbWithColorDna(0.5, 0.5, 0.5, dna);
  assert.ok(r >= 0 && r <= 1 && g >= 0 && g <= 1 && b >= 0 && b <= 1);

  const cubeText = generateCube3DLut(dna, 17);
  assert.ok(cubeText.includes('TITLE "Test Film Look"'));
  assert.ok(cubeText.includes('LUT_3D_SIZE 17'));
  const dataLines = cubeText
    .split('\n')
    .filter((line) => /^\d+\.\d{6} \d+\.\d{6} \d+\.\d{6}$/.test(line));
  assert.equal(dataLines.length, 17 * 17 * 17);

  const adj = colorDnaToCarouselAdjustments(dna);
  assert.ok(adj.contrast >= 70 && adj.contrast <= 160);
  assert.ok(FILM_EMULATION_PRESETS.length >= 5);
});

test('Video Pacing ECG computes cut density and clones pacing into Storyboard and Script', () => {
  const analysis: VideoAnalysisResult = {
    id: 'vid-1',
    fileName: 'viral-edit.mp4',
    analyzedAt: '2026-12-02T00:00:00.000Z',
    summary: 'Fast opener',
    estimatedDuration: '6s',
    overallScoreWhyItWorked: 'Strong 1.5s hook',
    hookDeconstruction: {
      visualHook: 'Macro lens click',
      spokenHook: 'Stop shooting flat',
      onScreenTextStyle: 'Bold uppercase centered',
      audioAndSfxHook: 'Sub drop at 1.5s',
    },
    pacingAndEditing: {
      averageCutCadence: '1.8s average cut',
      bRollRatio: '65% B-roll',
      cameraAndLighting: 'Moody cyan shadows',
      soundDesignAndMusic: 'Sub-drop at 0:02',
      retentionTriggers: ['Immediate movement'],
    },
    shotByShot: [
      {
        timestamp: '0:00-0:01.5',
        shotType: 'Close-Up',
        visualDetail: 'Lens click',
        audioAndText: 'Click SFX',
        retentionPurpose: 'Visual interrupt',
      },
      {
        timestamp: '0:01.5-0:03',
        shotType: 'Wide',
        visualDetail: 'Walking into darkroom',
        audioAndText: 'Sub drop',
        retentionPurpose: 'Environment reveal',
      },
      {
        timestamp: '0:03-0:06',
        shotType: 'Medium',
        visualDetail: 'Talking to camera',
        audioAndText: 'Voiceover',
        retentionPurpose: 'Core insight',
      },
    ],
    brandAdaptationChecklist: [],
    adaptedIdeas: [],
  };

  const profile = computeVideoPacingProfile(analysis);
  assert.equal(profile.totalCuts, 3);
  assert.equal(profile.hookCutsFirst3Sec, 2);
  assert.equal(profile.points.length, 48);

  const nleProj = buildNleProjectFromVideoAnalysis(analysis, 30);
  assert.equal(nleProj.markers.length, 3);

  const board = clonePacingToStoryboardBoard(analysis, 'My 35mm Lens Test');
  assert.equal(board.canvasItems.length, 3);
  assert.equal(board.timelineCues.length, 3);
  assert.equal(buildNleProjectFromStoryboard(board, 24).markers.length, 3);

  const script = clonePacingToScriptBlueprint(analysis, 'My 35mm Lens Test', 9);
  assert.equal(script.timeline.length, 3);
  assert.equal(script.dayNumber, 9);
});

test('Sound Engine synthesizes multi-stem stereo WAV with valid RIFF header and detects beats', () => {
  const { left, right, beatGrid } = synthesizeCinematicTrackPcm(
    {
      mood: 'Darkroom Pulse',
      blueprint: {
        bpm: 120,
        musicalKey: 'D minor',
        genreStyle: 'Dark electronic',
        durationSeconds: 8,
        instrumentLayers: ['Sub bass', 'Pad'],
        mixGuide: 'Clean VO pocket',
        royaltyFreeSearchTerms: ['dark synth'],
        beatCues: [],
        synthChordMidi: [
          [50, 57, 62],
          [48, 55, 60],
        ],
      },
    },
    'full',
    16000
  );

  assert.equal(left.length, 8 * 16000);
  assert.equal(beatGrid.bpm, 120);
  assert.ok(beatGrid.beatTimesSec.length >= 10);
  assert.equal(beatGrid.energyBars.length, 40);

  const wav = encodeWavFromPcm([left, right], 16000);
  const header = new TextDecoder().decode(new Uint8Array(wav, 0, 4));
  assert.equal(header, 'RIFF');
  assert.equal(wav.byteLength, 44 + left.length * 4);

  const detected = analyzeUploadedAudioBeats(left, 16000);
  assert.ok(detected.bpm >= 70 && detected.bpm <= 165);
  assert.equal(detected.energyBars.length, 40);
});

test('Voice-Tracked Teleprompter advances cursor, rewinds on line restart, and catches commands', () => {
  const beat = 'Stop filming your cinematic reels in sixty frames per second right now';
  const step1 = matchSpokenTeleprompterProgress(beat, 'stop filming your cinematic reels', 0);
  assert.equal(step1.matchedWordCount, 5);
  assert.equal(step1.shouldAdvanceBeat, false);

  const rewind = matchSpokenTeleprompterProgress(beat, 'actually stop filming', 7);
  assert.equal(rewind.didRewind, true);
  assert.equal(rewind.matchedWordCount, 2);

  const finish = matchSpokenTeleprompterProgress(
    beat,
    'in sixty frames per second right now',
    5
  );
  assert.equal(finish.shouldAdvanceBeat, true);

  assert.equal(detectFilmingVoiceCommand('hey director check my frame please'), 'check_frame');
  assert.equal(detectFilmingVoiceCommand('take two'), 'restart_beat');
});

test('Personal Viral Formula calculates lift multipliers and AI prompt bias from logged scripts', () => {
  const weakerScript: ScriptBlueprint = {
    ...SAMPLE_SCRIPT,
    id: 's2',
    category: 'Gear Review',
    targetLength: '65s',
    performanceLog: {
      views: 12000,
      saves: 150,
      followersGained: 30,
      outcome: 'flop',
      lesson: 'Too slow opening',
      loggedAt: '2026-12-01T00:00:00.000Z',
    },
  };

  const learning: ScriptLearningInsight = {
    id: 'l1',
    sourceScriptId: 's1',
    title: SAMPLE_SCRIPT.title,
    outcome: 'banger',
    views: 84000,
    retentionRatePercent: 74,
    verdictSummary: 'Hook crushed',
    whatWorked: ['Contrarian opener'],
    whatDidNotWork: [],
    hookFormulaLearned: 'Challenge 60fps orthodoxy in 8 words',
    pacingPatternLearned: 'Fast 2s visual cut',
    ctaAndSaveTrigger: 'Save checklist',
    reusableRulesForAI: ['Keep first spoken line under 11 words'],
    activeForAI: true,
    analyzedAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };

  const formula = computePersonalViralFormula([SAMPLE_SCRIPT, weakerScript], [learning]);
  assert.equal(formula.analyzedPostsCount, 2);
  assert.equal(formula.winningCategory?.label, 'Filmmaking Myth');
  assert.ok((formula.winningCategory?.liftMultiplier || 0) > 1.2);
  assert.ok(formula.promptBiasText.includes('Filmmaking Myth'));
});
