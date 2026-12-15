import type {
  ProductionFormat,
  RemixedVoiceoverLine,
  VisualBlueprintCritique,
  VisualBlueprintScene,
  VisualBlueprintSummary,
} from './script';

export type BoardThemeMode = 'dark' | 'light';

export type BoardWorkspaceSection =
  | 'canvas'
  | 'videos'
  | 'ig-pulse'
  | 'boards'
  | 'deleted'
  | 'vault'
  | 'prompts'
  | 'studio'
  | 'templates';

export type ContentStudioSubTab = 'studio' | 'my-content' | 'calendar' | 'performance';

export type AiBoardNodeKind =
  | 'link'
  | 'note'
  | 'voice'
  | 'file'
  | 'image'
  | 'mindmap'
  | 'output'
  | 'chat'
  | 'website'
  | 'annotation'
  | 'image-editor'
  | 'creator-profile'
  | 'content-project'
  | 'visual-blueprint';

export type SocialPlatform =
  | 'youtube'
  | 'instagram'
  | 'tiktok'
  | 'linkedin'
  | 'facebook'
  | 'x'
  | 'web'
  | 'other';

export type UrlIngestMode = 'auto' | 'video' | 'meta-ad' | 'landing-page';

export type OutlierScanMode = 'posts' | 'creators' | 'meta-ads';

export type ChatFocusPreset =
  | 'poppy-balanced'
  | 'hook-specialist'
  | 'deep-strategist'
  | 'voice-match';

export type BoardChatToolMode =
  | 'chat'
  | 'deep-research'
  | 'mindmap'
  | 'carousel'
  | 'short-script'
  | 'youtube-script'
  | 'hook-pack'
  | 'vsl-page'
  | 'landing-page'
  | 'presentation'
  | 'static-ad'
  | 'create-image';

export interface BrandSocialLinks {
  instagram: string;
  youtube: string;
  tiktok: string;
  linkedin: string;
  facebook?: string;
  x?: string;
  website: string;
}

export interface BrandCustomDetail {
  id: string;
  label: string;
  value: string;
}

export interface BrandProfile {
  id: string;
  name: string;
  handle: string;
  tagline?: string;
  visualStyle?: string;
  niche: string;
  roleTitle?: string;
  businessSummary?: string;
  writingStyle?: string;
  brandSummary?: string;
  contentPillars?: string[];
  toneChillHype?: number; // 0 (Chill) .. 100 (Hype)
  toneFilteredUnhinged?: number; // 0 (Filtered) .. 100 (Unhinged)
  customDetails?: BrandCustomDetail[];
  connectedWebsites?: string[];
  avatarColor: string;
  isDefault?: boolean;
  socialLinks: BrandSocialLinks;
  voiceSummary: string;
  toneAttributes: string[];
  speakingStyle: string;
  topPhrases: string[];
  targetAudience: string;
  coreOffer: string;
  avoidRules: string[];
  sampleScripts: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatThread {
  id: string;
  title: string;
  messages: AiBoardChatMessage[];
  rollingSummary?: string;
  updatedAt: string;
}

export interface ChatNodeSettings {
  autoSendRecording?: boolean;
  showTranscriptRecording?: boolean;
  fontSize?: 'sm' | 'md' | 'lg' | 'xl';
  messageWidth?: 'compact' | 'balanced' | 'wide' | 'full';
  showThinkingPower?: boolean;
  showTokenMeter?: boolean;
  soundMoreHuman?: boolean;
  watchVideoFrames?: boolean;
}

export interface WebCitation {
  title: string;
  uri: string;
}

export interface AiCustomSkill {
  id: string;
  name: string;
  tagline: string;
  userPrompt: string;
  referenceUrls?: string[];
  scope: 'today' | 'always';
  dateKey?: string;
  researchSummary: string;
  corePrinciples: string[];
  frameworks: Array<{
    title: string;
    steps: string[];
  }>;
  signatureTechniques: string[];
  antiPatterns: string[];
  citations?: WebCitation[];
  createdAt: string;
  updatedAt: string;
}

export type CopilotWorkspaceActionType =
  | 'save_to_vault'
  | 'create_board_card'
  | 'create_board_group'
  | 'create_strategy_board'
  | 'wire_all_board_sources'
  | 'create_idea_note'
  | 'create_script_draft'
  | 'create_studio_post'
  | 'create_board_template'
  | 'create_brand_profile'
  | 'move_or_schedule_item'
  | 'create_carousel_draft'
  | 'schedule_calendar_post'
  | 'run_brainstorm'
  | 'activate_or_train_skill'
  | 'navigate_view';

export interface CopilotWorkspaceAction {
  id: string;
  type: CopilotWorkspaceActionType;
  title: string;
  content?: string;
  platform?: SocialPlatform;
  sourceUrl?: string;
  creatorHandle?: string;
  whyItWorks?: string;
  tags?: string[];
  vaultKind?: VaultItemKind;
  targetView?: string;
  targetSubSection?: string;
  cardKind?: 'note' | 'link' | 'output';
  groupTitle?: string;
  studioChannels?: SocialPlatform[];
  voiceSummary?: string;
  niche?: string;
  sourceItemTitle?: string;
  targetDateKey?: string;
  scheduledDateKey?: string;
  scheduledTime?: string;
  skillName?: string;
  skillPrompt?: string;
}

export interface AiBoardChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolMode?: BoardChatToolMode;
  focusPreset?: ChatFocusPreset;
  connectedSourceCount?: number;
  estimatedTokens?: number;
  imageDataUrl?: string;
  landingPageHtml?: string;
  presentationSlides?: Array<{ title: string; bullets: string[]; speakerNote?: string }>;
  discoveredVideos?: ReferenceVideoItem[];
  citations?: WebCitation[];
  proposedPreferences?: Array<{
    id: string;
    category: 'taboo_word' | 'disliked_format' | 'disliked_style' | 'disliked_archetype' | 'memory_rule';
    value: string;
    displayLabel: string;
    reason?: string;
  }>;
  committedPreferences?: Array<{
    id: string;
    category: 'taboo_word' | 'disliked_format' | 'disliked_style' | 'disliked_archetype' | 'memory_rule';
    value: string;
    displayLabel: string;
    reason?: string;
  }>;
  preferenceCardState?: 'pending' | 'saved' | 'dismissed' | 'undone';
  rating?: number; // 1..5
  createdAt: string;
}

export interface CopilotSelectedContext {
  kind:
    | 'board'
    | 'board-card'
    | 'board-group'
    | 'video'
    | 'script'
    | 'carousel'
    | 'calendar-task'
    | 'note'
    | 'visual-blueprint'
    | 'section';
  id?: string;
  title: string;
  subtitle?: string;
  snippet?: string;
  platform?: string;
  sourceUrl?: string;
}

export interface AnnotationStyle {
  fontSize: number;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  textColor?: string;
  bgColor?: string;
}

export interface ImageEditorConfig {
  aspectRatio: 'auto' | '1:1' | '16:9' | '4:3' | '9:16' | '4:5';
  batchCount: number; // 1..4
  quality: 'low' | 'medium' | 'high';
  prompt: string;
  referenceImageDataUrl?: string;
  referenceImages?: string[];
  variants?: Array<{ id: string; title: string; imageDataUrl: string; summary: string }>;
  history?: Array<{
    id: string;
    prompt: string;
    createdAt: string;
    variants: Array<{ id: string; title: string; imageDataUrl: string; summary: string }>;
  }>;
}

export interface CreatorProfilePost {
  id: string;
  title: string;
  viewsLabel: string;
  likesLabel: string;
  outlierMultiplier: string;
  isOutlier: boolean;
  publishedLabel: string;
  sourceUrl?: string;
  thumbnailUrl?: string;
}

export interface CreatorProfileData {
  handle: string;
  displayName: string;
  platform: SocialPlatform;
  followersLabel: string;
  postsCountLabel: string;
  mode: 'latest-outliers' | 'outliers-only' | 'latest-only';
  limit: number;
  lastSyncedLabel: string;
  lastSyncedAt?: string;
  autoRefreshDaily: boolean;
  posts: CreatorProfilePost[];
}

export interface ReadyProjectItem {
  id: string;
  timecode: string;
  label: string;
  cameraFraming?: string;
  actionLighting?: string;
  visual?: string;
  spokenOrVoiceover?: string;
  onScreenText?: string;
  audioCue?: string;
  notes?: string;
}

export interface ReadyProjectPayload {
  hasValidDeliverable: boolean;
  rejectionReason?: string;
  title: string;
  productionFormat: ProductionFormat;
  platforms: SocialPlatform[];
  summaryLine: string;
  audioDirection: string;
  totalDurationSec?: number;
  cameraGearUsed?: string;
  items: ReadyProjectItem[];
  captionOrNotes?: string;
}

export interface ContentProjectData {
  title: string;
  postText: string;
  status: 'draft' | 'ready' | 'scheduled' | 'published' | 'archived';
  targetChannels: SocialPlatform[];
  scheduledAt?: string;
  mediaPreviewUrl?: string;
  mediaKind?: 'image' | 'video' | 'script';
  productionFormat?: ProductionFormat;
  audioDirection?: string;
  summaryLine?: string;
  sourceChatNodeId?: string;
  readyProject?: ReadyProjectPayload;
  views?: number;
  likes?: number;
  comments?: number;
  saves?: number;
}

export interface AiBoardCardAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'audio' | 'image' | 'video' | 'document';
  sizeBytes: number;
  /** IndexedDB key in local media store so audio/music/video stays lightweight outside Firestore 1MB doc limits */
  localMediaId?: string;
  /** Compact thumbnail/preview data URL for lightweight inline preview (<64KB) */
  previewDataUrl?: string;
  /** AI vibe/summary or lyrics/key-points extracted on upload */
  aiSummary?: string;
  createdAt: string;
}

export interface VisualBlueprintBoardData {
  sourceAnalysisId: string;
  videoTitle: string;
  blueprintSummary: VisualBlueprintSummary;
  critique?: VisualBlueprintCritique;
  scenes: VisualBlueprintScene[];
  remixedConcept?: string;
  remixedVoiceover?: RemixedVoiceoverLine[];
  importedAtIso: string;
}

export interface AiBoardNode {
  id: string;
  kind: AiBoardNodeKind;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  accentColor: string;
  collapsed?: boolean;
  brandTagId?: string;
  /** Primary text body, transcript, extracted summary, or generated output */
  content: string;
  /** Attached music/audio, image, video, or reference files inside this card or memo */
  attachments?: AiBoardCardAttachment[];
  /** Optional URL for link / video / website cards */
  sourceUrl?: string;
  platform?: SocialPlatform;
  /** Extracted viral hook lines or bullet points */
  highlights?: string[];
  /** Optional image data URL or SVG concept graphic */
  imageDataUrl?: string;
  /** Optional HTTPS video thumbnail / poster URL */
  thumbnailUrl?: string;
  /** Optional direct playable video URL (e.g. proxied Instagram MP4 stream) */
  videoUrl?: string;
  /** Optional IndexedDB key for heavily compressed locally uploaded video/media */
  localMediaId?: string;
  /** Optional human-readable compression badge (e.g. "28.4 MB → 1.6 MB (94.4% smaller)") */
  compressionLabel?: string;
  /** Optional chronological video keyframes (compressed JPEGs) for quick visual inspection & AI Vision */
  videoKeyframes?: string[];
  /** Voice note duration in seconds */
  durationSeconds?: number;
  /** File metadata for PDF / TXT / MD / Audio attachments */
  fileName?: string;
  /** Mindmap branch category or level */
  mindmapLevel?: 0 | 1 | 2;
  /** Optional output format hint for output cards */
  outputFormat?:
    | 'short-script'
    | 'youtube-script'
    | 'carousel'
    | 'hooks'
    | 'vsl-page'
    | 'landing-page'
    | 'presentation'
    | 'static-ad'
    | 'newsletter'
    | 'concept';
  /** Frameless canvas annotation typography config */
  annotationStyle?: AnnotationStyle;
  /** Image editor node config */
  imageEditorConfig?: ImageEditorConfig;
  /** Creator profile monitoring data */
  creatorProfileData?: CreatorProfileData;
  /** Content project node data */
  contentProjectData?: ContentProjectData;
  /** Scene-by-scene visual blueprint card data */
  visualBlueprintData?: VisualBlueprintBoardData;
  /** Format-native inspiration analysis result for adapted Reference Reels */
  referenceAnalysis?: import('../utils/creatorNervousSystem').InspirationAnalysisResult;
  /** Live analysis status for Inspiration Reference Reel cards */
  analysisStatus?: 'analyzing' | 'ready' | 'error';
  /** Website scrape metadata */
  scrapedAtLabel?: string;
  scrapedDomain?: string;
  /** Embedded chat properties when kind === 'chat' */
  chatMessages?: AiBoardChatMessage[];
  chatThreads?: ChatThread[];
  activeChatThreadId?: string;
  chatRollingSummary?: string;
  chatSettings?: ChatNodeSettings;
  chatFocusPreset?: ChatFocusPreset;
  chatProductionFormat?: ProductionFormat | 'auto';
  chatBrandId?: string | null;
  chatSkillId?: string | null;
  /** Creation / update timestamps */
  createdAt: string;
  updatedAt: string;
}

export interface AiBoardGroup {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  collapsed?: boolean;
  brandId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  accentColor: string;
  createdAt: string;
}

export interface AiBoardEdge {
  id: string;
  sourceId: string;
  sourceType: 'node' | 'group';
  targetId: string;
  label?: string;
  isPaused?: boolean;
}

export interface BoardVersionSnapshot {
  id: string;
  versionNumber: number;
  authorName: string;
  summary: string;
  nodeCount: number;
  groupCount: number;
  edgeCount: number;
  createdAt: string;
  nodes: AiBoardNode[];
  groups: AiBoardGroup[];
  edges: AiBoardEdge[];
}

export interface AiBoardFolder {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface AiBoard {
  id: string;
  title: string;
  description: string;
  brandId: string;
  folderId?: string;
  templateId?: string;
  nodes: AiBoardNode[];
  groups: AiBoardGroup[];
  edges: AiBoardEdge[];
  notes?: string;
  versionHistory?: BoardVersionSnapshot[];
  shareMode?: 'private' | 'public-view' | 'public-comment';
  shareSlug?: string;
  deletedAt?: string;
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  starred?: boolean;
  pinned?: boolean;
  archived?: boolean;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GuidedNextStepSuggestion {
  stepKey: string;
  stepNumber: number;
  icon: string;
  groupTitle: string;
  groupSubtitle: string;
  accentColor: string;
  rationale: string;
  starterCards: Array<{
    title: string;
    content: string;
    highlights?: string[];
  }>;
}

export type VaultItemKind = 'video' | 'hook' | 'script' | 'creator' | 'carousel' | 'note' | 'group';

export interface VaultItem {
  id: string;
  brandId: string;
  kind: VaultItemKind;
  title: string;
  platform: SocialPlatform;
  sourceUrl?: string;
  creatorHandle?: string;
  content: string;
  whyItWorks: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type TemplateCategory =
  | 'Creator Signature'
  | 'IG Reels / TikTok'
  | 'YouTube'
  | 'Carousels'
  | 'Ads & Hooks'
  | 'Newsletters & VSLs'
  | 'Marketing'
  | 'Copywriting'
  | 'Sales'
  | 'Visuals'
  | 'Power Users';

export interface BoardTemplate {
  id: string;
  title: string;
  category: TemplateCategory;
  formatLabel: string;
  description: string;
  starterPrompt: string;
  groupNames: [string, string];
  sampleCardTitle: string;
  sampleCardContent: string;
  toolMode: BoardChatToolMode;
  tags?: string[];
  authorName?: string;
  usageCountLabel?: string;
  isOfficial?: boolean;
}

export interface SlashPromptItem {
  id: string;
  command: string;
  label: string;
  category?: string;
  description: string;
  promptText: string;
  toolMode: BoardChatToolMode;
  pinned?: boolean;
  isCustom?: boolean;
  usageCountLabel?: string;
  authorHandle?: string;
  createdAt?: string;
}

export interface ReferenceShotFrame {
  timestamp: string;
  shotType: string;
  visualDescription: string;
  onScreenText: string;
  lightingCue?: string;
  colorMood?: string;
}

export interface ReferenceVideoItem {
  id: string;
  brandId: string;
  title: string;
  creatorHandle: string;
  platform: SocialPlatform;
  sourceUrl?: string;
  /** Optional inline 9:16 playable video URL so Instagram Reels and TikToks play inline while preserving their native platform & sourceUrl */
  previewVideoUrl?: string;
  thumbnailUrl?: string;
  durationLabel?: string;
  viewsLabel?: string;
  outlierMultiplier?: string;
  niche: string;
  formatStyle: string;
  openingHook: string;
  visualFormula: string;
  whyItTrends: string;
  voiceFitReason: string;
  remakeBlueprint: string;
  shotFrames?: ReferenceShotFrame[];
  tags: string[];
  origin: 'curated' | 'ai-scout' | 'saved';
  createdAt: string;
}

export interface MetaAdLibraryItem {
  id: string;
  brandName: string;
  pageHandle: string;
  platform: 'facebook' | 'instagram';
  headline: string;
  primaryText: string;
  ctaLabel: string;
  format: 'Video Ad' | 'Static Image' | 'Carousel Ad';
  activeDays: number;
  hookAngle: string;
  whyItConverts: string;
  landingUrl?: string;
}

export type PackagingPlatformId = 'instagram' | 'tiktok' | 'youtube' | 'linkedin' | 'x';

export interface PlatformPackFields {
  coverTitle: string;
  caption: string;
  pinnedComment: string;
  hashtags: string;
}

export interface StudioPostProject {
  id: string;
  brandId: string;
  boardId?: string;
  title: string;
  postText: string;
  status: 'draft' | 'ready' | 'scheduled' | 'published' | 'archived';
  targetChannels: SocialPlatform[];
  scheduledDateKey?: string;
  scheduledTime?: string;
  mediaUrl?: string;
  mediaKind?: 'image' | 'video' | 'script';
  /** Structured Platform Packaging Desk fields (backward-compatible) */
  coverTitle?: string;
  pinnedComment?: string;
  hashtags?: string[];
  primaryPlatform?: PackagingPlatformId;
  platformPacks?: Partial<Record<PackagingPlatformId, PlatformPackFields>>;
  sourceLabel?: string;
  views?: number;
  likes?: number;
  comments?: number;
  saves?: number;
  createdAt: string;
  updatedAt: string;
}

export interface MomentumTaskProgress {
  id: string;
  label: string;
  rewardLabel: string;
  completed: boolean;
  actionSection?: BoardWorkspaceSection;
}

export interface MindmapStructure {
  centerTopic: string;
  branches: Array<{
    category: string;
    title: string;
    bullets: string[];
  }>;
}

export interface OutlierResult {
  id: string;
  title: string;
  creator: string;
  platform: SocialPlatform;
  hook: string;
  whyItBrokeOut: string;
  estimatedMultiplier: string;
  adaptationForBrand: string;
  sourceUrl?: string;
}

export interface RepurposePack {
  sourceTitle: string;
  reelsScripts: Array<{
    title: string;
    hook: string;
    body: string;
    cta: string;
    visualDirection: string;
  }>;
  carouselOutline: {
    title: string;
    slides: Array<{
      slideNumber: number;
      headline: string;
      body: string;
    }>;
  };
  newsletterEmail: {
    subject: string;
    previewText: string;
    body: string;
  };
  hookVariations: string[];
}

export interface ConnectedSourceSummary {
  id: string;
  title: string;
  kind: AiBoardNodeKind;
  via: 'direct' | 'group' | 'mention';
  viaLabel?: string;
  contentPreview: string;
}
