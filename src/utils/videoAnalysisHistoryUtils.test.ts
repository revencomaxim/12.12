import assert from 'node:assert/strict';
import test from 'node:test';
import type { VideoAnalysisResult } from '../types/script';
import {
  buildVideoAnalysisHistoryDisplayMap,
  formatAnalysisDateTimeLabel,
  inferVideoAnalysisSourceType,
} from './videoAnalysisHistoryUtils';

function makeAnalysis(overrides: Partial<VideoAnalysisResult>): VideoAnalysisResult {
  return {
    id: 'vid-1',
    fileName: 'My_Edit_Final.mp4',
    analyzedAt: '2026-12-04T14:22:00.000Z',
    summary: 'Sharp opening pacing.',
    estimatedDuration: '32s',
    overallScoreWhyItWorked: 'Strong opening visual contrast.',
    hookDeconstruction: {
      visualHook: 'Fast zoom',
      spokenHook: 'Stop scrolling',
      onScreenTextStyle: 'Bold pop',
      audioAndSfxHook: 'Crisp riser',
    },
    pacingAndEditing: {
      averageCutCadence: 'Every 1.8s',
      bRollRatio: '40%',
      cameraAndLighting: 'Tungsten key light',
      soundDesignAndMusic: 'Upbeat',
      retentionTriggers: ['Pattern interrupt'],
    },
    shotByShot: [],
    brandAdaptationChecklist: [],
    adaptedIdeas: [],
    ...overrides,
  };
}

test('inferVideoAnalysisSourceType distinguishes Link runs from file Uploads', () => {
  assert.equal(inferVideoAnalysisSourceType({ id: 'vid-link-123', fileName: 'Demo' }), 'Link');
  assert.equal(
    inferVideoAnalysisSourceType({ id: 'vid-abc', fileName: 'https://instagram.com/reel/abc' }),
    'Link'
  );
  assert.equal(
    inferVideoAnalysisSourceType({ id: 'vid-abc', fileName: '@northstar — Hook breakdown' }),
    'Link'
  );
  assert.equal(
    inferVideoAnalysisSourceType({ id: 'vid-upload-123', fileName: 'B_Roll_Cut.mp4' }),
    'Upload'
  );
});

test('formatAnalysisDateTimeLabel formats short month day and 24h time', () => {
  assert.equal(
    formatAnalysisDateTimeLabel('2026-12-04T14:22:00.000Z', { timeZone: 'UTC' }),
    'Dec 4 · 14:22'
  );
  assert.equal(formatAnalysisDateTimeLabel('invalid-date'), '');
});

test('buildVideoAnalysisHistoryDisplayMap adds #2/#3 index only on duplicate signature collisions', () => {
  const items: VideoAnalysisResult[] = [
    makeAnalysis({ id: 'vid-a1', analyzedAt: '2026-12-04T14:22:00.000Z' }),
    makeAnalysis({ id: 'vid-a2', analyzedAt: '2026-12-04T14:22:00.000Z' }),
    makeAnalysis({ id: 'vid-a3', analyzedAt: '2026-12-04T14:22:00.000Z' }),
    makeAnalysis({ id: 'vid-b1', analyzedAt: '2026-12-04T16:05:00.000Z' }),
  ];

  const meta = buildVideoAnalysisHistoryDisplayMap(items, { timeZone: 'UTC' });
  assert.equal(meta.get('vid-a1')?.duplicateIndex, null);
  assert.equal(meta.get('vid-a2')?.duplicateIndex, 2);
  assert.equal(meta.get('vid-a3')?.duplicateIndex, 3);
  assert.equal(meta.get('vid-b1')?.duplicateIndex, null);
  assert.equal(meta.get('vid-b1')?.dateTimeLabel, 'Dec 4 · 16:05');
});
