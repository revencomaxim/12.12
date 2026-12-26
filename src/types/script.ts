import type { ScriptCreativeBrief, StructureContract } from './scriptBrief';
import type { RoughCutEdl } from '../services/videoEditor/roughCutEdlStorage';
import type { ScriptReviewState } from '../utils/clientReviewModel';

import type {
  ScriptInitialBeatSnapshot,
  ScriptQualityAuditSnapshot,
} from './scriptPlaybook';

export type ProductionFormat =
  | 'cinematic_visual'
  | 'voiceover_broll'
  | 'talking_head'
  | 'hybrid'
  | 'text_over_broll'
  | 'custom_plan';

export type AgentScriptFormat =
  | 'talking_head'
  | 'voiceover_broll'
  | 'hybrid'
  | 'cinematic_shot_list';

export interface ScriptSectionItem {
  label: string;
  timecode?: string;
  spoken_line: string;
  visual_cue?: string;
  on_screen_text?: string;
  delivery_note?: string;
  referenceBeatLabel?: string;
}

export interface TimelineBeat {
  id: string;
  timeSegment: string;
  section: string;
  visualCue: string;
  onScreenText: string;
  spokenScript: string;
  /** Optional explicit user-resized beat target duration in whole seconds (>= 1) */
  targetDurationSeconds?: number;
  /** Cinematic Visual format: shot size, lens, framing, angle, movement */
  cameraAndFraming?: string;
  /** Cinematic Visual format: blocking, subject motion, and lighting setup */
  actionAndLighting?: string;
  /** Audio/SFX/music or edit cut trigger */
  audioOrCutCue?: string;
  /** Voiceover & B-Roll format: off-camera narration line */
  voiceover?: string;
  /** Custom Plan format: deliverable / execution notes */
  notesOrDeliverable?: string;
  /** Short (<=5 word) rhythm micro-beats injected by Add Rhythm & Liveness (prime 112%-118% punch-in candidates) */
  rhythmPhrases?: string[];
  /** Subtle optional delivery cue for Talking Head / teleprompter mode (e.g. [pause], [lean in]) */
  deliveryNote?: string;
  /** Optional reference video beat label this generated beat maps back to */
  referenceBeatLabel?: string;
  /** Optional 9:16 / 16:9 Visual Studio reference frame URL (persisted via R2 URL inside timeline JSON) */
  storyboardFrameUrl?: string;
  /** Compiled director prompt used to generate the storyboard reference frame */
  storyboardFramePrompt?: string;
  /** Aspect ratio of the generated storyboard reference frame */
  storyboardFrameAspect?: '9:16' | '16:9';
  /** ISO timestamp when the storyboard reference frame was generated/updated */
  storyboardFrameUpdatedAt?: string;
}

export type GravityPacingPreset =
  | 'fast_short_form'
  | 'warm_conversational'
  | 'relaxed_conversational';

export type GravityResolutionPreset =
  | '1080p 9:16'
  | '4K 9:16'
  | '4K 16:9'
  | '1080p 16:9';

export interface GravitySessionConfig {
  footageFileName?: string;
  timelineName?: string;
  pacingPreset?: GravityPacingPreset;
  resolutionPreset?: GravityResolutionPreset;
}

export interface GravityAiCutNotes {
  markdown: string;
  generatedAt: string;
  scriptSignature: string;
  pacingPreset: GravityPacingPreset;
  resolutionPreset: GravityResolutionPreset;
}

export interface StudioSetup {
  framingAndLighting: string;
  bRollNeeded: string;
}

export type TextHookStyle =
  | 'controversial'
  | 'simple'
  | 'curious'
  | 'negative'
  | 'positive'
  | 'story';

export interface TextHookOption {
  id: string;
  style: TextHookStyle;
  label: string;
  text: string;
}

export type ProductionStage = 'idea' | 'scripted' | 'shot' | 'edited' | 'posted';

export type PerformanceOutcome = 'untested' | 'banger' | 'solid' | 'flop';

export interface ScriptPerformanceLog {
  views?: number;
  likes?: number;
  comments?: number;
  saves?: number;
  shares?: number;
  followersGained?: number;
  publishedReelUrl?: string;
  publishedShortcode?: string;
  metricsFetchedAt?: string;
  autoSyncedAt?: string;
  metricsSource?: 'brightdata' | 'manual' | 'instagram_auto_sync';
  outcome: PerformanceOutcome;
  lesson: string;
  loggedAt: string;
}

export interface FocusSprintRecord {
  id: string;
  goalLabel: string;
  durationMinutes: number;
  completedAt: string;
}

export interface ResumeActivityRecord {
  tab:
    | 'home'
    | 'brainstorm'
    | 'notes'
    | 'studio'
    | 'storyboard'
    | 'aiboard'
    | 'scenes'
    | 'carousels'
    | 'analyzer'
    | 'director'
    | 'sound'
    | 'library';
  itemId?: string;
  itemTitle: string;
  actionLabel: string;
  updatedAt: string;
}

export interface ProductionSettings {
  videosDone: number;
  videoGoalTarget: number;
  seriesModeEnabled: boolean;
  seriesTotal: number;
  cameraGear?: string;
  /** Custom user-edited Master Prompt Template for DaVinci Resolve · Gravity Edit Prompt */
  gravityMasterPrompt?: string;
}

export interface ScriptBlueprint {
  id: string;
  dayNumber: number;
  seriesTotal: number;
  title: string;
  subtitle: string;
  category: string;
  targetLength: string;
  /** Explicit numeric target duration in seconds (e.g. 50 from a "~50 seconds" pitch) */
  targetDurationSeconds?: number;
  goal: string;
  /** Canonical lossless script format persisted from AI Agent export */
  format?: AgentScriptFormat;
  productionFormat?: ProductionFormat;
  /** 100% verbatim spoken words (empty ONLY for pure silent cinematic_shot_list) */
  full_spoken_script?: string;
  /** Structured typed sections preserved across non-destructive view toggles */
  sections?: ScriptSectionItem[];
  audioDirection?: string;
  sourceChatNodeId?: string;
  studioSetup: StudioSetup;
  timeline: TimelineBeat[];
  textHooks?: TextHookOption[];
  caption: string;
  source?: 'reference' | 'generated' | 'custom';
  productionStage?: ProductionStage;
  performanceLog?: ScriptPerformanceLog;
  gravitySession?: GravitySessionConfig;
  gravityAiCutNotes?: GravityAiCutNotes;
  archived?: boolean;
  archivedAt?: string;
  isFavorite?: boolean;
  favoritedAt?: string;
  createdAt: string;
  updatedAt: string;
  googleDocId?: string;
  googleDocUrl?: string;
  googleDocSyncMode?: 'dedicated' | 'appended';
  googleDocSyncedAt?: string;
  autoDocSync?: boolean;
  creativeBrief?: ScriptCreativeBrief;
  roughCutEdl?: RoughCutEdl;
  structureContract?: StructureContract | null;
  /** Self-Teaching Script Engine metadata stored transparently inside studio_records JSON */
  initialAiBeatsSnapshot?: ScriptInitialBeatSnapshot[];
  structureArchetype?: string;
  qualityAudit?: ScriptQualityAuditSnapshot;
  /** Latest blind 7-axis Pre-Flight Rubric score (0-10) persisted in JSON */
  lastPreFlightScore?: number;
  lastPreFlightAt?: string;
  /** Revision edit counter for unfilmed drafts to detect over-editing loops */
  editRevisionCount?: number;
  appliedRuleIds?: string[];
  lastDistilledDiffHash?: string;
  /** Shareable client review status and beat-anchored script feedback */
  reviewFeedback?: ScriptReviewState;
}

export interface StyleDNA {
  id: string;
  name: string;
  sourceLabel: string;
  voiceTone: string;
  pacingFormula: string;
  hookPattern: string;
  visualSignature: string;
  captionFormula: string;
  defaultFraming: string;
  targetDurationSeconds: number;
  targetWordRange: [number, number];
  beatStructure: Array<{
    timeSegment: string;
    section: string;
    purpose: string;
  }>;
  signaturePhrases: string[];
}

export interface InterviewQuestion {
  id: string;
  category: string;
  question: string;
  whyItMatters: string;
  placeholder: string;
  answer: string;
}

export interface BrainstormIdea {
  id: string;
  dayNumber?: number;
  title: string;
  subtitle: string;
  contrarianAngle: string;
  visualHookConcept: string;
  secretSauceTwist: string;
  whyOriginal: string;
  nextDayBridge: string;
  targetLength: string;
}

export interface BrainstormSession {
  id: string;
  rawThought: string;
  niche: string;
  targetDurationSeconds?: number;
  seriesDay?: number;
  seriesTotal?: number;
  videoFormat?: string;
  editingStyle?: string;
  contentArchetype?: string;
  questions: InterviewQuestion[];
  ideas: BrainstormIdea[];
  updatedAt: string;
}

export interface GoogleDocExportResult {
  documentId: string;
  documentUrl: string;
  title: string;
  mode: 'created' | 'appended' | 'updated';
}

export interface CarouselPhotoCloudRecord {
  photoId: string;
  fileName: string;
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  byteSize: number;
  dataUrl: string;
  updatedAt: string;
}

export type ReasoningLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type ChatModelId = 'gemini-4-hydrogen';

export type DirectorRolePreset =
  | 'pro-all-in-one'
  | 'script-director'
  | 'cinematography-coach'
  | 'retention-editor'
  | 'social-strategist'
  | 'color-sound-mentor';

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  model?: ChatModelId;
  reasoningLevel?: ReasoningLevel;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  model: ChatModelId;
  rolePreset: DirectorRolePreset;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export type MusicModelId = 'gemini-4-hydrogen';

export interface SoundtrackBeatCue {
  timestamp: string;
  section: string;
  energyLevel: string;
  sfxLayer: string;
  editCue: string;
}

export interface SoundtrackBlueprint {
  bpm: number;
  musicalKey: string;
  genreStyle: string;
  durationSeconds: number;
  instrumentLayers: string[];
  mixGuide: string;
  royaltyFreeSearchTerms: string[];
  beatCues: SoundtrackBeatCue[];
  synthChordMidi?: number[][];
}

export interface MusicTrackRecord {
  id: string;
  title: string;
  prompt: string;
  model: MusicModelId;
  mood: string;
  lyrics: string;
  blueprint?: SoundtrackBlueprint;
  audioDataUrl?: string;
  mimeType?: string;
  createdAt: string;
}

export interface VideoShotBreakdown {
  timestamp: string;
  shotType: string;
  visualDetail: string;
  audioAndText: string;
  retentionPurpose: string;
}

export type VisualBlueprintSetupGroup =
  | 'Tripod / Locked'
  | 'Handheld / Gimbal'
  | 'Slider / Smooth Move'
  | 'Detail / Macro B-Roll'
  | 'POV / Top-Down';

export interface VisualBlueprintScene {
  sceneNumber: number;
  sceneTitle?: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  keyframeSec: number;
  shotSize: string;
  cameraAngle: string;
  lensAndDepth: string;
  cameraMovement: string;
  // v2 anti-fluff concise fields
  whatHappens?: string;
  lightingAndColor?: string;
  cutAndAudio?: string;
  soloTip?: string;
  // v1 backward-compatible fields (always mirrored during normalization)
  lightingAndFraming: string;
  actionAndSubject: string;
  onScreenText: string | null;
  cutAndAudioTrigger: string;
  soloCreatorTip: string;
  setupGroup: VisualBlueprintSetupGroup;
  thumbnailId?: string;
  customImageId?: string;
  thumbnailDataUrl?: string;
  customImageDataUrl?: string;
  yourRecreation?: string;
}

export interface VisualBlueprintSummary {
  totalDurationSec: number;
  totalCuts: number;
  averageShotLengthSec: number;
  hookCutsFirst3Sec: number;
  pacingStyle: string;
  // v2 crisp 1-line callouts (<=12 words)
  visualStyle?: string;
  audioPace?: string;
  // v1 backward-compatible fields (always mirrored during normalization)
  colorAndMoodOverview: string;
  audioStrategy: string;
}

export interface VisualBlueprintCritique {
  whatsWorking: string[];
  whatsNotWorking: string[];
  top3FixActions: string[];
}

export interface RemixedVoiceoverLine {
  sceneNumber: number;
  startSec: number;
  endSec: number;
  spokenLine: string;
}

export interface VideoAnalysisResult {
  id: string;
  fileName: string;
  analyzedAt: string;
  summary: string;
  estimatedDuration: string;
  overallScoreWhyItWorked: string;
  hookDeconstruction: {
    visualHook: string;
    spokenHook: string;
    onScreenTextStyle: string;
    audioAndSfxHook: string;
  };
  pacingAndEditing: {
    averageCutCadence: string;
    bRollRatio: string;
    cameraAndLighting: string;
    soundDesignAndMusic: string;
    retentionTriggers: string[];
  };
  shotByShot: VideoShotBreakdown[];
  brandAdaptationChecklist: Array<{
    elementFromVideo: string;
    howToApplyToRevencoFilm: string;
  }>;
  adaptedIdeas: BrainstormIdea[];
  blueprintSummary?: VisualBlueprintSummary;
  critique?: VisualBlueprintCritique;
  scenes?: VisualBlueprintScene[];
  videoDurationSec?: number;
  remixedConcept?: string;
  remixedVoiceover?: RemixedVoiceoverLine[];
  videoHash?: string;
  mediaResolution?: string;
  cached?: boolean;
  aiCalls?: number;
  analysisMode?: 'full-video' | 'transcript-only';
  extractedFrameCount?: number;
  hasTranscript?: boolean;
  sourcePlatform?: 'instagram' | 'tiktok' | 'youtube' | 'upload' | 'other';
}

export type VideoJobStatus =
  | 'idle'
  | 'uploading'
  | 'uploading_to_ai'
  | 'processing_video'
  | 'analyzing'
  | 'completed'
  | 'failed';

export interface VideoAnalysisJobState {
  jobId: string;
  fileName: string;
  status: VideoJobStatus;
  stageLabel: string;
  progressPercent: number;
  error?: string;
}

export type IdeaNoteCategory = 'film-idea' | 'hook' | 'b-roll' | 'gear-edit' | 'spark';

export type IdeaNoteStatus = 'inbox' | 'in_progress' | 'implemented';

export type ReminderPreset = '1h' | '3h' | 'tomorrow_9am' | '3d' | 'auto_24h' | 'none';

export type NoteCaptureDevice =
  | 'iphone'
  | 'phone'
  | 'ipad'
  | 'tablet'
  | 'laptop'
  | 'desktop'
  | 'unknown';

export type IdeaNotePriority = 'important' | 'normal' | 'low';

export interface IdeaNoteImageAttachment {
  url: string;
  width?: number;
  height?: number;
  mimeType?: string;
  createdAt?: string;
}

export interface IdeaNote {
  id: string;
  title: string;
  content: string;
  category: IdeaNoteCategory;
  status: IdeaNoteStatus;
  priority?: IdeaNotePriority;
  hashtags?: string[];
  /** Primary Cloudflare R2 image URL for image-first Quick Notes */
  imageUrl?: string;
  /** Ordered list of Cloudflare R2 image attachments for multi-photo Quick Notes */
  images?: IdeaNoteImageAttachment[];
  pinned: boolean;
  remindAt: string | null;
  snoozeCount: number;
  createdDevice?: NoteCaptureDevice;
  createdAt: string;
  updatedAt: string;
}

export type CalendarPlanCategory = 'film' | 'edit' | 'script' | 'post' | 'task';

export interface CalendarPlanItem {
  id: string;
  dateKey: string; // YYYY-MM-DD in local time
  title: string;
  notes?: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  completed: boolean;
  linkedScriptId?: string;
  linkedNoteId?: string;
  createdAt: string;
  updatedAt: string;
}

export type DirectorToolId =
  | 'frame-doctor'
  | 'camera-recipe'
  | 'shot-list'
  | 'hook-autopsy'
  | 'packaging'
  | 'set-rescue'
  | 'transitions';

export interface FrameDoctorResult {
  overallVerdict: string;
  compositionAudit: string;
  lightingAudit: string;
  backgroundAudit: string;
  quickFixes: Array<{
    step: number;
    action: string;
    why: string;
    timeEstimate: string;
  }>;
  cameraTweak: string;
}

export interface CameraRecipeResult {
  recipeTitle: string;
  lensChoice: string;
  frameRate: string;
  shutterSpeed: string;
  ndFilter: string;
  colorProfile: string;
  whiteBalanceKelvin: string;
  exposureTarget: string;
  audioTip: string;
  threeShotMiniPlan: Array<{
    shotNumber: number;
    framing: string;
    movement: string;
    duration: string;
    purpose: string;
  }>;
}

export interface ShotListPlanResult {
  shootSummary: string;
  estimatedShootMinutes: number;
  setupGroups: Array<{
    setupName: string;
    cameraPlacement: string;
    lightingNote: string;
    shots: Array<{
      shotCode: string;
      beatRef: string;
      framing: string;
      movement: string;
      spokenOrAction: string;
      soloTip: string;
    }>;
  }>;
}

export interface HookAutopsyResult {
  first3SecondsVerdict: string;
  visualInterruptNote: string;
  curiosityGapNote: string;
  pacingNote: string;
  predictedDropOffSecond: string;
  whyViewersSwipe: string;
  sharperOpeners: Array<{
    angleName: string;
    visualShot: string;
    onScreenText: string;
    spokenLine: string;
    whyItHolds: string;
  }>;
  provenStructures: Array<{
    name: string;
    howToApply: string;
  }>;
}

export interface PackagingResult {
  coverFrameConcepts: Array<{
    visualFraming: string;
    gridSafeHeadline: string;
    colorContrastNote: string;
  }>;
  captionHook: string;
  captionBody: string;
  pinnedComment: string;
  repurposePlays: Array<{
    format: string;
    angleTitle: string;
    hookIdea: string;
  }>;
}

export interface SetRescueResult {
  calmHeadline: string;
  singleActionNow: string;
  exactCameraPlacement: string;
  exactSpokenOrVisualLine: string;
  sixtySecondFallback: string;
  whyThisSavesTheShoot: string;
}

export interface TransitionPlanResult {
  editRhythmTip: string;
  transitions: Array<{
    name: string;
    betweenBeats: string;
    type: string;
    inFrameInstructions: string;
    outFrameInstructions: string;
    resolveEditTip: string;
    soundBridge: string;
  }>;
}

export interface ScriptLearningInsight {
  id: string;
  sourceScriptId?: string;
  title: string;
  outcome: PerformanceOutcome;
  views?: number;
  likes?: number;
  saves?: number;
  shares?: number;
  followersGained?: number;
  retentionRatePercent?: number;
  verdictSummary: string;
  whatWorked: string[];
  whatDidNotWork: string[];
  hookFormulaLearned: string;
  pacingPatternLearned: string;
  ctaAndSaveTrigger: string;
  reusableRulesForAI: string[];
  activeForAI: boolean;
  analyzedAt: string;
  updatedAt: string;
}

export type ShotSizeCode = 'ECU' | 'CU' | 'MCU' | 'MS' | 'WS' | 'OTS' | 'POV' | 'TOP_DOWN';

export type CameraMovementKind =
  | 'Static'
  | 'Push-In'
  | 'Handheld'
  | 'Whip-Pan'
  | 'Slide'
  | 'Orbit';

export type SplitScreenMode = 'none' | 'before-after' | 'raw-vs-graded' | 'top-bottom';

export type LightingMoodTheme =
  | 'darkroom-warm'
  | 'teal-amber'
  | 'high-contrast'
  | 'clean-daylight';

export interface StoryboardFrame {
  id: string;
  beatIndex: number;
  timeSegment: string;
  startSec: number;
  endSec: number;
  section: string;
  shotType: ShotSizeCode;
  cameraMove: CameraMovementKind;
  splitScreenMode: SplitScreenMode;
  splitLeftLabel: string;
  splitRightLabel: string;
  visualCue: string;
  onScreenText: string;
  spokenScript: string;
  lightingNote: string;
  bRollNote: string;
  framingMood: LightingMoodTheme;
  aiImageDataUrl?: string;
}

export type LightingNodeKind =
  | 'key'
  | 'fill'
  | 'rim'
  | 'practical'
  | 'camera'
  | 'subject'
  | 'backdrop'
  | 'prop';

export interface LightingFixtureNode {
  id: string;
  kind: LightingNodeKind;
  label: string;
  x: number; // 0..100 room percent
  y: number; // 0..100 room percent
  rotationDeg: number; // 0..360
  kelvin: number; // 2200..7500
  intensity: number; // 0..100
  beamAngleDeg: number; // 15..120
  lensMm?: number; // camera node only (e.g., 24, 35, 50, 85)
  modifier: string;
  enabled: boolean;
}

export type CanvasItemKind = 'memo' | 'image' | 'cue-card' | 'checklist';

export type StoryboardBeatLane = 'hook' | 'setup' | 'escalation' | 'payoff' | 'unsorted';

export type ConnectorPort = 'top' | 'right' | 'bottom' | 'left' | 'auto';

export type ConnectorLineStyle = 'curved' | 'elbow' | 'dashed';

export interface CanvasChecklistTask {
  id: string;
  text: string;
  done: boolean;
}

export interface CanvasBoardItem {
  id: string;
  kind: CanvasItemKind;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  body: string;
  accentColor: string;
  imageDataUrl?: string;
  linkedSecond?: number;
  zIndex: number;
  lane?: StoryboardBeatLane;
  shotSize?: ShotSizeCode;
  lensMm?: string;
  cameraMove?: CameraMovementKind;
  lightingMood?: string;
  paletteHexes?: string[];
  referenceTags?: string[];
  checklistItems?: CanvasChecklistTask[];
  referencePlateId?: string;
}

export type CanvasDrawTool = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'circle' | 'text';

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasStroke {
  id: string;
  tool: CanvasDrawTool;
  color: string;
  strokeWidth: number;
  points: CanvasPoint[];
  text?: string;
  fromItemId?: string;
  toItemId?: string;
  fromPort?: ConnectorPort;
  toPort?: ConnectorPort;
  arrowLabel?: string;
  lineStyle?: ConnectorLineStyle;
}

export type TimelineCueType = 'shot' | 'text' | 'broll' | 'lighting' | 'audio';

export interface TimelineCuePoint {
  id: string;
  startSec: number;
  endSec: number;
  title: string;
  actionNote: string;
  onScreenText: string;
  cueType: TimelineCueType;
  color: string;
  frameId?: string;
}

export interface ProductionBoard {
  id: string;
  title: string;
  subtitle: string;
  linkedScriptId?: string;
  totalDurationSeconds: number;
  aspectRatio: '9:16';
  lightingPresetName: string;
  frames: StoryboardFrame[];
  lightingNodes: LightingFixtureNode[];
  canvasItems: CanvasBoardItem[];
  drawings: CanvasStroke[];
  timelineCues: TimelineCuePoint[];
  createdAt: string;
  updatedAt: string;
}

export type SceneZoneType =
  | 'exterior'
  | 'entrance'
  | 'lounge'
  | 'cardio'
  | 'free-weights'
  | 'turf'
  | 'machines'
  | 'plate-loaded'
  | 'recovery'
  | 'mezzanine'
  | 'custom';

export interface SceneZone {
  id: string;
  name: string;
  floor: 1 | 2;
  zoneType: SceneZoneType;
  /** 3D floorplan bounds in world meters (Floor 1 Y=0, Floor 2 Y=5.2) */
  bounds: { x: number; z: number; width: number; depth: number };
  lightingProfile: string;
  description: string;
  equipment: string[];
  signatureAngles: string[];
}

export interface SceneLocation {
  id: string;
  name: string;
  subtitle: string;
  floors: number;
  isDefaultGym?: boolean;
  layoutVersion?: number;
  referenceVideoUrl?: string;
  zones: SceneZone[];
  createdAt: string;
  updatedAt: string;
}

export type SceneShotCategory =
  | 'wide'
  | 'close-up'
  | 'detail'
  | 'head-frame'
  | 'light-frame'
  | 'environment'
  | 'transition'
  | 'impossible';

export type SceneVibeId =
  | 'moody-darkroom'
  | 'viral-match-cut'
  | 'clean-commercial'
  | 'gritty-handheld'
  | 'late-night-contrast';

export type WorkoutPresetId =
  | 'push'
  | 'pull'
  | 'legs'
  | 'upper'
  | 'cardio'
  | 'custom';

export interface SceneShot {
  id: string;
  orderIndex: number;
  shotCode: string;
  timecode: string;
  phase: 'Arrival & Environment' | 'Setup & Tension' | 'Peak Effort' | 'Creative Cutaway' | 'Outro & Payoff';
  title: string;
  exerciseOrBeat: string;
  category: SceneShotCategory;
  isImpossibleAngle: boolean;
  zoneId: string;
  floor: 1 | 2;
  /** 3D camera position in world coordinates */
  cameraPos: { x: number; y: number; z: number };
  /** 3D look-at target position in world coordinates */
  targetPos: { x: number; y: number; z: number };
  cameraPlacement: string;
  lensAndSettings: string;
  lightingDirection: string;
  movementAndAction: string;
  foregroundTrick: string;
  soundCue: string;
  soloRigTip: string;
  onScreenText?: string;
  filmed: boolean;
  aiConceptImageDataUrl?: string;
}

export interface ScenePlan {
  id: string;
  title: string;
  subtitle: string;
  locationId: string;
  workoutPreset: WorkoutPresetId;
  exercises: string[];
  vibe: SceneVibeId;
  targetDurationSeconds: number;
  directorNotes: string;
  visualStoryArc: string;
  lightingBlueprint: string;
  shots: SceneShot[];
  createdAt: string;
  updatedAt: string;
}

export interface CreatorOnboardingAnswers {
  niche: string;
  primaryObjective: string;
  primaryGoals: string[];
  followerGoal6Months: string;
  growthTimelineMonths: number;
  weeklyPostCadence: number;
  instagramUrlOrHandle: string;
  websiteUrl: string;
  extraLinks: string[];
  voiceToneTags: string[];
  voiceCadence: string;
  voiceAndAudienceDescription: string;
  biggestBottleneck: string;
  businessType: string;
}

export interface CreatorOnboardingSourceInsight {
  urlOrHandle: string;
  kind: 'instagram' | 'website' | 'youtube' | 'tiktok' | 'link';
  status: 'analyzed' | 'partial' | 'unreachable';
  titleOrHandle: string;
  extractedSummary: string;
  voiceSignals: string[];
}

export interface CreatorAIContext {
  brandName: string;
  handle: string;
  niche: string;
  businessType: string;
  primaryObjective: string;
  primaryGoals: string[];
  targetMilestone: string;
  weeklyPostCadence: number;
  biggestBottleneck: string;
  targetAudience: string;
  coreOffer: string;
  positioningSummary: string;
  voiceSummary: string;
  writingStyle: string;
  speakingStyle: string;
  toneAttributes: string[];
  topPhrases: string[];
  avoidRules: string[];
  contentPillars: string[];
  retentionRule: string;
  ctaPlaybook: string;
  viralHookAngles: string[];
  updatedAt: string;
}

export interface CreatorOnboardingProfile {
  answers: CreatorOnboardingAnswers;
  analyzedSources: CreatorOnboardingSourceInsight[];
  positioningSummary: string;
  sixMonthRoadmapSummary: string;
  retentionRule: string;
  ctaPlaybook: string;
  brandName: string;
  handle: string;
  voiceSummary: string;
  writingStyle: string;
  speakingStyle: string;
  toneAttributes: string[];
  topPhrases: string[];
  avoidRules: string[];
  contentPillars: string[];
  coreOffer: string;
  targetAudience: string;
  viralHookAngles: string[];
  recommendedFirstActions: Array<{
    tab: ResumeActivityRecord['tab'];
    title: string;
    whyItMatters: string;
  }>;
  aiContext?: CreatorAIContext;
  model?: string;
  completedAt?: string;
  skippedAt?: string;
  tourCompletedAt?: string;
  updatedAt: string;
}

export interface StudioTourStep {
  id: string;
  tab: ResumeActivityRecord['tab'];
  targetSelector: string;
  title: string;
  estimatedMinutesLabel: string;
  whatItDoes: string;
  howItGrowsYourChannel: string;
  actionLabel: string;
}


