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

export const ALL_LOCALIZED_FILES: readonly string[] = [
  ...SPRINT1_LOCALIZED_FILES,
  ...SPRINT2_LOCALIZED_FILES,
  ...SPRINT3_LOCALIZED_FILES,
];

const TARGET_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt']);
const IGNORED_TAGS = new Set(['code', 'pre', 'style', 'script']);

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

export function scanFilesForI18nLeaks(
  rootDir: string,
  files: readonly string[] = ALL_LOCALIZED_FILES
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

const isDirectEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const rootDir = process.cwd();
  const extraFiles = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  const targetFiles = extraFiles.length > 0 ? extraFiles : ALL_LOCALIZED_FILES;
  const leaks = scanFilesForI18nLeaks(rootDir, targetFiles);

  if (leaks.length === 0) {
    console.log(
      `[check-i18n-leaks] PASS: 0 hardcoded untranslated strings found across ${targetFiles.length} localized TSX files.`
    );
    process.exit(0);
  } else {
    console.error(
      `[check-i18n-leaks] FAIL: Found ${leaks.length} hardcoded string(s) across ${targetFiles.length} files:`
    );
    for (const leak of leaks) {
      const loc = `${leak.file}:${leak.line}:${leak.column}`;
      const label = leak.kind === 'jsx-attr' ? `attr ${leak.attrName}` : 'jsx-text';
      console.error(`  - ${loc} [${label}] "${leak.text}"`);
    }
    process.exit(1);
  }
}
