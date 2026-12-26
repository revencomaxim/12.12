import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'rolldown/experimental';

export const SPRINT1_LOCALIZED_FILES: readonly string[] = [
  'src/components/LanguageSwitcher.tsx',
  'src/PublicAppRouter.tsx',
  'src/components/landing/LandingPage.tsx',
  'src/components/landing/FeatureSplitCarousel.tsx',
  'src/components/landing/HeroFormatPreview.tsx',
  'src/components/landing/ChatGptVsDnaDiff.tsx',
  'src/components/landing/CreditOutputCalculator.tsx',
  'src/components/landing/AuthModal.tsx',
  'src/components/AuthLandingView.tsx',
  'src/components/legal/PublicLegalLayout.tsx',
  'src/components/legal/ImpressumPage.tsx',
  'src/components/legal/PrivacyPolicyPage.tsx',
  'src/components/legal/TermsOfServicePage.tsx',
  'src/components/legal/WithdrawalPage.tsx',
  'src/components/OnboardingBrandGuidedFlow.tsx',
  'src/components/OnboardingExperience.tsx',
  'src/components/OnboardingWinnerStudio.tsx',
];

export const SPRINT2_LOCALIZED_FILES: readonly string[] = [
  'src/components/layout/WorkspaceShell.tsx',
  'src/components/layout/PersonalHelperPill.tsx',
  'src/components/layout/WorkspaceTopStrip.tsx',
  'src/components/layout/FloatingNavDock.tsx',
  'src/components/layout/MobileCommandHub.tsx',
  'src/components/layout/WorkspaceTooltipGuide.tsx',
  'src/components/TodaysFocusBar.tsx',
  'src/components/InteractiveStudioTour.tsx',
  'src/components/CreativeDirectorCompass.tsx',
  'src/components/HomeDashboardView.tsx',
  'src/components/StrategyBoardAgentPanel.tsx',
  'src/components/AgentActionReceiptsCard.tsx',
  'src/components/AgentMentionPopover.tsx',
  'src/components/LinkedContextTray.tsx',
  'src/components/LinkToAgentButton.tsx',
  'src/components/VoiceDnaSettingsTab.tsx',
  'src/components/ProfileVoiceDnaView.tsx',
  'src/components/StudioSettingsModal.tsx',
];

export const SPRINT3_LOCALIZED_FILES: readonly string[] = [
  'src/components/ScriptStudioView.tsx',
  'src/components/ScriptStudioDesktopCanvas.tsx',
  'src/components/ScriptStudioDesktopInspector.tsx',
  'src/components/ScriptBriefInterviewModal.tsx',
  'src/components/ScriptBriefCopilotPanel.tsx',
  'src/components/BriefHookBankPickerModal.tsx',
  'src/components/ScriptPreFlightDrawer.tsx',
  'src/components/FilmingModeModal.tsx',
  'src/components/OnSetChecklistModal.tsx',
  'src/components/BeatTimelineBar.tsx',
  'src/components/ScriptRoughCutEditor.tsx',
  'src/components/VideoEditorWorkspaceView.tsx',
  'src/components/ReelToScriptExpressModal.tsx',
  'src/components/ScriptAiPlaybookModal.tsx',
  'src/components/ScriptLearningAnalyzerSection.tsx',
  'src/components/ScriptReviewShareModal.tsx',
  'src/components/ViralHookAdaptationBar.tsx',
  'src/components/GravityEditPromptCard.tsx',
  'src/components/InstagramCaptionToolbar.tsx',
  'src/components/DirectorPulseBar.tsx',
  'src/components/GenerationStepProgress.tsx',
  'src/components/VoiceDictationButton.tsx',
  'src/components/PerformanceLogCard.tsx',
  'src/components/PostPublishCheckinModal.tsx',
  'src/components/CreateProjectLaunchpad.tsx',
  'src/components/StudioNewProjectPicker.tsx',
  'src/components/MatchedSfxPackBar.tsx',
  'src/components/AttachedVisualNotesStrip.tsx',
  'src/components/ClientReviewModeView.tsx',
  'src/components/VideoTaxonomySelectorBar.tsx',
  'src/components/ProvenBlueprintsGallery.tsx',
  'src/components/LiveVoicePanel.tsx',
];

export const SPRINT4_LOCALIZED_FILES: readonly string[] = [
  // Explore / VideoRadar, Tracked Channels, Library, Vault, Ideas, Sounds & Content Plan (30 files)
  'src/components/ReelsResearchFeedView.tsx',
  'src/components/VideoRadarCard.tsx',
  'src/components/VideoRadarFiltersSheet.tsx',
  'src/components/ReelNativePlayerModal.tsx',
  'src/components/ReelDownloadMenu.tsx',
  'src/components/ReelContextAttachModal.tsx',
  'src/components/FeedMemoryDrawer.tsx',
  'src/components/OutlierWinnerBanner.tsx',
  'src/components/MinimizedVideoDetailsHost.tsx',
  'src/components/TrackedChannelsIntelligenceView.tsx',
  'src/components/ChannelPerformanceView.tsx',
  'src/components/LibraryProjectsHistoryView.tsx',
  'src/components/SavedVaultHooksView.tsx',
  'src/components/VaultHookBankView.tsx',
  'src/components/VaultSubnavBar.tsx',
  'src/components/ReferenceVaultView.tsx',
  'src/components/IdeaNotesView.tsx',
  'src/components/QuickNoteTemplatesBar.tsx',
  'src/components/QuickNoteCaptureModal.tsx',
  'src/components/ImageNoteCaptureModal.tsx',
  'src/components/ReminderBanner.tsx',
  'src/components/SoundsLibraryView.tsx',
  'src/components/SoundScrubber.tsx',
  'src/components/SfxVaultView.tsx',
  'src/components/SoundLabView.tsx',
  'src/components/WeeklyContentPlannerView.tsx',
  'src/components/ScheduleFocusView.tsx',
  'src/components/ProductionCalendarDashboard.tsx',
  'src/components/CalendarPatternPlaybookBar.tsx',
  'src/components/PipelineBoardSection.tsx',
  // AI Board & Board Copilot Drawer (20 files)
  'src/components/AiBoardCanvas.tsx',
  'src/components/AiBoardCopilotDrawer.tsx',
  'src/components/AiBoardChatNode.tsx',
  'src/components/AiBoardWorkspaceView.tsx',
  'src/components/AiBoardLibraryDock.tsx',
  'src/components/AiBoardMobileView.tsx',
  'src/components/BoardImportModal.tsx',
  'src/components/AiBoardFoldersWheel.tsx',
  'src/components/AiBoardVaultView.tsx',
  'src/components/AiBoardVideoDatabaseView.tsx',
  'src/components/AiBoardTemplatesView.tsx',
  'src/components/AiBoardPromptsView.tsx',
  'src/components/AiBoardContentStudioView.tsx',
  'src/components/AiBoardBrandsView.tsx',
  'src/components/BrainstormBriefCard.tsx',
  'src/components/StructuredAiMessage.tsx',
  'src/components/AgentDiscoveryPanels.tsx',
  'src/components/AgentModals.tsx',
  'src/components/BrainPreferenceConfirmCard.tsx',
  'src/components/CategorizedMentionMenu.tsx',
];

export const SPRINT5_LOCALIZED_FILES: readonly string[] = [
  // Visual Studio, Scenes, Storyboards, Director, Video Analyzer & Carousels (45 files -> visual namespace)
  'src/components/visual-studio/VisualStoryStudioView.tsx',
  'src/components/visual-studio/VisualStudioInspector.tsx',
  'src/components/visual-studio/VisualStageCompositionBar.tsx',
  'src/components/CarouselStudioView.tsx',
  'src/components/PhotoCarouselDesigner.tsx',
  'src/components/CarouselTypographyDockPanels.tsx',
  'src/components/CarouselMediaDockPanels.tsx',
  'src/components/CarouselStyleVaultModal.tsx',
  'src/components/CarouselIgPreviewModal.tsx',
  'src/components/CarouselHookVariantsModal.tsx',
  'src/components/CarouselSlidesDockPanel.tsx',
  'src/components/CarouselSnapshotsModal.tsx',
  'src/components/CarouselSlideFlowReorder.tsx',
  'src/components/CarouselDeckReadinessBar.tsx',
  'src/components/CarouselDisplacementOverlayLayer.tsx',
  'src/components/DisplacementPresetThumbnail.tsx',
  'src/components/SlideLayoutLibraryPanel.tsx',
  'src/components/EffectsIntensityPanel.tsx',
  'src/components/ColorDnaLutPanel.tsx',
  'src/components/ImageToolsToolbar.tsx',
  'src/components/QuickIgStoriesModal.tsx',
  'src/components/StoryboardStudioView.tsx',
  'src/components/StoryboardDockPanels.tsx',
  'src/components/StoryboardSequenceGrid.tsx',
  'src/components/StoryStudioFrameCard.tsx',
  'src/components/StoryboardFrameSlot.tsx',
  'src/components/StoryboardFrameLightbox.tsx',
  'src/components/StoryboardTimelineBar.tsx',
  'src/components/StoryboardFrameVisual.tsx',
  'src/components/SceneDirectorView.tsx',
  'src/components/SceneDirectorDockPanels.tsx',
  'src/components/SceneShotFramingVisual.tsx',
  'src/components/ShotDeckReferenceDrawer.tsx',
  'src/components/AIDirectorView.tsx',
  'src/components/DirectorProToolkit.tsx',
  'src/components/LightingFloorplanCanvas.tsx',
  'src/components/LocationScannerModal.tsx',
  'src/components/GymMonochrome3DMap.tsx',
  'src/components/ProductionFreeformCanvas.tsx',
  'src/components/VisualBlueprintPanel.tsx',
  'src/components/VideoAnalyzerView.tsx',
  'src/components/VideoAnalyzerDockPanels.tsx',
  'src/components/DynamicTimelineTabsPanel.tsx',
  'src/components/CreatorVisualKitPreview.tsx',
  'src/components/BlueprintInteractiveModal.tsx',
  // Residual App Shell, Shared Modals/Toasts, Billing, Channel Pulse, Brainstorm, IG DM & Admin (41 files -> workspace namespace)
  'src/App.tsx',
  'src/contexts/BillingWalletContext.tsx',
  'src/components/ErrorBoundary.tsx',
  'src/components/ConfirmDialog.tsx',
  'src/components/LinkedAssetToast.tsx',
  'src/components/QuickJumpModal.tsx',
  'src/components/CircularAnalyzingBadge.tsx',
  'src/components/StudioBottomDock.tsx',
  'src/components/HeaderCreditPill.tsx',
  'src/components/UpgradeOrTopUpSheet.tsx',
  'src/components/WorkspaceUsageCard.tsx',
  'src/components/WorkspacePlanUsageView.tsx',
  'src/components/SystemStatusView.tsx',
  'src/components/layout/MobileQuickCreateSheet.tsx',
  'src/components/layout/MobileSheet.tsx',
  'src/components/onboarding/DnaTransitionBridge.tsx',
  'src/components/CreatorDnaQuickStartStrip.tsx',
  'src/components/StrategyBoardHomeView.tsx',
  'src/components/ChannelPulseBlueprintCard.tsx',
  'src/components/DailyInstagramPulsePanel.tsx',
  'src/components/DesktopChannelPulseHub.tsx',
  'src/components/PerformancePlaybookHubView.tsx',
  'src/components/HeartLoopPanel.tsx',
  'src/components/BrainstormView.tsx',
  'src/components/BrainstormToolkitPanel.tsx',
  'src/components/GoogleDocsView.tsx',
  'src/components/AgentHistoryNotesModal.tsx',
  'src/components/AiSkillTrainerModal.tsx',
  'src/components/DmGrowthAutomationPanel.tsx',
  'src/components/DmHooksLibraryPanel.tsx',
  'src/components/InstagramDmBotSettingsPanel.tsx',
  'src/components/InstagramDmInboxView.tsx',
  'src/components/AdminAiLearningLab.tsx',
  'src/components/AdminBillingTelemetryCard.tsx',
  'src/components/AdminSfxImporterModal.tsx',
  'src/components/AdminVaultGrowthCard.tsx',
  'src/components/ActiveReminderClock.tsx',
  'src/components/AutoResizeTextarea.tsx',
  'src/components/GoogleSignInButton.tsx',
  'src/components/ObsidianSelect.tsx',
  'src/components/OverlayPortal.tsx',
];

export const ALL_LOCALIZED_FILES: readonly string[] = [
  ...SPRINT1_LOCALIZED_FILES,
  ...SPRINT2_LOCALIZED_FILES,
  ...SPRINT3_LOCALIZED_FILES,
  ...SPRINT4_LOCALIZED_FILES,
  ...SPRINT5_LOCALIZED_FILES,
];

const TARGET_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'ariaLabel', 'alt']);
const IGNORED_TAGS = new Set(['code', 'pre', 'style', 'script']);

export const NON_UI_INFRA_TSX_FILES = new Set([
  'src/main.tsx',
  'src/i18n/LanguageContext.tsx',
]);

/**
 * Proper nouns, product names, platform names, and non-translatable UI tokens
 * allowed to appear directly in JSX text or attributes.
 */
const ALLOWED_EXACT_TOKENS = new Set([
  'YouTu',
  'Max',
  'YouTuMax',
  'YM',
  'Instagram',
  'YouTube',
  'TikTok',
  'Stripe',
  'Supabase',
  'Railway',
  'Cloudflare R2',
  'ScrapeCreators',
  'Google',
  'Apple Pay',
  'Link',
  'PayPal',
  'Safari',
  'Chrome',
  'ChatGPT',
  'VideoRadar',
  'EUR',
  'UTC',
  'MP4',
  'EN',
  'DE',
  'RO',
  'ES',
  'FR',
  'IT',
  'PT',
  'RU',
]);

export interface I18nLeakFinding {
  file: string;
  line: number;
  column: number;
  kind: 'jsx-text' | 'jsx-attr';
  attrName?: string;
  text: string;
}

interface EstreeNode {
  type?: string;
  start?: number;
  end?: number;
  [key: string]: unknown;
}

function normalizeWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isAllowedNonTranslatableText(raw: string): boolean {
  const clean = normalizeWhitespace(raw);
  if (!clean) return true;
  if (ALLOWED_EXACT_TOKENS.has(clean)) return true;

  // Strip punctuation, arrows, bullets, numbers, currency symbols, and units (e.g. "01 ·", "€0", "123456", "••••••••")
  const lettersOnly = clean.replace(/[^\p{L}]+/gu, ' ').trim();
  if (!lettersOnly) return true;

  // Single-letter abbreviations/symbols (e.g. "x", "s", "K", "M")
  if (lettersOnly.length <= 1) return true;

  // URLs or email addresses
  if (/^(?:https?:\/\/|mailto:|www\.|@)/i.test(clean)) return true;

  // Pure compact numeric metrics / codes like "0cr", "30s", "9:16", "100MB", "18.4x"
  if (/^[\d.,+\-:/×x%€$£¥\s·•—–()]+(?:cr|s|ms|mo|yr|k|m|mb|kb|px|x|fps)?$/i.test(clean)) {
    return true;
  }

  // Exact match of brand/platform compounds separated by punctuation (e.g., "YouTuMax · Instagram")
  const parts = clean
    .split(/[·•—–/|,()]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 0 && parts.every((p) => ALLOWED_EXACT_TOKENS.has(p))) {
    return true;
  }

  return false;
}

function buildLineStarts(sourceText: string): number[] {
  const starts = [0];
  for (let i = 0; i < sourceText.length; i += 1) {
    if (sourceText.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function offsetToLineColumn(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx] + 1,
  };
}

function isAriaHiddenTrue(openingElement: EstreeNode): boolean {
  const attrs = openingElement.attributes;
  if (!Array.isArray(attrs)) return false;
  for (const attr of attrs) {
    const a = attr as EstreeNode;
    if (a?.type !== 'JSXAttribute') continue;
    const nameNode = a.name as EstreeNode | undefined;
    if (nameNode?.type === 'JSXIdentifier' && nameNode.name === 'aria-hidden') {
      const val = a.value as EstreeNode | null | undefined;
      if (!val) return true;
      if (val.type === 'Literal' && (val.value === 'true' || val.value === true)) return true;
      if (val.type === 'JSXExpressionContainer') {
        const expr = val.expression as EstreeNode | undefined;
        if (expr?.type === 'Literal' && (expr.value === true || expr.value === 'true')) {
          return true;
        }
      }
    }
  }
  return false;
}

function extractStaticStringFromJsxAttrValue(valueNode: EstreeNode | null | undefined): string | null {
  if (!valueNode) return null;
  if (valueNode.type === 'Literal' && typeof valueNode.value === 'string') {
    return valueNode.value;
  }
  if (valueNode.type === 'JSXExpressionContainer') {
    const expr = valueNode.expression as EstreeNode | undefined;
    if (!expr) return null;
    if (expr.type === 'Literal' && typeof expr.value === 'string') {
      return expr.value;
    }
    if (
      expr.type === 'TemplateLiteral' &&
      Array.isArray(expr.expressions) &&
      expr.expressions.length === 0 &&
      Array.isArray(expr.quasis) &&
      expr.quasis.length === 1
    ) {
      const quasi = expr.quasis[0] as { value?: { cooked?: string; raw?: string } };
      return quasi.value?.cooked ?? quasi.value?.raw ?? null;
    }
  }
  return null;
}

export function scanFileSourceForI18nLeaks(
  relativeFilePath: string,
  sourceText: string
): I18nLeakFinding[] {
  const parsed = parseSync(relativeFilePath, sourceText);
  const lineStarts = buildLineStarts(sourceText);
  const findings: I18nLeakFinding[] = [];

  const visit = (node: unknown, inDecorativeOrCode: boolean): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item, inDecorativeOrCode);
      }
      return;
    }

    const n = node as EstreeNode;
    let nextDecorativeOrCode = inDecorativeOrCode;

    if (n.type === 'JSXElement') {
      const opening = n.openingElement as EstreeNode | undefined;
      if (opening) {
        const nameNode = opening.name as EstreeNode | undefined;
        const tagName = nameNode?.type === 'JSXIdentifier' ? String(nameNode.name || '') : '';
        if (IGNORED_TAGS.has(tagName) || isAriaHiddenTrue(opening)) {
          nextDecorativeOrCode = true;
        }
      }
    } else if (n.type === 'JSXText') {
      if (!inDecorativeOrCode && typeof n.value === 'string') {
        const text = normalizeWhitespace(n.value);
        if (!isAllowedNonTranslatableText(text)) {
          const pos = offsetToLineColumn(lineStarts, typeof n.start === 'number' ? n.start : 0);
          findings.push({
            file: relativeFilePath,
            line: pos.line,
            column: pos.column,
            kind: 'jsx-text',
            text,
          });
        }
      }
      return;
    } else if (n.type === 'JSXAttribute') {
      const nameNode = n.name as EstreeNode | undefined;
      const attrName = nameNode?.type === 'JSXIdentifier' ? String(nameNode.name || '') : '';
      if (TARGET_ATTRS.has(attrName)) {
        const valNode = n.value as EstreeNode | null | undefined;
        const literalValue = extractStaticStringFromJsxAttrValue(valNode);
        if (literalValue !== null && !isAllowedNonTranslatableText(literalValue)) {
          const offset =
            typeof valNode?.start === 'number'
              ? valNode.start
              : typeof n.start === 'number'
                ? n.start
                : 0;
          const pos = offsetToLineColumn(lineStarts, offset);
          findings.push({
            file: relativeFilePath,
            line: pos.line,
            column: pos.column,
            kind: 'jsx-attr',
            attrName,
            text: normalizeWhitespace(literalValue),
          });
        }
      }
    }

    for (const [key, child] of Object.entries(n)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
      if (child && typeof child === 'object') {
        visit(child, nextDecorativeOrCode);
      }
    }
  };

  visit(parsed.program, false);
  return findings;
}

export function discoverAllUiTsxFiles(rootDir: string): string[] {
  const srcDir = path.resolve(rootDir, 'src');
  const results: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx')) {
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (!NON_UI_INFRA_TSX_FILES.has(rel)) {
          results.push(rel);
        }
      }
    }
  };
  walk(srcDir);
  return results.sort();
}

export interface MissingTranslationKeyFinding {
  file: string;
  key: string;
}

export interface TsUiTemplateLeakFinding {
  file: string;
  line: number;
  snippet: string;
}

const DIRECT_STARTER_ARRAY_MAP_RE =
  /\b([A-Z0-9_]*(?:STARTER|QUICK_PROMPT|SUGGESTION|FOLLOW_UP|PROMPT_CHIP|STARTER_CHIP|REDO_PRESET|REWRITE_PRESET|RESCUE_PRESET)[A-Z0-9_]*)\.map\s*\(/;

const STARTER_ARRAY_LITERAL_LEAK_RE =
  /\b(?:Give me 5 ideas in my niche|Break down why this Reel went viral|Help me write a real proof detail|Critique honestly — why might this fail)\b/;

/**
 * Guards against unlocalized UI starter/prompt/suggestion/preset arrays being mapped directly
 * into JSX without routing through `t(...)` / `tUi(...)` / `translateFromActiveLanguage(...)`.
 */
export function scanStarterArrayLeaks(rootDir: string, files: readonly string[]): TsUiTemplateLeakFinding[] {
  const findings: TsUiTemplateLeakFinding[] = [];
  for (const rel of files) {
    if (rel.startsWith('src/components/landing/')) continue;
    const abs = path.resolve(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const mapMatch = DIRECT_STARTER_ARRAY_MAP_RE.exec(line);
      if (mapMatch) {
        const block = lines.slice(i, Math.min(lines.length, i + 26)).join('\n');
        const hasLocalizationCall =
          /\b(?:t|tUi|appT|tVis|tWs|tNav|translateFromActiveLanguage|localized)\s*\(/.test(block) ||
          /localized[A-Z]/.test(block);
        if (!hasLocalizationCall) {
          findings.push({
            file: rel,
            line: i + 1,
            snippet: `Unlocalized ${mapMatch[1]}.map(...) rendered without t()/tUi()`,
          });
        }
      }
      if (STARTER_ARRAY_LITERAL_LEAK_RE.test(line)) {
        const windowBlock = lines.slice(Math.max(0, i - 10), Math.min(lines.length, i + 25)).join('\n');
        const isMappedDirectly = /\.map\(/.test(windowBlock) && !/STARTER_KEYS/.test(windowBlock);
        if (isMappedDirectly) {
          findings.push({
            file: rel,
            line: i + 1,
            snippet: line.trim().slice(0, 120),
          });
        }
      }
    }
  }
  return findings;
}

const TS_UI_TEMPLATE_LEAK_PATTERNS: readonly RegExp[] = [
  /`[^`]*\$\{[^}]*(?:p1|p2|p3|niche|Niche|pillar|Pillar)[^}]*\}[^`]*(?:mistake to stop making|breakdown|honest truth|steps I use|rules I never break|advice fails|for 7 straight days|sequence in natural light|detail montage|walk-through|beat waiting|routine changed|workflow in under|ruining your results|Shifts That Save Hours|fresh Reels for|unseen Reels found)[^`]*`/i,
  /`[^`]*(?:1 |My 3-step |The honest truth about |Stop this |Why common |I tested |30 days of changing |My biggest |What I got wrong about |Why I almost quit |Adapt "|Three )\$\{[^}]*(?:p1|p2|p3|niche|Niche|pillar|Pillar|cleanNicheSegment)[^}]*\}[^`]*`/i,
  /'General Trending · Set your niche in Creator DNA'/,
  /'Complete \$\{[^}]+\} to generate'|`Complete \$\{[^}]+\} to generate`/,
];

/**
 * Scans all client `.ts` files under `src/` (excluding tests, types, locales, and LLM tool schemas)
 * to ensure dynamic UI suggestion/chip/niche templates route through `translateFromActiveLanguage`
 * rather than returning raw unlocalized English strings.
 */
export function scanTsFilesForUnlocalizedUiTemplates(rootDir: string): TsUiTemplateLeakFinding[] {
  const srcDir = path.resolve(rootDir, 'src');
  const findings: TsUiTemplateLeakFinding[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'locales' || entry.name === 'types' || entry.name === 'routes') continue;
        walk(full);
      } else if (
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.d.ts')
      ) {
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (rel.startsWith('src/i18n/')) continue;
        const lines = fs.readFileSync(full, 'utf8').split('\n');
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i];
          const prevWindow = lines.slice(Math.max(0, i - 4), i + 1).join(' ');
          if (
            prevWindow.includes('translateFromActiveLanguage') ||
            prevWindow.includes('trArch(') ||
            prevWindow.includes('trChip(')
          ) {
            continue;
          }
          for (const re of TS_UI_TEMPLATE_LEAK_PATTERNS) {
            if (re.test(line)) {
              findings.push({ file: rel, line: i + 1, snippet: line.trim().slice(0, 120) });
              break;
            }
          }
        }
      }
    }
  };
  walk(srcDir);
  return findings;
}

function flattenJsonDict(
  obj: Record<string, unknown>,
  prefix = '',
  out: Record<string, string> = {}
): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      out[next] = v;
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenJsonDict(v as Record<string, unknown>, next, out);
    }
  }
  return out;
}

export function scanMissingTranslationKeys(rootDir: string): MissingTranslationKeyFinding[] {
  const enRoot = path.resolve(rootDir, 'src/i18n/locales/en');
  const namespaces = ['common', 'public', 'workspace', 'settings', 'studio', 'explore', 'board', 'visual'] as const;
  const dicts = new Map<string, Record<string, string>>();
  for (const ns of namespaces) {
    const fp = path.join(enRoot, `${ns}.json`);
    if (fs.existsSync(fp)) {
      dicts.set(ns, flattenJsonDict(JSON.parse(fs.readFileSync(fp, 'utf8'))));
    }
  }

  const srcDir = path.resolve(rootDir, 'src');
  const files: string[] = [];
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (
        (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.test.tsx')
      ) {
        files.push(path.relative(rootDir, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(srcDir);

  const missing: MissingTranslationKeyFinding[] = [];
  const seen = new Set<string>();
  // Match explicit namespaced translation calls: t('ns:key'), tUi('ns:key'), appT('ns:key'), tVis('ns:key'), translateFromActiveLanguage('ns:key')
  const callRe =
    /\b(?:t|tUi|appT|tVis|tNav|translateFromActiveLanguage)\(\s*['"](common|public|workspace|settings|studio|explore|board|visual):([a-zA-Z0-9_.-]+)['"]/g;
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(rootDir, rel), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = callRe.exec(src)) !== null) {
      const ns = m[1];
      const key = m[2];
      const flat = dicts.get(ns);
      if (!flat || !Object.prototype.hasOwnProperty.call(flat, key)) {
        const sig = `${rel}::${ns}:${key}`;
        if (!seen.has(sig)) {
          seen.add(sig);
          missing.push({ file: rel, key: `${ns}:${key}` });
        }
      }
    }
  }
  return missing;
}

export function scanFilesForI18nLeaks(
  rootDir: string,
  files: readonly string[] = discoverAllUiTsxFiles(rootDir)
): I18nLeakFinding[] {
  const allFindings: I18nLeakFinding[] = [];
  for (const relPath of files) {
    const absPath = path.resolve(rootDir, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing target i18n scan file: ${relPath}`);
    }
    const source = fs.readFileSync(absPath, 'utf8');
    allFindings.push(...scanFileSourceForI18nLeaks(relPath, source));
  }
  return allFindings;
}

export interface LocaleHtmlEntityFinding {
  file: string;
  keyPath: string;
  entity: string;
  valueSnippet: string;
}

const LOCALE_RAW_HTML_ENTITY_RE =
  /&(?:amp|ldquo|rdquo|lsquo|rsquo|bdquo|laquo|raquo|rarr|larr|le|ge|mdash|ndash|middot|nbsp|times|apos|quot|lt|gt|#10);/gi;

export function scanLocaleJsonForHtmlEntities(rootDir: string): LocaleHtmlEntityFinding[] {
  const localesRoot = path.resolve(rootDir, 'src/i18n/locales');
  if (!fs.existsSync(localesRoot)) return [];
  const findings: LocaleHtmlEntityFinding[] = [];

  const visitJson = (relFile: string, node: unknown, keyPrefix: string): void => {
    if (typeof node === 'string') {
      LOCALE_RAW_HTML_ENTITY_RE.lastIndex = 0;
      const match = LOCALE_RAW_HTML_ENTITY_RE.exec(node);
      if (match) {
        findings.push({
          file: relFile,
          keyPath: keyPrefix,
          entity: match[0],
          valueSnippet: node.slice(0, 100),
        });
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => visitJson(relFile, item, `${keyPrefix}[${idx}]`));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        visitJson(relFile, v, keyPrefix ? `${keyPrefix}.${k}` : k);
      }
    }
  };

  for (const localeDir of fs.readdirSync(localesRoot)) {
    const fullLocaleDir = path.join(localesRoot, localeDir);
    if (!fs.statSync(fullLocaleDir).isDirectory()) continue;
    for (const fileName of fs.readdirSync(fullLocaleDir)) {
      if (!fileName.endsWith('.json')) continue;
      const absPath = path.join(fullLocaleDir, fileName);
      const relFile = path.relative(rootDir, absPath).replace(/\\/g, '/');
      const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8'));
      visitJson(relFile, parsed, '');
    }
  }
  return findings;
}

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const rootDir = process.cwd();
  const extraFiles = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  const targetFiles = extraFiles.length > 0 ? extraFiles : discoverAllUiTsxFiles(rootDir);
  const leaks = scanFilesForI18nLeaks(rootDir, targetFiles);
  const missingKeys = extraFiles.length > 0 ? [] : scanMissingTranslationKeys(rootDir);
  const tsTemplateLeaks = extraFiles.length > 0 ? [] : scanTsFilesForUnlocalizedUiTemplates(rootDir);
  const starterArrayLeaks = scanStarterArrayLeaks(rootDir, targetFiles);
  const htmlEntityLeaks = extraFiles.length > 0 ? [] : scanLocaleJsonForHtmlEntities(rootDir);

  if (
    leaks.length === 0 &&
    missingKeys.length === 0 &&
    tsTemplateLeaks.length === 0 &&
    starterArrayLeaks.length === 0 &&
    htmlEntityLeaks.length === 0
  ) {
    console.log(
      `[check-i18n-leaks] PASS: 0 hardcoded untranslated strings across ${targetFiles.length} auto-discovered UI TSX files, 0 unlocalized .ts UI templates, 0 unlocalized starter/preset arrays, 0 raw HTML entities in locale JSONs, & 0 missing static t() keys across all 8 namespaces.`
    );
    process.exit(0);
  } else {
    if (htmlEntityLeaks.length > 0) {
      console.error(
        `[check-i18n-leaks] FAIL: Found ${htmlEntityLeaks.length} raw HTML entity leak(s) in locale JSON files:`
      );
      for (const he of htmlEntityLeaks.slice(0, 30)) {
        console.error(`  - ${he.file} [${he.keyPath}] (${he.entity}) "${he.valueSnippet}"`);
      }
    }
    if (starterArrayLeaks.length > 0) {
      console.error(
        `[check-i18n-leaks] FAIL: Found ${starterArrayLeaks.length} unlocalized UI starter/preset array render(s):`
      );
      for (const sl of starterArrayLeaks.slice(0, 20)) {
        console.error(`  - ${sl.file}:${sl.line} ${sl.snippet}`);
      }
    }
    if (leaks.length > 0) {
      console.error(
        `[check-i18n-leaks] FAIL: Found ${leaks.length} hardcoded string(s) across ${targetFiles.length} files:`
      );
      for (const leak of leaks) {
        const loc = `${leak.file}:${leak.line}:${leak.column}`;
        const label = leak.kind === 'jsx-attr' ? `attr ${leak.attrName}` : 'jsx-text';
        console.error(`  - ${loc} [${label}] "${leak.text}"`);
      }
    }
    if (tsTemplateLeaks.length > 0) {
      console.error(
        `[check-i18n-leaks] FAIL: Found ${tsTemplateLeaks.length} unlocalized .ts UI template leak(s):`
      );
      for (const tl of tsTemplateLeaks.slice(0, 20)) {
        console.error(`  - ${tl.file}:${tl.line} ${tl.snippet}`);
      }
    }
    if (missingKeys.length > 0) {
      console.error(
        `[check-i18n-leaks] FAIL: Found ${missingKeys.length} missing static t() key(s) not present in src/i18n/locales/en/*.json:`
      );
      for (const mk of missingKeys.slice(0, 30)) {
        console.error(`  - ${mk.file} -> ${mk.key}`);
      }
    }
    process.exit(1);
  }
}
