import test from 'node:test';
import assert from 'node:assert/strict';
import { Type } from '@google/genai';
import {
  buildNleProjectFromVideoAnalysis,
  generateEdl,
  generateResolveCsvMarkers,
} from './nleExportUtils.ts';
import { normalizeFilmingChecklistMap } from './workflowUtils.ts';
import {
  TTS_API_MODEL,
  buildSanitizedModelConfig,
  executeTtsCall,
  safeStructuredCall,
} from '../services/aiRouter.ts';
import { mergeCreatorMemory } from '../services/creatorMemoryService.ts';
import { resolveFilmingModeSource } from '../services/copilotCrossAppAgent.ts';
import type { VideoAnalysisResult } from '../types/script.ts';

test('P1-1: buildNleProjectFromVideoAnalysis prefers report.scenes and exports valid Resolve CSV + EDL', () => {
  const report = {
    id: 'va-1',
    fileName: 'Night Gym Reel.mp4',
    createdAt: '2026-01-01T00:00:00Z',
    summary: 'Fast opening hook.',
    overallScoreWhyItWorked: 'Strong 1.5s visual pattern interrupt.',
    hookBreakdown: 'Opens on motion.',
    pacingAndEdits: '1.8s ASL.',
    soundAndAudioDesign: 'Bass drop on cut 2.',
    shotByShot: [
      {
        timestamp: '0:00 - 0:05',
        shotType: 'Legacy Shot',
        visualDetail: 'Should be skipped when scenes exist',
        audioAndText: 'Legacy text',
        retentionPurpose: 'Legacy',
      },
    ],
    scenes: [
      {
        sceneNumber: 1,
        startSec: 0,
        endSec: 1.8,
        durationSec: 1.8,
        setupGroup: 'A-Roll',
        shotSize: 'Close-Up',
        cameraAngle: 'Eye-Level',
        cameraMovement: 'Whip Pan',
        lensAndDepth: '35mm f/1.8',
        lightingAndFraming: 'Rim light',
        actionAndSubject: 'Creator taps lens, "stop scrolling"',
        onScreenText: 'STOP DOING THIS',
        cutAndAudioTrigger: 'Cut on riser impact',
        soloCreatorTip: 'Use tripod mark',
      },
      {
        sceneNumber: 2,
        startSec: 1.8,
        endSec: 4.3,
        durationSec: 2.5,
        setupGroup: 'B-Roll Detail',
        shotSize: 'Macro',
        cameraAngle: 'Low Angle',
        cameraMovement: 'Slow Push-In',
        lensAndDepth: '50mm f/1.4',
        lightingAndFraming: 'Side key',
        actionAndSubject: 'Tight detail of camera rig',
        onScreenText: 'None',
        cutAndAudioTrigger: 'Beat drop',
        soloCreatorTip: '2-second hold',
      },
    ],
    remixedVoiceover: [
      { sceneNumber: 1, spokenLine: 'Stop filming wide shots first.' },
      { sceneNumber: 2, spokenLine: 'Lock your key light at 45 degrees.' },
    ],
  } as unknown as VideoAnalysisResult;

  const proj = buildNleProjectFromVideoAnalysis(report, 30);
  assert.equal(proj.markers.length, 2);
  assert.equal(proj.markers[0].id, 'scene-1');
  assert.equal(proj.markers[0].startSec, 0);
  assert.equal(proj.markers[0].durationSec, 1.8);
  assert.match(proj.markers[0].name, /S01 · A-Roll · Close-Up/);
  assert.equal(proj.markers[0].spokenText, 'Stop filming wide shots first.');
  assert.equal(proj.markers[1].startSec, 1.8);
  assert.equal(proj.markers[1].durationSec, 2.5);

  const edl = generateEdl(proj);
  assert.match(edl, /S01 · A-Roll · Close-Up/);
  assert.match(edl, /01:00:00:00/);

  const csv = generateResolveCsvMarkers(proj);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 3); // header + 2 rows
  assert.match(lines[0], /^#,Record In,Record Out,Duration \(s\),Color,Name,Notes,Spoken \/ Caption$/);
  // RFC-4180 escaping for comma + quotes inside actionAndSubject
  assert.match(lines[1], /""stop scrolling""/);
  assert.match(lines[1], /Stop filming wide shots first\./);
});

test('P1-2: buildSanitizedModelConfig never duplicates already-present Creator Profile / Voice DNA blocks', () => {
  const creatorBlock = 'CREATOR PROFILE (ACTIVE WORKSPACE):\n- Niche: Filmmaking & Storytelling';
  const voiceBlock = 'VOICE DNA PROFILE (MANDATORY STYLE):\n- Direct, zero filler, short hooks';
  const memoryBlock = 'CREATOR BRAIN MEMORY:\n- Proven: Always open on motion';

  const alreadyComposedSystem = `${creatorBlock}\n\n${voiceBlock}\n\nYou are YouTuMax Copilot.`;

  const sanitized = buildSanitizedModelConfig({
    model: 'gemini-3.8-flash',
    thinkingLevel: 'low',
    task: 'copilot-chat',
    routingProfile: 'lean',
    rawConfig: {
      systemInstruction: alreadyComposedSystem,
    },
    prefixBlocks: {
      creatorProfilePrefix: creatorBlock,
      voiceDnaPrefix: voiceBlock,
      creatorMemoryPrefix: memoryBlock,
    },
  });

  const sys = String(sanitized.systemInstruction || '');
  assert.equal(sys.split(creatorBlock).length - 1, 1, 'Creator Profile must appear only once');
  assert.equal(sys.split(voiceBlock).length - 1, 1, 'Voice DNA must appear only once');
  assert.equal(sys.split(memoryBlock).length - 1, 1, 'Missing Creator Memory block should be injected once');

  // Verify __skipCreatorContext skips all prefix injections and removes the internal flag
  const skipped = buildSanitizedModelConfig({
    model: 'gemini-3.8-flash',
    thinkingLevel: 'low',
    task: 'copilot-chat',
    routingProfile: 'lean',
    rawConfig: {
      __skipCreatorContext: true,
      systemInstruction: 'Static system only.',
    },
    prefixBlocks: {
      creatorProfilePrefix: creatorBlock,
      voiceDnaPrefix: voiceBlock,
      creatorMemoryPrefix: memoryBlock,
    },
  });
  assert.equal(skipped.systemInstruction, 'Static system only.');
  assert.equal('__skipCreatorContext' in skipped, false);
});

test('P1-4: safeStructuredCall repair pass preserves high maxOutputTokens without clamping to 2048/2560', async () => {
  const observedMaxTokens: number[] = [];

  const result = await safeStructuredCall<{ title: string; scenes: string[] }>({
    task: 'video-analyze',
    routingProfile: 'vertex_power',
    contents: 'Analyze this reel',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        scenes: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['title', 'scenes'],
    },
    backoffDelayMs: 0,
    buildFallback: () => ({ title: 'Fallback', scenes: [] }),
    invokeModelFn: async ({ requestParams }) => {
      const cfg = (requestParams.config || {}) as Record<string, unknown>;
      observedMaxTokens.push(Number(cfg.maxOutputTokens || 0));
      if (observedMaxTokens.length === 1) {
        // Simulate truncated JSON from primary call
        return {
          text: '{"title": "Broken',
          candidates: [{ finishReason: 'MAX_TOKENS' }],
        };
      }
      return {
        text: JSON.stringify({ title: 'Repaired Blueprint', scenes: ['Scene 1', 'Scene 2'] }),
        candidates: [{ finishReason: 'STOP' }],
      };
    },
  });

  assert.equal(result.ok, true);
  assert.equal(result.repaired, true);
  assert.equal(result.data.title, 'Repaired Blueprint');
  assert.equal(observedMaxTokens.length, 2);
  // Primary video-analyze on vertex_power is 12288; repair pass must NOT clamp to 2048/3072
  assert.ok(observedMaxTokens[0] >= 12288, `Expected primary maxOutputTokens >= 12288, got ${observedMaxTokens[0]}`);
  assert.ok(observedMaxTokens[1] >= 12288, `Expected repair maxOutputTokens >= 12288, got ${observedMaxTokens[1]}`);
});

test('P1-5: executeTtsCall routes via aiRouter, falls back to AI Studio key when Vertex AI is active, and signals browser speech when no key exists', async () => {
  // Case 1: Vertex AI active + BYOK AI Studio key present -> calls v1beta AI Studio TTS
  let capturedArgs: { model: string; provider: string; apiVersion: string; apiKey: string } | null = null;
  const okResult = await executeTtsCall({
    text: 'Roll camera on Scene 1.',
    voiceName: 'Fenrir',
    provider: 'vertex_ai',
    byokApiKey: 'AIzaTestByokKey123456',
    invokeTtsFn: async (args) => {
      capturedArgs = {
        model: args.model,
        provider: args.provider,
        apiVersion: args.apiVersion,
        apiKey: args.apiKey,
      };
      return {
        candidates: [
          {
            content: {
              parts: [{ inlineData: { data: 'UklGRgAAAABXQVZF' } }],
            },
          },
        ],
      };
    },
  });

  assert.equal(okResult.ok, true);
  assert.equal(okResult.fallbackToBrowserSpeech, false);
  assert.equal(okResult.modelUsed, TTS_API_MODEL);
  assert.equal(okResult.providerUsed, 'ai_studio');
  assert.equal(okResult.audioBase64, 'UklGRgAAAABXQVZF');
  assert.deepEqual(capturedArgs, {
    model: TTS_API_MODEL,
    provider: 'ai_studio',
    apiVersion: 'v1beta',
    apiKey: 'AIzaTestByokKey123456',
  });

  // Case 2: No AI Studio key configured at all -> clean browser Web Speech fallback signal
  const prevKey = process.env.GEMINI_API_KEY;
  const prevKeys = process.env.GEMINI_API_KEYS;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEYS;
  try {
    const fallbackRes = await executeTtsCall({
      text: 'Roll camera on Scene 2.',
      provider: 'vertex_ai',
      byokApiKey: null,
    });
    assert.equal(fallbackRes.ok, false);
    assert.equal(fallbackRes.fallbackToBrowserSpeech, true);
    assert.equal(fallbackRes.providerUsed, 'browser_speech');
    assert.ok((fallbackRes.reason || '').length > 0);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    if (prevKeys !== undefined) process.env.GEMINI_API_KEYS = prevKeys;
  }
});

test('P1-6: mergeCreatorMemory reports replacedConflicts and resolveFilmingModeSource honors explicit script source', async () => {
  const merged = await mergeCreatorMemory({
    currentMemory: {
      provenPatterns: [],
      avoidList: [],
      activeContext: [
        {
          id: 'ctx-cam',
          category: 'activeContext',
          text: 'Camera Gear: iPhone 15 Pro',
          source: 'settings',
          pinned: false,
          priority: 60,
        },
      ],
      version: 1,
      updatedAtIso: '2026-01-01T00:00:00Z',
    },
    newSignals: [
      {
        category: 'activeContext',
        text: 'Camera Gear: Sony FX3 + 24mm f/1.4',
        source: 'user',
        pinned: true,
      },
    ],
    skipAiMerge: true,
  });

  assert.ok(
    merged.replacedConflicts.includes('Camera Gear: iPhone 15 Pro'),
    `Expected replacedConflicts to include old camera gear, got ${JSON.stringify(merged.replacedConflicts)}`
  );
  assert.equal(merged.memory.activeContext.length, 1);
  assert.match(merged.memory.activeContext[0].text, /Sony FX3/);

  // Explicit source="script" must stay "script" even when a Visual Blueprint is open!
  assert.equal(
    resolveFilmingModeSource({
      requestedSource: 'script',
      hasBlueprint: true,
      hasScript: true,
    }),
    'script'
  );
  // Explicit source="script" falls back to blueprint only when no script exists
  assert.equal(
    resolveFilmingModeSource({
      requestedSource: 'script',
      hasBlueprint: true,
      hasScript: false,
    }),
    'blueprint'
  );
  // Explicit source="blueprint" stays blueprint when blueprint exists
  assert.equal(
    resolveFilmingModeSource({
      requestedSource: 'blueprint',
      hasBlueprint: true,
      hasScript: true,
    }),
    'blueprint'
  );
});

test('P1-7: normalizeFilmingChecklistMap preserves retake status and upgrades legacy booleans', () => {
  const normalized = normalizeFilmingChecklistMap({
    'shot-1': true,
    'shot-2': false,
    'shot-3': 'done',
    'shot-4': 'retake',
    'shot-5': 'todo',
    'shot-bad': 'unknown-value',
  });

  assert.deepEqual(normalized, {
    'shot-1': 'done',
    'shot-2': 'todo',
    'shot-3': 'done',
    'shot-4': 'retake',
    'shot-5': 'todo',
  });
});
