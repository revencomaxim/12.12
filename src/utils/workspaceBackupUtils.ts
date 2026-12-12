import type {
  BrainstormSession,
  CalendarPlanItem,
  ChatThread,
  FocusSprintRecord,
  GoogleDocExportResult,
  IdeaNote,
  MusicTrackRecord,
  ProductionBoard,
  ProductionSettings,
  ResumeActivityRecord,
  SceneLocation,
  ScenePlan,
  ScriptBlueprint,
  ScriptLearningInsight,
  StyleDNA,
  VideoAnalysisResult,
} from '../types/script';
import type { AiBoard, AiBoardFolder, BrandProfile, VaultItem } from '../types/aiBoard';
import type { CarouselDeck, CarouselReferenceBlueprint } from './carouselUtils';
import type { CarouselStyleReference } from './carouselPhotoUtils';
import type { CarouselFavorites } from './carouselFavoritesUtils';

export const WORKSPACE_BACKUP_VERSION = 1;

export interface WorkspaceBackupPayload {
  scripts: ScriptBlueprint[];
  styles: StyleDNA[];
  brainstorms: BrainstormSession[];
  chats: ChatThread[];
  tracks: MusicTrackRecord[];
  analyses: VideoAnalysisResult[];
  notes: IdeaNote[];
  calendarTasks: CalendarPlanItem[];
  carouselDecks: CarouselDeck[];
  carouselBlueprints: CarouselReferenceBlueprint[];
  carouselStyleRefs: CarouselStyleReference[];
  carouselFavorites?: CarouselFavorites;
  focusSprints: FocusSprintRecord[];
  scriptLearnings: ScriptLearningInsight[];
  productionBoards: ProductionBoard[];
  sceneLocations: SceneLocation[];
  scenePlans: ScenePlan[];
  aiBoardBrands: BrandProfile[];
  aiBoards: AiBoard[];
  aiBoardFolders: AiBoardFolder[];
  aiBoardVault: VaultItem[];
  productionSettings: ProductionSettings;
  exportHistory: GoogleDocExportResult[];
  lastActivity: ResumeActivityRecord | null;
}

export interface WorkspaceBackupEnvelope {
  app: 'mr-studio';
  version: number;
  exportedAt: string;
  itemCounts: Record<string, number>;
  data: WorkspaceBackupPayload;
}

export function createWorkspaceBackupEnvelope(
  data: WorkspaceBackupPayload,
  exportedAt = new Date().toISOString()
): WorkspaceBackupEnvelope {
  const safeData: WorkspaceBackupPayload = {
    scripts: Array.isArray(data.scripts) ? data.scripts : [],
    styles: Array.isArray(data.styles) ? data.styles : [],
    brainstorms: Array.isArray(data.brainstorms) ? data.brainstorms : [],
    chats: Array.isArray(data.chats) ? data.chats : [],
    tracks: Array.isArray(data.tracks)
      ? data.tracks.map(({ audioDataUrl: _audio, ...rest }) => rest)
      : [],
    analyses: Array.isArray(data.analyses) ? data.analyses : [],
    notes: Array.isArray(data.notes) ? data.notes : [],
    calendarTasks: Array.isArray(data.calendarTasks) ? data.calendarTasks : [],
    carouselDecks: Array.isArray(data.carouselDecks) ? data.carouselDecks : [],
    carouselBlueprints: Array.isArray(data.carouselBlueprints) ? data.carouselBlueprints : [],
    carouselStyleRefs: Array.isArray(data.carouselStyleRefs) ? data.carouselStyleRefs : [],
    ...(data.carouselFavorites ? { carouselFavorites: data.carouselFavorites } : {}),
    focusSprints: Array.isArray(data.focusSprints) ? data.focusSprints : [],
    scriptLearnings: Array.isArray(data.scriptLearnings) ? data.scriptLearnings : [],
    productionBoards: Array.isArray(data.productionBoards) ? data.productionBoards : [],
    sceneLocations: Array.isArray(data.sceneLocations) ? data.sceneLocations : [],
    scenePlans: Array.isArray(data.scenePlans) ? data.scenePlans : [],
    aiBoardBrands: Array.isArray(data.aiBoardBrands) ? data.aiBoardBrands : [],
    aiBoards: Array.isArray(data.aiBoards) ? data.aiBoards : [],
    aiBoardFolders: Array.isArray(data.aiBoardFolders) ? data.aiBoardFolders : [],
    aiBoardVault: Array.isArray(data.aiBoardVault) ? data.aiBoardVault : [],
    productionSettings: data.productionSettings,
    exportHistory: Array.isArray(data.exportHistory) ? data.exportHistory : [],
    lastActivity: data.lastActivity ?? null,
  };

  return {
    app: 'mr-studio',
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt,
    itemCounts: {
      scripts: safeData.scripts.length,
      aiBoards: safeData.aiBoards.length,
      notes: safeData.notes.length,
      carouselDecks: safeData.carouselDecks.length,
      calendarTasks: safeData.calendarTasks.length,
      scenePlans: safeData.scenePlans.length,
      productionBoards: safeData.productionBoards.length,
      vaultItems: safeData.aiBoardVault.length,
    },
    data: safeData,
  };
}

export function countTotalWorkspaceBackupItems(data: WorkspaceBackupPayload): number {
  return (
    data.scripts.length +
    data.aiBoards.length +
    data.notes.length +
    data.carouselDecks.length +
    data.calendarTasks.length +
    data.scenePlans.length +
    data.productionBoards.length +
    data.aiBoardVault.length +
    data.chats.length +
    data.brainstorms.length +
    data.scriptLearnings.length +
    data.tracks.length
  );
}

export function parseWorkspaceBackupEnvelope(rawText: string): WorkspaceBackupEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('This file is not valid JSON. Choose a YouTuMax backup (.json) file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup format.');
  }
  const obj = parsed as Record<string, unknown>;
  if ((obj.app !== 'mr-studio' && obj.app !== 'youtumax') || !obj.data || typeof obj.data !== 'object') {
    throw new Error('This JSON file is not a valid YouTuMax workspace backup.');
  }

  const rawData = obj.data as Record<string, unknown>;
  const asArray = <T>(val: unknown): T[] => (Array.isArray(val) ? (val as T[]) : []);

  const payload: WorkspaceBackupPayload = {
    scripts: asArray<ScriptBlueprint>(rawData.scripts),
    styles: asArray<StyleDNA>(rawData.styles),
    brainstorms: asArray<BrainstormSession>(rawData.brainstorms),
    chats: asArray<ChatThread>(rawData.chats),
    tracks: asArray<MusicTrackRecord>(rawData.tracks),
    analyses: asArray<VideoAnalysisResult>(rawData.analyses),
    notes: asArray<IdeaNote>(rawData.notes),
    calendarTasks: asArray<CalendarPlanItem>(rawData.calendarTasks),
    carouselDecks: asArray<CarouselDeck>(rawData.carouselDecks),
    carouselBlueprints: asArray<CarouselReferenceBlueprint>(rawData.carouselBlueprints),
    carouselStyleRefs: asArray<CarouselStyleReference>(rawData.carouselStyleRefs),
    ...(rawData.carouselFavorites && typeof rawData.carouselFavorites === 'object'
      ? { carouselFavorites: rawData.carouselFavorites as CarouselFavorites }
      : {}),
    focusSprints: asArray<FocusSprintRecord>(rawData.focusSprints),
    scriptLearnings: asArray<ScriptLearningInsight>(rawData.scriptLearnings),
    productionBoards: asArray<ProductionBoard>(rawData.productionBoards),
    sceneLocations: asArray<SceneLocation>(rawData.sceneLocations),
    scenePlans: asArray<ScenePlan>(rawData.scenePlans),
    aiBoardBrands: asArray<BrandProfile>(rawData.aiBoardBrands),
    aiBoards: asArray<AiBoard>(rawData.aiBoards),
    aiBoardFolders: asArray<AiBoardFolder>(rawData.aiBoardFolders),
    aiBoardVault: asArray<VaultItem>(rawData.aiBoardVault),
    productionSettings: (rawData.productionSettings && typeof rawData.productionSettings === 'object'
      ? rawData.productionSettings
      : {
          videosDone: 0,
          videoGoalTarget: 30,
          seriesModeEnabled: false,
          seriesTotal: 30,
        }) as ProductionSettings,
    exportHistory: asArray<GoogleDocExportResult>(rawData.exportHistory),
    lastActivity: (rawData.lastActivity as ResumeActivityRecord | null) ?? null,
  };

  return createWorkspaceBackupEnvelope(
    payload,
    typeof obj.exportedAt === 'string' && obj.exportedAt ? obj.exportedAt : new Date().toISOString()
  );
}

export function triggerWorkspaceBackupDownload(envelope: WorkspaceBackupEnvelope): string {
  const datePart = envelope.exportedAt.slice(0, 10) || new Date().toISOString().slice(0, 10);
  const filename = `youtumax-backup-${datePart}.json`;
  const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
