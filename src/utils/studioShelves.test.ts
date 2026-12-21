import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  beatContainsSpeakerRole,
  buildFormatQuickPickChips,
  buildStarterProjectForFormat,
  buildStudioLibraryCardSummary,
  computeStudioShelfCounts,
  extractScriptSpeakerRoles,
  filterScriptsByShelfAndFormat,
  formatStoryboardVoCopyText,
  getStudioShelfConfig,
  reclassifyScriptFormatAndShelf,
  resolvePostAdaptShelfRouting,
  resolveStudioCanvasMode,
  resolveStudioShelf,
  STUDIO_SHELF_ORDER,
  type StudioShelfId,
} from './scriptStudioUtils.ts';
import { CANONICAL_VIDEO_RADAR_FORMAT_IDS, type VideoRadarFormatId } from './videoRadarFormats.ts';
import type { ScriptBlueprint } from '../types/script.ts';

function makeMinimalScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: 'test-script',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Test Project',
    subtitle: '',
    category: 'General',
    targetLength: '35s',
    targetDurationSeconds: 35,
    goal: 'Test goal',
    format: 'talking_head',
    productionFormat: 'talking_head',
    studioSetup: { framingAndLighting: 'Eye level', bRollNeeded: 'None' },
    timeline: [],
    caption: '',
    source: 'custom',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Sprint D1 — 4-Shelf Production Studio router & helpers', () => {
  it('maps every single one of the 11 canonical VideoRadarFormatIds deterministically and matches resolveStudioCanvasMode', () => {
    const expectedShelfByFormat: Record<VideoRadarFormatId, StudioShelfId> = {
      talking_head: 'scripts',
      cinematic_broll: 'shot_lists',
      before_after: 'shot_lists',
      pov_day_in_life: 'shot_lists',
      voiceover_broll: 'storyboards',
      storytelling_minidoc: 'storyboards',
      tutorial_breakdown: 'storyboards',
      listicle_tips: 'storyboards',
      split_screen_comparison: 'storyboards',
      street_interview: 'dialogue_skits',
      skit_character: 'dialogue_skits',
    };

    assert.equal(CANONICAL_VIDEO_RADAR_FORMAT_IDS.length, 11);

    for (const formatId of CANONICAL_VIDEO_RADAR_FORMAT_IDS) {
      const starter = buildStarterProjectForFormat(formatId, { dayNumber: 1, seriesTotal: 30 });
      const shelf = resolveStudioShelf(starter);
      const canvasMode = resolveStudioCanvasMode(starter);

      assert.equal(
        shelf,
        expectedShelfByFormat[formatId],
        `Expected ${formatId} to route to ${expectedShelfByFormat[formatId]}, got ${shelf}`
      );

      const canvasToShelf: Record<ReturnType<typeof resolveStudioCanvasMode>, StudioShelfId> = {
        talking_head: 'scripts',
        shot_list: 'shot_lists',
        hybrid_storyboard: 'storyboards',
        dual_role_script: 'dialogue_skits',
      };
      assert.equal(shelf, canvasToShelf[canvasMode], `1:1 alignment violated for ${formatId}`);
    }

    // Legacy plain talking-head script with no creativeBrief still routes to scripts
    const legacy = makeMinimalScript({ format: 'talking_head', productionFormat: undefined });
    assert.equal(resolveStudioShelf(legacy), 'scripts');
  });

  it('returns exact native 3-tab labels and metadata for all 4 shelves', () => {
    assert.deepEqual(STUDIO_SHELF_ORDER, ['scripts', 'shot_lists', 'storyboards', 'dialogue_skits']);

    assert.deepEqual(
      getStudioShelfConfig('scripts').tabs.map((t) => t.label),
      ['Write', 'Shoot', 'Teleprompter']
    );
    assert.deepEqual(
      getStudioShelfConfig('shot_lists').tabs.map((t) => t.label),
      ['Shot List', 'On-Set', 'Cue Sheet']
    );
    assert.deepEqual(
      getStudioShelfConfig('storyboards').tabs.map((t) => t.label),
      ['Storyboard', 'Shoot', 'VO Booth']
    );
    assert.deepEqual(
      getStudioShelfConfig('dialogue_skits').tabs.map((t) => t.label),
      ['Dialogue', 'Shoot', 'Cue Cards']
    );
  });

  it('builds format-tailored library card summaries with zero spoken-word counts on silent shot lists', () => {
    const shotList = buildStarterProjectForFormat('cinematic_broll');
    const shotSummary = buildStudioLibraryCardSummary(shotList);
    assert.equal(shotSummary.shelfId, 'shot_lists');
    assert.equal(shotSummary.showWordCount, false);
    assert.equal(shotSummary.wordCount, 0);
    assert.ok(shotSummary.primaryStat.includes('shots'));
    assert.ok(!shotSummary.primaryStat.includes('w'));

    const interview = buildStarterProjectForFormat('street_interview');
    interview.timeline[0].spokenScript = 'HOST: What broke your edit?\nGUEST: Cutting too slow.';
    const interviewSummary = buildStudioLibraryCardSummary(interview);
    assert.equal(interviewSummary.shelfId, 'dialogue_skits');
    assert.deepEqual(interviewSummary.speakerRoles, ['HOST', 'GUEST']);
    assert.ok(interviewSummary.primaryStat.includes('beats'));
    assert.equal(interviewSummary.showWordCount, false);

    const talkingHead = buildStarterProjectForFormat('talking_head');
    talkingHead.timeline[0].spokenScript = 'Stop cutting your hooks at five seconds when viewers leave at two.';
    const thSummary = buildStudioLibraryCardSummary(talkingHead);
    assert.equal(thSummary.shelfId, 'scripts');
    assert.equal(thSummary.showWordCount, true);
    assert.ok(thSummary.wordCount > 5);
    assert.ok((thSummary.previewText || '').includes('Stop cutting'));
  });

  it('extracts distinct uppercase speaker roles while ignoring production cue prefixes', () => {
    const script = makeMinimalScript({
      format: 'hybrid',
      productionFormat: 'hybrid',
      creativeBrief: {
        mode: 'from_scratch',
        adaptFormatId: 'skit_character',
        answers: {},
        targetDurationSec: 35,
        generatedAt: '2026-01-01T00:00:00.000Z',
      },
      timeline: [
        {
          id: 'b1',
          timeSegment: '0:00 – 0:08',
          section: 'Setup',
          visualCue: 'CUT: fast pan',
          onScreenText: '',
          spokenScript: 'SFX: whoosh\nCLIENT: Can you make it pop?\nBEFORE: flat grade\nEDITOR: Define pop.',
        },
        {
          id: 'b2',
          timeSegment: '0:08 – 0:16',
          section: 'Escalation',
          visualCue: '',
          onScreenText: '',
          spokenScript: 'AFTER: neon grade\nCLIENT: Like that!\nHOST: Wait who are you?',
        },
      ],
    });

    const roles = extractScriptSpeakerRoles(script);
    assert.deepEqual(roles, ['CLIENT', 'EDITOR', 'HOST']);
    assert.equal(beatContainsSpeakerRole(script.timeline[0], 'CLIENT'), true);
    assert.equal(beatContainsSpeakerRole(script.timeline[0], 'EDITOR'), true);
    assert.equal(beatContainsSpeakerRole(script.timeline[0], 'HOST'), false);
    assert.equal(beatContainsSpeakerRole(script.timeline[1], 'HOST'), true);
  });

  it('seeds authentic starter beats for all 11 formats and covers all quick-pick chips', () => {
    const chips = buildFormatQuickPickChips();
    assert.equal(chips.length, 11);

    const broll = buildStarterProjectForFormat('cinematic_broll');
    assert.equal(broll.timeline.length, 4);
    assert.ok(broll.timeline.every((b) => (b.spokenScript || '') === ''));
    assert.ok(broll.timeline.every((b) => (b.cameraAndFraming || '').length > 0));

    const interview = buildStarterProjectForFormat('street_interview');
    assert.ok(interview.timeline.every((b) => (b.spokenScript || '').includes('HOST:')));
    assert.ok(interview.timeline.every((b) => (b.spokenScript || '').includes('GUEST:')));

    const skit = buildStarterProjectForFormat('skit_character');
    assert.ok(skit.timeline.every((b) => (b.spokenScript || '').includes('ROLE A:')));
    assert.ok(skit.timeline.every((b) => (b.spokenScript || '').includes('ROLE B:')));

    const minidoc = buildStarterProjectForFormat('storytelling_minidoc');
    assert.equal(minidoc.timeline.length, 4);
    assert.ok(minidoc.timeline.every((b) => (b.cameraAndFraming || '').length > 0));
  });

  it('reclassifies format and shelf without dropping any beat fields', () => {
    const original = makeMinimalScript({
      format: 'talking_head',
      productionFormat: 'talking_head',
      timeline: [
        {
          id: 'beat-1',
          timeSegment: '0:00 – 0:06',
          section: 'Hook',
          visualCue: 'Tight macro',
          cameraAndFraming: '50mm f/1.8 overhead',
          actionAndLighting: 'Window key light',
          audioOrCutCue: 'Snap cut SFX',
          onScreenText: 'WATCH THIS',
          notesOrDeliverable: 'Keep steady',
          spokenScript: 'This single change saved my shoot.',
          voiceover: 'This single change saved my shoot.',
        },
      ],
    });

    const moved = reclassifyScriptFormatAndShelf(original, 'cinematic_broll');
    assert.equal(resolveStudioShelf(moved), 'shot_lists');
    assert.equal(moved.creativeBrief?.adaptFormatId, 'cinematic_broll');
    assert.equal(moved.timeline.length, 1);
    assert.deepEqual(moved.timeline[0], original.timeline[0]);
  });

  it('computes shelf counts, filters by shelf/format, formats routing toast, and copies storyboard VO markers', () => {
    const th = buildStarterProjectForFormat('talking_head');
    const broll = buildStarterProjectForFormat('cinematic_broll');
    const minidoc = buildStarterProjectForFormat('storytelling_minidoc');
    const tutorial = buildStarterProjectForFormat('tutorial_breakdown');
    const skit = buildStarterProjectForFormat('skit_character');
    const all = [th, broll, minidoc, tutorial, skit];

    const counts = computeStudioShelfCounts(all);
    assert.equal(counts.all, 5);
    assert.equal(counts.scripts, 1);
    assert.equal(counts.shot_lists, 1);
    assert.equal(counts.storyboards, 2);
    assert.equal(counts.dialogue_skits, 1);

    assert.equal(filterScriptsByShelfAndFormat(all, 'storyboards', 'all').length, 2);
    assert.equal(filterScriptsByShelfAndFormat(all, 'storyboards', 'tutorial_breakdown').length, 1);
    assert.equal(filterScriptsByShelfAndFormat(all, 'shot_lists', 'all')[0].id, broll.id);

    const routing = resolvePostAdaptShelfRouting(broll);
    assert.equal(routing.shelfId, 'shot_lists');
    assert.ok(routing.toastMessage.includes('Shot Lists'));

    minidoc.timeline[0].spokenScript = 'Three months ago this room was completely empty.';
    minidoc.timeline[0].cameraAndFraming = 'Wide push-in across desk';
    const voCopy = formatStoryboardVoCopyText(minidoc);
    assert.ok(voCopy.includes('[B-ROLL: Wide push-in across desk]'));
    assert.ok(voCopy.includes('Three months ago this room was completely empty.'));
  });

  it('Sprint D2 — gates storyboard reference frames strictly to shot_lists & storyboards and validates safe image URLs', async () => {
    const mod = await import('./scriptStudioUtils.ts');
    assert.equal(mod.STORYBOARD_FRAME_CREDIT_COST, 5);

    // Strictly enabled ONLY on visual shelves
    assert.equal(mod.supportsStoryboardReferenceFrames('shot_lists'), true);
    assert.equal(mod.supportsStoryboardReferenceFrames('storyboards'), true);
    assert.equal(mod.supportsStoryboardReferenceFrames('scripts'), false);
    assert.equal(mod.supportsStoryboardReferenceFrames('dialogue_skits'), false);

    // Safe URL allowlist blocks XSS/SVG payloads while allowing R2 HTTPS, root-relative, and raster data URLs
    assert.equal(mod.isSafeStoryboardFrameUrl('https://cdn.example.com/storyboard-frames/u1/s1/a.png'), true);
    assert.equal(mod.isSafeStoryboardFrameUrl('/api/media/frame.webp'), true);
    assert.equal(mod.isSafeStoryboardFrameUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(mod.isSafeStoryboardFrameUrl('javascript:alert(1)'), false);
    assert.equal(mod.isSafeStoryboardFrameUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(mod.isSafeStoryboardFrameUrl('//evil.example.com/x.png'), false);
    assert.equal(mod.isSafeStoryboardFrameUrl(''), false);

    // Beat visual cue check
    assert.equal(
      mod.hasBeatVisualCueForFrame({
        id: 'b1',
        timeSegment: '0:00-0:04',
        section: 'Shot 01',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      }),
      false
    );
    assert.equal(
      mod.hasBeatVisualCueForFrame({
        id: 'b2',
        timeSegment: '0:00-0:04',
        section: 'Shot 01',
        visualCue: '',
        cameraAndFraming: 'Wide 24mm push-in',
        onScreenText: '',
        spokenScript: '',
      }),
      true
    );
  });
});

