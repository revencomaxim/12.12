import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scanLocaleJsonForHtmlEntities } from '../scripts/check-i18n-leaks.ts';
import {
  getLocalizedAgentScriptFormatMeta,
  localizeAgentChipText,
  normalizeAgentScriptFormat,
} from '../src/utils/agentScriptPipelineUtils.ts';
import { mapCopilotToolToMinimalPhase } from '../src/utils/copilotDiscoveryUtils.ts';
import { resolveAuthoritativeUsageCardState } from '../src/utils/workspaceUsageMeter.ts';
import { getProactiveDirectorNudges } from '../src/services/brain/agentMemoryService.ts';
import { SUPPORTED_UI_LANGUAGES, type UiLanguage } from '../src/i18n/supportedLanguages.ts';

const ROOT = process.cwd();
const LOCALES_DIR = path.join(ROOT, 'src', 'i18n', 'locales');

function readLocaleJson(lang: UiLanguage, ns: string): Record<string, any> {
  const filePath = path.join(LOCALES_DIR, lang, `${ns}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

test('Wave 2 Block 1: zero raw HTML entities across all 8 locales & all namespaces', () => {
  const findings = scanLocaleJsonForHtmlEntities(ROOT);
  assert.equal(
    findings.length,
    0,
    `Expected 0 raw HTML entities in locale JSONs, found ${findings.length}: ${JSON.stringify(findings.slice(0, 5))}`
  );
});

test('Wave 2 Block 2: visual.json has clean {{number}} interpolation across all 8 locales and zero hochladen2', () => {
  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const visual = readLocaleJson(lang, 'visual');
    const useSlides = String(visual?.photoCarousel?.useSlidesBelowOrUpload || '');
    const uploadSlide = String(visual?.photoCarousel?.uploadPhotoSlide || '');
    assert.ok(
      useSlides.includes('{{number}}'),
      `${lang}/visual.json photoCarousel.useSlidesBelowOrUpload must interpolate {{number}}, got: ${useSlides}`
    );
    assert.ok(
      uploadSlide.includes('{{number}}'),
      `${lang}/visual.json photoCarousel.uploadPhotoSlide must interpolate {{number}}, got: ${uploadSlide}`
    );
    assert.equal(
      /hochladen2/i.test(JSON.stringify(visual)),
      false,
      `${lang}/visual.json must never contain concatenated hochladen2`
    );
  }
});

test('Wave 2 Block 2: settings.json calibrationMemory & dedup keys exist and are localized across all 8 locales', () => {
  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const settings = readLocaleJson(lang, 'settings');
    assert.ok(settings?.studioSettings?.calibrationMemory?.statusSkipped, `${lang} missing calibrationMemory.statusSkipped`);
    assert.ok(settings?.studioSettings?.calibrationMemory?.fields?.niches, `${lang} missing calibrationMemory.fields.niches`);
    assert.ok(settings?.studioSettings?.dedup?.dmSimulatorLinkTitle, `${lang} missing dedup.dmSimulatorLinkTitle`);
    assert.ok(settings?.studioSettings?.dedup?.openProfileDnaBtn, `${lang} missing dedup.openProfileDnaBtn`);
  }
  const roSettings = readLocaleJson('ro', 'settings');
  assert.notEqual(roSettings.studioSettings.calibrationMemory.statusSkipped, 'Skipped for now');
  const ruSettings = readLocaleJson('ru', 'settings');
  assert.notEqual(ruSettings.studioSettings.calibrationMemory.statusSkipped, 'Skipped for now');
  const deSettings = readLocaleJson('de', 'settings');
  assert.notEqual(deSettings.studioSettings.calibrationMemory.statusSkipped, 'Skipped for now');
});

test('Wave 2 Block 3: Ask AI format enum normalization, localized format labels, phases & zero hybrid RU/EN strings', () => {
  assert.equal(normalizeAgentScriptFormat('vo_broll'), 'voiceover_broll');
  assert.equal(normalizeAgentScriptFormat('voiceover_broll'), 'voiceover_broll');
  assert.equal(normalizeAgentScriptFormat('cinematic_visual'), 'cinematic_shot_list');
  assert.equal(normalizeAgentScriptFormat('hybrid'), 'hybrid');
  assert.equal(normalizeAgentScriptFormat('talking_head'), 'talking_head');

  assert.equal(mapCopilotToolToMinimalPhase('search_radar'), 'Searching...');
  assert.equal(mapCopilotToolToMinimalPhase('draft_script'), 'Drafting...');

  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const board = readLocaleJson(lang, 'board');
    assert.ok(board?.copilotDrawer?.creatorFallback, `${lang} missing copilotDrawer.creatorFallback`);
    assert.ok(board?.copilotPhases?.thinking, `${lang} missing copilotPhases.thinking`);
    assert.ok(board?.formatLabels?.talking_head?.label, `${lang} missing formatLabels.talking_head.label`);
    assert.ok(board?.formatLabels?.voiceover_broll?.label, `${lang} missing formatLabels.voiceover_broll.label`);
    assert.ok(board?.formatLabels?.hybrid?.label, `${lang} missing formatLabels.hybrid.label`);
    assert.ok(board?.formatLabels?.cinematic_shot_list?.label, `${lang} missing formatLabels.cinematic_shot_list.label`);

    const fakeT = (key: string) => {
      const clean = key.replace(/^board:/, '');
      return clean.split('.').reduce<any>((acc, part) => acc?.[part], board) || key;
    };
    const sanitized = localizeAgentChipText('Use vo_broll or talking_head', fakeT);
    assert.equal(/\bvo_broll\b|\btalking_head\b/.test(sanitized), false, `${lang} chip still leaked raw format enum: ${sanitized}`);
    assert.equal(
      getLocalizedAgentScriptFormatMeta('vo_broll', fakeT).label,
      board.formatLabels.voiceover_broll.label
    );
  }

  const ruBoard = readLocaleJson('ru', 'board');
  assert.equal(/brand\s+днк/i.test(JSON.stringify(ruBoard)), false, 'ru/board.json must not contain hybrid BRAND ДНК');
  assert.notEqual(ruBoard.copilotDrawer.creatorFallback, 'Creator');
});

test('Wave 2 Block 3: getProactiveDirectorNudges localizes stalled drafts in non-English locales', async () => {
  const mockSupabase: any = {
    from: () => ({
      select: () => ({
        eq: () => ({
          limit: async () => ({ data: [] }),
          eq: () => ({
            limit: async () => ({ data: [] }),
            maybeSingle: async () => ({ data: null }),
          }),
        }),
      }),
    }),
  };

  const ruRes = await getProactiveDirectorNudges({
    userId: 'test-user-wave2',
    profileId: 'profile-primary',
    lang: 'ru',
    supabase: mockSupabase,
    listStudioRecordsFn: async () => [
      { recordId: 's1', collection: 'scripts', payload: { pipelineStage: 'idea', title: 'Test' } } as any,
    ],
  });
  assert.ok(ruRes.nudges.length > 0);
  const stalledRu = ruRes.nudges.find((n) => n.kind === 'stalled_drafts');
  assert.ok(stalledRu, 'Expected stalled_drafts nudge in RU');
  assert.equal(/Refresh hooks on my/i.test(stalledRu!.label), false, `Expected localized RU nudge, got: ${stalledRu!.label}`);
});

test('Wave 2 Block 4: RU left-rail uses Инструменты and RO public Radar preview uses compact 14K viz. / 21K viz.', () => {
  const ruWorkspace = readLocaleJson('ru', 'workspace');
  assert.equal(ruWorkspace.dock.allTools, 'Инструменты');
  assert.equal(ruWorkspace.nav.shell.allTools, 'Инструменты');

  const roPublic = readLocaleJson('ro', 'public');
  assert.equal(roPublic.public.landing.carousel.previews.radar.viewsLeft, '14K viz.');
  assert.equal(roPublic.public.landing.carousel.previews.radar.viewsRight, '21K viz.');

  const roWorkspace = readLocaleJson('ro', 'workspace');
  assert.equal(/Deschide Ask AI/i.test(JSON.stringify(roWorkspace)), false);
});

test('Wave 2 Block 5: authoritative quota parity & single-source deduplication in Profile/Settings/PlanUsage', () => {
  const ownerState = resolveAuthoritativeUsageCardState({
    isGuest: false,
    scriptsCount: 12,
    aiRunsToday: 18,
    wallet: {
      isUnlimitedOwner: true,
      effectivePlanTier: 'agency',
      planTier: 'agency',
      monthlyCredits: 0,
      monthlyCreditCap: 0,
      topupCredits: 0,
      totalCredits: 0,
    },
  });
  assert.equal(ownerState.mode, 'unlimited_owner');
  assert.equal(ownerState.tierLabelKey, 'unlimitedOwner');
  assert.equal(ownerState.isUnlimitedOwner, true);
  assert.equal(ownerState.metrics.some((m) => m.id === 'ai_runs'), false);

  const proState = resolveAuthoritativeUsageCardState({
    isGuest: false,
    scriptsCount: 7,
    aiRunsToday: 18,
    wallet: {
      isUnlimitedOwner: false,
      effectivePlanTier: 'pro',
      planTier: 'pro',
      monthlyCredits: 420,
      monthlyCreditCap: 500,
      topupCredits: 50,
      totalCredits: 470,
    },
  });
  assert.equal(proState.mode, 'authoritative_wallet');
  assert.equal(proState.tierLabelKey, 'activeTierPlan');
  assert.equal(proState.tierPlanName, 'Pro');
  assert.equal(proState.metrics[0].id, 'monthly_credits');
  assert.equal(proState.metrics[0].used, 420);
  assert.equal(proState.metrics[0].limit, 500);

  // Deduplication structural invariants
  const planUsageSrc = fs.readFileSync(path.join(ROOT, 'src/components/WorkspacePlanUsageView.tsx'), 'utf8');
  assert.equal(
    planUsageSrc.includes('AdminBillingTelemetryCard'),
    false,
    'WorkspacePlanUsageView must NOT mount AdminBillingTelemetryCard (canonical location is SystemStatusView)'
  );

  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/StudioSettingsModal.tsx'), 'utf8');
  const simulatorMatches = settingsSrc.match(/<InstagramDmBotSimulatorCard\b/g) || [];
  assert.equal(
    simulatorMatches.length,
    1,
    `StudioSettingsModal must mount <InstagramDmBotSimulatorCard> exactly ONCE (Integrations tab), found ${simulatorMatches.length}`
  );

  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/WorkspaceShell.tsx'), 'utf8');
  assert.ok(
    shellSrc.includes('workspace-header-language-switcher'),
    'WorkspaceShell must expose authenticated quick language switcher in desktop header'
  );
  assert.ok(
    shellSrc.includes('workspace-account-language-switcher'),
    'WorkspaceShell must expose authenticated language switcher in account popover'
  );
});
