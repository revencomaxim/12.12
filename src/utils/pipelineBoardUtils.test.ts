import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAdjacentStages,
  parsePipelineDragPayload,
  pickInitialPipelineStage,
  PIPELINE_VIEW_MODE_STORAGE_KEY,
  readStoredPipelineViewMode,
  serializePipelineDragPayload,
  shouldIgnorePipelineKeyboardNav,
  writeStoredPipelineViewMode,
} from './pipelineBoardUtils.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('pipelineBoardUtils', () => {
  it('defaults view mode to carousel and persists columns/carousel in localStorage', () => {
    const storage = createMemoryStorage();
    assert.equal(readStoredPipelineViewMode(storage), 'carousel');

    writeStoredPipelineViewMode('columns', storage);
    assert.equal(storage.getItem(PIPELINE_VIEW_MODE_STORAGE_KEY), 'columns');
    assert.equal(readStoredPipelineViewMode(storage), 'columns');

    writeStoredPipelineViewMode('carousel', storage);
    assert.equal(readStoredPipelineViewMode(storage), 'carousel');

    // Corrupted values safely fall back to carousel
    storage.setItem(PIPELINE_VIEW_MODE_STORAGE_KEY, 'invalid-mode');
    assert.equal(readStoredPipelineViewMode(storage), 'carousel');
  });

  it('computes exact previous and next stages with boundary guards', () => {
    const first = getAdjacentStages('idea');
    assert.equal(first.index, 0);
    assert.equal(first.prevStage, null);
    assert.equal(first.nextStage?.id, 'scripted');

    const middle = getAdjacentStages('shot');
    assert.equal(middle.prevStage?.id, 'scripted');
    assert.equal(middle.nextStage?.id, 'edited');

    const last = getAdjacentStages('posted');
    assert.equal(last.prevStage?.id, 'edited');
    assert.equal(last.nextStage, null);
  });

  it('picks the first populated stage for initial carousel view, falling back to idea', () => {
    assert.equal(
      pickInitialPipelineStage({ idea: 0, scripted: 12, shot: 0, edited: 0, posted: 2 }),
      'scripted'
    );
    assert.equal(
      pickInitialPipelineStage({ idea: 1, scripted: 15, shot: 0, edited: 0, posted: 0 }),
      'idea'
    );
    assert.equal(pickInitialPipelineStage({}), 'idea');
  });

  it('serializes and strictly validates drag payloads', () => {
    const raw = serializePipelineDragPayload({
      id: 'script-42',
      itemType: 'script',
      fromStageId: 'scripted',
    });
    assert.deepEqual(parsePipelineDragPayload(raw), {
      id: 'script-42',
      itemType: 'script',
      fromStageId: 'scripted',
    });

    assert.equal(parsePipelineDragPayload('not-json'), null);
    assert.equal(
      parsePipelineDragPayload(JSON.stringify({ id: 'x', itemType: 'unknown', fromStageId: 'idea' })),
      null
    );
    assert.equal(
      parsePipelineDragPayload(JSON.stringify({ id: 'x', itemType: 'script', fromStageId: 'fake' })),
      null
    );
  });

  it('ignores keyboard arrow slide navigation when typing or when a modal portal is open', () => {
    assert.equal(shouldIgnorePipelineKeyboardNav({ tagName: 'INPUT' }, false), true);
    assert.equal(shouldIgnorePipelineKeyboardNav({ tagName: 'textarea' }, false), true);
    assert.equal(shouldIgnorePipelineKeyboardNav({ tagName: 'DIV', isContentEditable: true }, false), true);
    assert.equal(shouldIgnorePipelineKeyboardNav({ tagName: 'BODY' }, true), true);
    assert.equal(shouldIgnorePipelineKeyboardNav({ tagName: 'BODY' }, false), false);
  });
});
