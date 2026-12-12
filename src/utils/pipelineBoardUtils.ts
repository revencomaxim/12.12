import type { ProductionStage } from '../types/script';
import {
  isValidProductionStage,
  PRODUCTION_STAGES,
  type ProductionStageMeta,
} from './workflowUtils.ts';

export const PIPELINE_VIEW_MODE_STORAGE_KEY = 'youtumax_pipeline_view_mode';

export type PipelineViewMode = 'carousel' | 'columns';

export interface PipelineDragPayload {
  id: string;
  itemType: 'script' | 'carousel';
  fromStageId: ProductionStage;
}

export function readStoredPipelineViewMode(
  storage?: Pick<Storage, 'getItem'> | null
): PipelineViewMode {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return 'carousel';
  try {
    const raw = target.getItem(PIPELINE_VIEW_MODE_STORAGE_KEY);
    return raw === 'columns' ? 'columns' : 'carousel';
  } catch {
    return 'carousel';
  }
}

export function writeStoredPipelineViewMode(
  mode: PipelineViewMode,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(PIPELINE_VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore private-mode / quota errors
  }
}

export function getAdjacentStages(stageId: ProductionStage): {
  index: number;
  currentStage: ProductionStageMeta;
  prevStage: ProductionStageMeta | null;
  nextStage: ProductionStageMeta | null;
} {
  const idx = Math.max(
    0,
    PRODUCTION_STAGES.findIndex((s) => s.id === stageId)
  );
  return {
    index: idx,
    currentStage: PRODUCTION_STAGES[idx] ?? PRODUCTION_STAGES[0],
    prevStage: idx > 0 ? PRODUCTION_STAGES[idx - 1] : null,
    nextStage: idx < PRODUCTION_STAGES.length - 1 ? PRODUCTION_STAGES[idx + 1] : null,
  };
}

/**
 * Picks the most useful initial slide for the Pipeline carousel:
 * first non-empty stage in workflow order, falling back to 'idea'.
 */
export function pickInitialPipelineStage(
  countsByStage: Partial<Record<ProductionStage, number>>
): ProductionStage {
  for (const stage of PRODUCTION_STAGES) {
    if ((countsByStage[stage.id] ?? 0) > 0) {
      return stage.id;
    }
  }
  return PRODUCTION_STAGES[0].id;
}

export function serializePipelineDragPayload(payload: PipelineDragPayload): string {
  return JSON.stringify(payload);
}

export function parsePipelineDragPayload(raw: string | null | undefined): PipelineDragPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
    const itemType =
      parsed.itemType === 'script' || parsed.itemType === 'carousel' ? parsed.itemType : null;
    const fromStageId = isValidProductionStage(parsed.fromStageId) ? parsed.fromStageId : null;
    if (!id || !itemType || !fromStageId) return null;
    return { id, itemType, fromStageId };
  } catch {
    return null;
  }
}

export function shouldIgnorePipelineKeyboardNav(
  activeEl: { tagName?: string; isContentEditable?: boolean } | null | undefined,
  hasOpenModal: boolean
): boolean {
  if (hasOpenModal) return true;
  if (!activeEl) return false;
  const tag = String(activeEl.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (activeEl.isContentEditable) return true;
  return false;
}
