import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveViewContext,
  buildBlueprintNextMoveChips,
  buildCleanBlueprintSummary,
  buildCopilotTurnNextMoveChips,
  buildScriptNextMoveChips,
  createToolCallCircuitBreaker,
  detectPulseOutlierInsight,
  executeToolWithSelfCorrection,
  formatActiveViewContextPromptBlock,
  normalizeToolArgsSignature,
  stripBase64FromPayload,
} from './copilotAgentUtils.ts';
import { runCrossAppCopilotAgentTurn } from '../services/aiRouter.ts';
import { executeCrossAppCopilotTurn } from '../services/copilotCrossAppAgent.ts';
import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script.ts';
import type { InstagramDailySnapshot } from './instagramPulseUtils.ts';

const MOCK_BLUEPRINT_WITH_BASE64: VideoAnalysisResult = {
  id: 'bp-test-101',
  fileName: 'cinematic-broll.mp4',
  analyzedAt: '2026-05-10T10:00:00Z',
  summary: 'Fast-cut solo desk setup breakdown',
  estimatedDuration: '25s',
  overallScoreWhyItWorked: 'High 84% 3-second hold with tactile hook',
  hookDeconstruction: {
    visualHook: 'Extreme close-up mechanical switch slam',
    spokenHook: 'Stop editing slow.',
    onScreenTextStyle: 'Bold uppercase centered caption',
    audioAndSfxHook: 'Heavy mechanical thock + bass riser',
  },
  pacingAndEditing: {
    averageCutCadence: '2.5s average cut',
    bRollRatio: '70% B-roll / 30% A-roll',
    cameraAndLighting: 'Moody practical key + warm rim',
    soundDesignAndMusic: 'Crisp foley + lo-fi pulse',
    retentionTriggers: ['Tactile sound cue at 0.4s', 'Direct visual proof at 2.5s'],
  },
  shotByShot: [],
  brandAdaptationChecklist: [],
  adaptedIdeas: [],
  remixedConcept: 'Solo founder desk setup reveal',
  blueprintSummary: {
    totalDurationSec: 25,
    totalCuts: 3,
    averageShotLengthSec: 8.3,
    hookCutsFirst3Sec: 2,
    pacingStyle: 'Fast kinetic cuts every 2.5s',
    colorAndMoodOverview: 'Moody darkroom warm key',
    audioStrategy: 'Tactile foley + clean voiceover',
  },
  scenes: [
    {
      sceneNumber: 1,
      startSec: 0,
      endSec: 2.5,
      durationSec: 2.5,
      keyframeSec: 1.2,
      shotSize: 'Extreme Close-Up',
      cameraAngle: 'Top-Down',
      lensAndDepth: '24mm f/2.0 shallow depth',
      cameraMovement: 'Whip Pan',
      lightingAndFraming: 'Moody Practical Key',
      setupGroup: 'POV / Top-Down',
      actionAndSubject: 'Hand slams mechanical keyboard switch',
      yourRecreation: 'Film your Sony FX30 top-down over your desk',
      onScreenText: 'STOP EDITING SLOW',
      cutAndAudioTrigger: 'Heavy mechanical thock + bass riser',
      soloCreatorTip: 'Tactile pattern interrupt in 0.4s',
      thumbnailDataUrl:
        'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL',
      customImageDataUrl:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    },
    {
      sceneNumber: 2,
      startSec: 2.5,
      endSec: 12,
      durationSec: 9.5,
      keyframeSec: 6.0,
      shotSize: 'Medium',
      cameraAngle: 'Eye-Level',
      lensAndDepth: '35mm f/2.0',
      cameraMovement: 'Push-In',
      lightingAndFraming: '45-degree Softbox Key',
      setupGroup: 'Tripod / Locked',
      actionAndSubject: 'Creator speaks directly to lens while timeline plays',
      yourRecreation: 'Deliver spoken hook at 45-degree desk angle',
      onScreenText: '3 CUTS THAT DOUBLE RETENTION',
      cutAndAudioTrigger: 'Clean vocal + subtle lo-fi pulse',
      soloCreatorTip: 'Direct authority + visual proof',
      thumbnailDataUrl: 'data:image/jpeg;base64,BBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    },
    {
      sceneNumber: 3,
      startSec: 12,
      endSec: 25,
      durationSec: 13,
      keyframeSec: 18.0,
      shotSize: 'Wide',
      cameraAngle: 'Low Angle',
      lensAndDepth: '24mm f/2.8',
      cameraMovement: 'Handheld Orbit',
      lightingAndFraming: 'Warm Rim Light',
      setupGroup: 'Handheld / Gimbal',
      actionAndSubject: 'Final reveal of exported timeline & call to action',
      yourRecreation: 'Show final color-graded frame + point to caption',
      onScreenText: 'COMMENT "CUTS" FOR THE TEMPLATE',
      cutAndAudioTrigger: 'Sub drop + crisp snap',
      soloCreatorTip: 'Clear payoff + low-friction CTA',
    },
  ],
};

test('stripBase64FromPayload and buildActiveViewContext strip all base64 thumbnails', () => {
  const stripped = stripBase64FromPayload({
    title: 'Scene 1',
    thumbnailDataUrl: 'data:image/jpeg;base64,AAAA',
    nested: {
      referencePhotoDataUrl: 'data:image/png;base64,BBBB',
      rawDataUri: 'data:image/webp;base64,CCCC',
      keepMe: 'Clean camera spec',
    },
  });

  assert.equal('thumbnailDataUrl' in stripped, false);
  assert.equal('referencePhotoDataUrl' in stripped.nested, false);
  assert.equal('rawDataUri' in stripped.nested, false);
  assert.equal(stripped.nested.keepMe, 'Clean camera spec');

  const cleanBp = buildCleanBlueprintSummary(MOCK_BLUEPRINT_WITH_BASE64);
  assert.ok(cleanBp);
  assert.equal(cleanBp.sceneCount, 3);
  const serializedBp = JSON.stringify(cleanBp);
  assert.equal(serializedBp.includes('data:image'), false);
  assert.equal(serializedBp.includes('thumbnailDataUrl'), false);

  const viewCtx = buildActiveViewContext({
    activePage: 'analyzer',
    activeViewLabel: 'Video Analyzer · Breakdown',
    activeVisualBlueprint: MOCK_BLUEPRINT_WITH_BASE64,
    activeVisualBlueprintId: 'bp-test-101',
    activeVisualBlueprintTitle: 'cinematic-broll.mp4',
  });

  assert.equal(viewCtx.activeProjectKind, 'visual-blueprint');
  assert.equal(viewCtx.activeVisualBlueprint?.sceneCount, 3);
  const promptBlock = formatActiveViewContextPromptBlock(viewCtx);
  assert.ok(promptBlock.includes('ACTIVE SCREEN CONTEXT'));
  assert.ok(promptBlock.includes('Extreme Close-Up'));
  assert.equal(promptBlock.includes('data:image'), false);
});

test('createToolCallCircuitBreaker blocks duplicate (toolName + normalizedArgs) on second repeat', () => {
  const breaker = createToolCallCircuitBreaker(1);
  const sigA = normalizeToolArgsSignature('get_visual_blueprint_details', { b: 2, a: 'hello' });
  const sigB = normalizeToolArgsSignature('get_visual_blueprint_details', { a: 'hello', b: 2 });
  assert.equal(sigA, sigB);

  const first = breaker.recordAndCheck('get_visual_blueprint_details', { blueprintId: 'bp-1' });
  assert.equal(first.allowed, true);
  assert.equal(first.count, 1);
  assert.equal(breaker.isTripped(), false);

  const second = breaker.recordAndCheck('get_visual_blueprint_details', { blueprintId: 'bp-1' });
  assert.equal(second.allowed, false);
  assert.equal(second.count, 2);
  assert.equal(breaker.isTripped(), true);
});

test('executeToolWithSelfCorrection catches tool errors and returns structured self-correction hints', async () => {
  const failedOutcome = await executeToolWithSelfCorrection({
    toolName: 'create_or_update_script',
    args: { title: 'Test' },
    timeoutMs: 1000,
    handler: async () => {
      throw new Error('Missing required parameter: beats');
    },
  });

  assert.equal(failedOutcome.ok, false);
  if (!failedOutcome.ok) {
    assert.ok(failedOutcome.error.includes('Missing required parameter: beats'));
    assert.ok(failedOutcome.hint.includes('beats'));
  }

  const successOutcome = await executeToolWithSelfCorrection({
    toolName: 'get_creator_metrics_summary',
    args: {},
    timeoutMs: 1000,
    handler: async () => ({ followers: 12500 }),
  });
  assert.equal(successOutcome.ok, true);
  if (successOutcome.ok) {
    assert.equal(successOutcome.followers, 12500);
  }
});

test('Proactive Next-Move Action Chips generate 2-3 specific chips for Blueprints, Scripts, and Pulse outliers', () => {
  const resolveChips = buildBlueprintNextMoveChips(MOCK_BLUEPRINT_WITH_BASE64, 'DaVinci Resolve');
  assert.equal(resolveChips.length, 3);
  assert.equal(resolveChips[0].label, 'Remix to My Concept');
  assert.equal(resolveChips[1].label, 'Write Beat-Timed Script in Voice DNA');
  assert.equal(resolveChips[2].label, 'Export Resolve Markers + Open Filming Mode');

  const capCutChips = buildBlueprintNextMoveChips(MOCK_BLUEPRINT_WITH_BASE64, 'CapCut');
  assert.equal(capCutChips[2].label, 'Open Filming Mode');

  const nowIso = new Date().toISOString();
  const mockScript: ScriptBlueprint = {
    id: 'scr-99',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Why 90% of Hooks Fail in 2 Seconds',
    subtitle: 'Hook pacing breakdown',
    category: 'Hooks',
    targetLength: '30s',
    goal: 'Teach 2-second visual hook discipline',
    studioSetup: {
      framingAndLighting: 'Medium shot 35mm f/2.0',
      bRollNeeded: 'Timeline cuts on monitor',
    },
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0-3s',
        section: 'Hook',
        visualCue: 'Whip pan to desk',
        onScreenText: 'STOP LOSING VIEWERS',
        spokenScript: 'Your first two seconds decide your reach.',
      },
    ],
    textHooks: [],
    caption: 'Save this hook breakdown.',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const scriptChips = buildScriptNextMoveChips(mockScript);
  assert.equal(scriptChips.length, 3);
  assert.equal(scriptChips[0].label, 'Build 7-Slide Carousel');
  assert.equal(scriptChips[1].label, 'Draft 3 Launch Stories');
  assert.equal(scriptChips[2].label, 'Run Director Polish');

  const mockSnapshot: InstagramDailySnapshot = {
    username: 'maximcreator',
    fullName: 'Maxim Creator',
    profileUrl: 'https://www.instagram.com/maximcreator/',
    profilePicUrl: '',
    dateKey: '2026-05-10',
    syncedAt: '2026-05-10T10:00:00Z',
    followersCount: 15000,
    followersDelta: 120,
    postsCount: 40,
    totalViews: 50000,
    totalViewsDelta: 5000,
    totalLikes: 3200,
    totalLikesDelta: 300,
    totalComments: 210,
    avgEngagementRate: 4.5,
    recentPosts: [
      {
        shortcode: 'WIN123',
        url: 'https://www.instagram.com/p/WIN123/',
        title: 'My 3-Light Setup Under $100',
        caption: 'My 3-Light Setup Under $100',
        viewCount: 38000,
        likeCount: 2400,
        commentCount: 140,
        viewDelta: 5000,
        likeDelta: 200,
        commentDelta: 12,
        durationLabel: '0:28',
        isVideo: true,
        takenAt: Date.parse('2026-05-09T12:00:00Z'),
        publishedLabel: '1d ago',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'MED1',
        url: 'https://www.instagram.com/p/MED1/',
        title: 'Camera Bag Tour',
        caption: 'Camera Bag Tour',
        viewCount: 10000,
        likeCount: 500,
        commentCount: 25,
        viewDelta: 200,
        likeDelta: 20,
        commentDelta: 2,
        durationLabel: '0:34',
        isVideo: true,
        takenAt: Date.parse('2026-05-07T12:00:00Z'),
        publishedLabel: '3d ago',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
      {
        shortcode: 'MED2',
        url: 'https://www.instagram.com/p/MED2/',
        title: 'Color Grading Lut Tip',
        caption: 'Color Grading Lut Tip',
        viewCount: 9500,
        likeCount: 480,
        commentCount: 20,
        viewDelta: 150,
        likeDelta: 18,
        commentDelta: 1,
        durationLabel: '0:22',
        isVideo: true,
        takenAt: Date.parse('2026-05-05T12:00:00Z'),
        publishedLabel: '5d ago',
        isPastWeek: true,
        thumbnailUrl: '',
        videoUrl: '',
      },
    ],
  };

  const outlier = detectPulseOutlierInsight(mockSnapshot);
  assert.ok(outlier);
  assert.equal(outlier.kind, 'winner');
  assert.ok(outlier.multiplier >= 1.35);
  assert.equal(outlier.chip.label, 'Dissect Winner into New Script');

  const turnChips = buildCopilotTurnNextMoveChips({
    executedSteps: [
      {
        id: 'step-1',
        stepIndex: 0,
        toolName: 'create_or_update_script',
        label: 'Drafting Voice-DNA Script',
        status: 'completed',
      },
    ],
  });
  assert.ok(turnChips.length >= 2);
});

test('runCrossAppCopilotAgentTurn preserves thoughtSignature, locks model, and trips circuit breaker on duplicate tool call', async () => {
  const seenModels: string[] = [];
  const seenContentsHistory: unknown[] = [];
  let callIndex = 0;

  const result = await runCrossAppCopilotAgentTurn({
    task: 'copilot-chat',
    provider: 'ai_studio',
    systemInstruction: 'Test agent',
    initialContents: [{ role: 'user', parts: [{ text: 'Check blueprint and tighten scene 1' }] }],
    functionDeclarations: [
      {
        name: 'get_visual_blueprint_details',
        description: 'Reads blueprint',
      },
    ],
    invokeModelFn: async ({ model, requestParams }) => {
      seenModels.push(model);
      seenContentsHistory.push(JSON.parse(JSON.stringify(requestParams.contents)));
      callIndex += 1;

      if (callIndex === 1) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    thoughtSignature: 'sig-encrypted-step-0',
                    functionCall: {
                      name: 'get_visual_blueprint_details',
                      args: { blueprintId: 'bp-1' },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [{ name: 'get_visual_blueprint_details', args: { blueprintId: 'bp-1' } }],
        };
      }

      if (callIndex === 2) {
        // Attempt duplicate identical call to verify circuit breaker
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    thoughtSignature: 'sig-encrypted-step-1',
                    functionCall: {
                      name: 'get_visual_blueprint_details',
                      args: { blueprintId: 'bp-1' },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [{ name: 'get_visual_blueprint_details', args: { blueprintId: 'bp-1' } }],
        };
      }

      return {
        text: 'Done tightening scene 1 using the blueprint.',
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Done tightening scene 1 using the blueprint.' }],
            },
          },
        ],
      };
    },
    executeTool: async (toolName, args) => {
      assert.equal(toolName, 'get_visual_blueprint_details');
      assert.equal(args.blueprintId, 'bp-1');
      return { ok: true, sceneCount: 3 };
    },
  });

  assert.equal(result.circuitBreakerTripped, true);
  assert.equal(result.replyText, 'Done tightening scene 1 using the blueprint.');
  assert.equal(seenModels.length, 3);
  assert.equal(seenModels[0], seenModels[1]);
  assert.equal(seenModels[1], seenModels[2]);

  // Verify unmodified thoughtSignature was preserved in contentsHistory sent on Turn 2
  const secondTurnContents = seenContentsHistory[1] as Array<{
    role: string;
    parts: Array<Record<string, unknown>>;
  }>;
  assert.equal(secondTurnContents[1].parts[0].thoughtSignature, 'sig-encrypted-step-0');
});

test('executeCrossAppCopilotTurn queues confirmation card for destructive delete_board_card without executing immediately', async () => {
  let stepCall = 0;
  const output = await executeCrossAppCopilotTurn({
    task: 'copilot-chat',
    provider: 'ai_studio',
    systemInstruction: 'Test destructive safety',
    initialContents: [{ role: 'user', parts: [{ text: 'Delete the Old Draft card from my board' }] }],
    activeViewContext: buildActiveViewContext({
      activePage: 'aiboard',
      activeViewLabel: 'Strategy Boards',
    }),
    invokeModelFn: async () => {
      stepCall += 1;
      if (stepCall === 1) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      name: 'delete_board_card',
                      args: { cardTitle: 'Old Draft', reason: 'User requested cleanup' },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [
            {
              name: 'delete_board_card',
              args: { cardTitle: 'Old Draft', reason: 'User requested cleanup' },
            },
          ],
        };
      }
      return {
        text: 'Please confirm below before I remove "Old Draft" from your board.',
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Please confirm below before I remove "Old Draft" from your board.' }],
            },
          },
        ],
      };
    },
  });

  assert.equal(output.pendingConfirmations.length, 1);
  assert.equal(output.pendingConfirmations[0].toolName, 'delete_board_card');
  assert.equal(output.pendingConfirmations[0].targetTitle, 'Old Draft');
  assert.equal(output.mutations.length, 0);
});

test('executeCrossAppCopilotTurn runs synthesis when post-tool output is empty and never emits ghost fallback or Adapt chips on zero-result Discovery', async () => {
  let stepCall = 0;
  let synthCalled = false;

  const output = await executeCrossAppCopilotTurn({
    task: 'copilot-chat',
    contextMode: 'discovery',
    userPromptText: 'Find 4 playable cinematic gym Reels',
    systemInstruction: 'Discovery mode',
    initialContents: [{ role: 'user', parts: [{ text: 'Find 4 playable cinematic gym Reels' }] }],
    videoSearchOutcome: {
      requested: true,
      matchedCount: 0,
      platformLabel: 'Instagram Reels',
      refinedSearchChips: [
        {
          id: 'retry-1',
          label: 'Search: cinematic gym reels',
          prompt: 'Find live playable Instagram Reels for cinematic gym reels',
        },
      ],
    },
    invokeModelFn: async ({ requestParams }) => {
      const toolsArr = Array.isArray((requestParams as any)?.config?.tools)
        ? (requestParams as any).config.tools
        : [];
      if (toolsArr.some((t: any) => Boolean(t?.googleSearch))) {
        return {
          text: 'Whip-pan tactile gym hooks and bass-drop cuts are trending this week.',
        };
      }
      stepCall += 1;
      // First model call invokes search_live_web_trends; second returns empty text; third (synthesis) returns rich text
      if (stepCall === 1) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    functionCall: {
                      name: 'search_live_web_trends',
                      args: { query: 'cinematic gym reels' },
                    },
                  },
                ],
              },
            },
          ],
          functionCalls: [
            {
              name: 'search_live_web_trends',
              args: { query: 'cinematic gym reels' },
            },
          ],
        };
      }
      if (stepCall === 2) {
        return {
          text: '',
          candidates: [{ content: { role: 'model', parts: [{ text: '' }] } }],
        };
      }
      // Routed synthesis call via synthesizeCopilotFinalReply -> executeRoutedGenerateContent
      synthCalled = true;
      const contentsStr = String(requestParams.contents || '');
      assert.ok(contentsStr.includes('Instagram Reels'));
      return {
        text: 'No verified high-relevance Instagram Reels matched this exact filter right now.\n\n### Format Breakdowns\n* **Whip-Pan Tactile Hook:** Open on a 0.3s chalk grab.\n* **Sound Drop:** Mute room noise before the bass hit.',
      };
    },
  });

  assert.equal(synthCalled, true);
  assert.equal(output.replyText.includes('Ready whenever you want to iterate on this.'), false);
  assert.ok(output.replyText.length >= 60);
  assert.equal(output.videoSearchZeroResults, true);
  assert.equal(output.nextMoveChips.length, 0);
  assert.equal(output.nextMoveChips.some((c) => c.id === 'adapt-to-my-workflow'), false);
  assert.equal(output.retrySearchChips?.length, 1);

  // Even if synthesis throws/fails, ghost boilerplate is NEVER returned and isErrorOrFallback is true
  const offlineOutput = await executeCrossAppCopilotTurn({
    task: 'copilot-chat',
    contextMode: 'discovery',
    userPromptText: 'Find 4 playable cinematic gym Reels',
    systemInstruction: 'Discovery mode',
    initialContents: [{ role: 'user', parts: [{ text: 'Find 4 playable cinematic gym Reels' }] }],
    videoSearchOutcome: {
      requested: true,
      matchedCount: 0,
      platformLabel: 'Instagram Reels',
      refinedSearchChips: [],
    },
    invokeModelFn: async () => ({ text: '' }),
    synthesizeFn: async () => {
      throw new Error('Model unavailable');
    },
  });

  assert.equal(
    offlineOutput.replyText.includes('Ready whenever you want to iterate on this.'),
    false
  );
  assert.equal(offlineOutput.isErrorOrFallback, true);
  assert.equal(offlineOutput.nextMoveChips.length, 0);
});
