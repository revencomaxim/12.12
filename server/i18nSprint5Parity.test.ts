import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALL_LOCALIZED_FILES,
  SPRINT5_LOCALIZED_FILES,
  scanFilesForI18nLeaks,
  scanMissingTranslationKeys,
  scanTsFilesForUnlocalizedUiTemplates,
} from '../scripts/check-i18n-leaks.ts';
import {
  extractPlaceholders,
  extractPluralVarNames,
  flattenLocaleDict,
  hasBalancedBraces,
  parseCliArgs,
  planLocaleTranslation,
  TARGET_LOCALES,
} from '../scripts/translate-locales.ts';
import {
  clearLocaleCacheForTests,
  loadLocaleNamespace,
  setCachedLocaleNamespace,
  tFromDict,
  type I18nNamespace,
} from '../src/i18n/i18nEngine.ts';
import {
  buildUnicodeSafeCanvasFont,
  buildUnicodeSafeFontStack,
  countUnicodeWords,
  sanitizeDownloadFilename,
  wrapUnicodeCanvasLines,
} from '../src/utils/visualI18nUtils.ts';
import { buildSafeScriptFilename } from '../src/utils/scriptExport.ts';
import {
  buildAiLanguageDirective,
  localizeServerError,
} from './requestLanguage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOCALES_ROOT = path.resolve(ROOT_DIR, 'src/i18n/locales');

const ALL_8_NAMESPACES: readonly I18nNamespace[] = [
  'common',
  'public',
  'workspace',
  'settings',
  'studio',
  'explore',
  'board',
  'visual',
] as const;

const NON_UI_INFRA_TSX_FILES = new Set([
  'src/main.tsx',
  'src/i18n/LanguageContext.tsx',
]);

function walkFiles(dir: string, ext: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, ext, acc);
    } else if (entry.name.endsWith(ext)) {
      acc.push(path.relative(ROOT_DIR, full).replace(/\\/g, '/'));
    }
  }
  return acc;
}

function isLikelyUntranslatedEnglishSentence(enVal: string, targetVal: string): boolean {
  const cleanEn = enVal
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\{[^}]+\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanTarget = targetVal
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\{[^}]+\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanEn || cleanEn !== cleanTarget) return false;
  const words = cleanEn.split(/\s+/).filter((w) => /[A-Za-z]{2,}/.test(w));
  return words.length >= 4;
}

test('Sprint i18n-5: 100% of src/**/*.tsx is accounted for and AST leak scanner reports 0 leaks across all 203 UI TSX files', () => {
  assert.equal(SPRINT5_LOCALIZED_FILES.length, 86);
  const allSrcTsx = walkFiles(path.resolve(ROOT_DIR, 'src'), '.tsx').sort();
  const lockedSet = new Set(ALL_LOCALIZED_FILES);

  const unaccounted = allSrcTsx.filter(
    (rel) => !lockedSet.has(rel) && !NON_UI_INFRA_TSX_FILES.has(rel)
  );
  assert.deepEqual(
    unaccounted,
    [],
    `Unaccounted TSX files found outside ALL_LOCALIZED_FILES: ${unaccounted.join(', ')}`
  );

  const leaks = scanFilesForI18nLeaks(ROOT_DIR, ALL_LOCALIZED_FILES);
  assert.equal(
    leaks.length,
    0,
    `Expected 0 i18n AST leaks across ${ALL_LOCALIZED_FILES.length} files, found ${leaks.length}:\n${leaks
      .slice(0, 15)
      .map((l) => `  ${l.file}:${l.line} [${l.kind}] "${l.text}"`)
      .join('\n')}`
  );
});

test('Sprint i18n-5: en/visual.json parses cleanly, validates placeholders & ICU plurals, and resolves every static visual:* and workspace:* key', () => {
  const visualEnPath = path.join(LOCALES_ROOT, 'en', 'visual.json');
  const workspaceEnPath = path.join(LOCALES_ROOT, 'en', 'workspace.json');
  assert.ok(fs.existsSync(visualEnPath), 'Missing src/i18n/locales/en/visual.json');
  assert.ok(fs.existsSync(workspaceEnPath), 'Missing src/i18n/locales/en/workspace.json');

  const visualEn = JSON.parse(fs.readFileSync(visualEnPath, 'utf8'));
  const workspaceEn = JSON.parse(fs.readFileSync(workspaceEnPath, 'utf8'));
  const visualFlat = flattenLocaleDict(visualEn);
  const workspaceFlat = flattenLocaleDict(workspaceEn);

  assert.ok(Object.keys(visualFlat).length >= 800, `Expected rich en/visual.json, got ${Object.keys(visualFlat).length} keys`);

  for (const [nsLabel, flat] of [
    ['en/visual.json', visualFlat],
    ['en/workspace.json', workspaceFlat],
  ] as const) {
    for (const [k, v] of Object.entries(flat)) {
      assert.ok(typeof v === 'string' && v.trim().length > 0, `${nsLabel} key "${k}" must be non-empty`);
      assert.ok(hasBalancedBraces(v), `${nsLabel} key "${k}" has unbalanced braces: ${v}`);
    }
  }

  // Verify ICU plural evaluation on visual & workspace keys
  assert.equal(tFromDict('en', visualEn, 'plurals.slides', { count: 1 }), '1 slide');
  assert.equal(tFromDict('en', visualEn, 'plurals.slides', { count: 5 }), '5 slides');
  assert.equal(tFromDict('en', visualEn, 'plurals.scenes', { count: 1 }), '1 scene');
  assert.equal(tFromDict('en', visualEn, 'plurals.scenes', { count: 4 }), '4 scenes');
  assert.equal(tFromDict('en', workspaceEn, 'plurals.hooks', { count: 1 }), '1 hook');
  assert.equal(tFromDict('en', workspaceEn, 'plurals.hooks', { count: 7 }), '7 hooks');

  // Verify every static visual:* and workspace:* key referenced across src/ resolves cleanly
  const srcFiles = [
    ...walkFiles(path.resolve(ROOT_DIR, 'src'), '.tsx'),
    ...walkFiles(path.resolve(ROOT_DIR, 'src'), '.ts'),
  ].filter((f) => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'));

  const missingKeys: string[] = [];
  const keyRe = /['"](visual|workspace):([a-zA-Z0-9_.-]+)['"]/g;
  for (const rel of srcFiles) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = keyRe.exec(src)) !== null) {
      const ns = m[1];
      const key = m[2];
      const flat = ns === 'visual' ? visualFlat : workspaceFlat;
      if (!Object.prototype.hasOwnProperty.call(flat, key)) {
        missingKeys.push(`${rel}: ${ns}:${key}`);
      }
    }
  }

  assert.deepEqual(
    missingKeys,
    [],
    `Unresolved visual:* or workspace:* keys found:\n${missingKeys.slice(0, 20).join('\n')}`
  );
});

test('Sprint i18n-5: Global 8-namespace smart dual-mode parity check across common, public, workspace, settings, studio, explore, board, visual', async () => {
  const cliOpts = parseCliArgs(['--all', '--dry-run'], ROOT_DIR);
  assert.deepEqual(
    [...cliOpts.namespaces].sort(),
    [...ALL_8_NAMESPACES].sort(),
    'translate-locales.ts --all must discover all 8 namespaces'
  );

  const strictMode = process.env.STRICT_ALL_LOCALES === '1';

  for (const ns of ALL_8_NAMESPACES) {
    const enPath = path.join(LOCALES_ROOT, 'en', `${ns}.json`);
    assert.ok(fs.existsSync(enPath), `Missing English source file: en/${ns}.json`);
    const enDict = JSON.parse(fs.readFileSync(enPath, 'utf8'));
    const enFlat = flattenLocaleDict(enDict);
    const enKeys = Object.keys(enFlat).sort();

    const nonEnPaths = TARGET_LOCALES.map((loc) => path.join(LOCALES_ROOT, loc, `${ns}.json`));
    const allNonEnExist = nonEnPaths.every((p) => fs.existsSync(p));

    if (strictMode || allNonEnExist) {
      for (const locale of TARGET_LOCALES) {
        const targetPath = path.join(LOCALES_ROOT, locale, `${ns}.json`);
        assert.ok(
          fs.existsSync(targetPath),
          `[STRICT] Missing ${locale}/${ns}.json — run: npx tsx scripts/translate-locales.ts --all`
        );
        const targetDict = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
        const targetFlat = flattenLocaleDict(targetDict);
        const targetKeys = Object.keys(targetFlat).sort();

        assert.deepEqual(
          targetKeys,
          enKeys,
          `Key parity mismatch in ${locale}/${ns}.json (expected ${enKeys.length}, got ${targetKeys.length})`
        );

        const untranslatedLong: string[] = [];
        for (const k of enKeys) {
          const enVal = enFlat[k];
          const trVal = targetFlat[k];
          assert.ok(typeof trVal === 'string' && trVal.trim().length > 0, `Empty value at ${locale}/${ns}.${k}`);
          assert.ok(hasBalancedBraces(trVal), `Unbalanced braces at ${locale}/${ns}.${k}`);
          assert.deepEqual(
            extractPlaceholders(trVal),
            extractPlaceholders(enVal),
            `Placeholder mismatch at ${locale}/${ns}.${k}`
          );
          const expectedPlurals = extractPluralVarNames(enVal);
          assert.deepEqual(
            extractPluralVarNames(trVal),
            expectedPlurals,
            `ICU plural var mismatch at ${locale}/${ns}.${k}`
          );
          if (expectedPlurals.length > 0) {
            assert.match(trVal, /\bother\s*\{/, `Missing ICU "other" arm at ${locale}/${ns}.${k}`);
            if (locale === 'ru') {
              assert.match(trVal, /\bone\s*\{/, `Russian ICU missing "one" at ${locale}/${ns}.${k}`);
              assert.match(trVal, /\bfew\s*\{/, `Russian ICU missing "few" at ${locale}/${ns}.${k}`);
              assert.match(trVal, /\bmany\s*\{/, `Russian ICU missing "many" at ${locale}/${ns}.${k}`);
            }
            if (locale === 'ro') {
              assert.match(trVal, /\bone\s*\{/, `Romanian ICU missing "one" at ${locale}/${ns}.${k}`);
              assert.match(trVal, /\bfew\s*\{/, `Romanian ICU missing "few" at ${locale}/${ns}.${k}`);
            }
          }
          if (isLikelyUntranslatedEnglishSentence(enVal, trVal)) {
            untranslatedLong.push(`${locale}/${ns}.${k}: "${trVal}"`);
          }
        }
        assert.equal(
          untranslatedLong.length,
          0,
          `Found untranslated >=4-word English sentences in ${locale}/${ns}.json:\n${untranslatedLong.slice(0, 10).join('\n')}`
        );
      }
    } else {
      // Non-strict mode before running local translator CLI: validate dry-run plan + graceful EN fallback
      for (const locale of TARGET_LOCALES) {
        const plan = planLocaleTranslation(LOCALES_ROOT, ns, enFlat, locale);
        assert.equal(plan.totalSourceKeys, enKeys.length);
        assert.ok(plan.batchCount >= 0);
      }
    }
  }

  // Verify i18nEngine gracefully falls back to en/visual.json when non-EN visual.json is absent
  clearLocaleCacheForTests();
  const visualEn = JSON.parse(fs.readFileSync(path.join(LOCALES_ROOT, 'en', 'visual.json'), 'utf8'));
  setCachedLocaleNamespace('en', 'visual', visualEn);
  const deVisualFallback = await loadLocaleNamespace('de', 'visual');
  assert.ok(deVisualFallback && typeof deVisualFallback === 'object');
  assert.equal(tFromDict('de', deVisualFallback, 'plurals.slides', { count: 3 }), '3 slides');
  clearLocaleCacheForTests();
});

test('Sprint i18n-5: Cyrillic & Diacritic visual filename sanitization, Unicode-safe font stacks, word counting, and long-word canvas wrapping', () => {
  // 1. Filenames preserve Russian Cyrillic & Romanian/German diacritics without collapsing to empty/dot
  assert.equal(
    sanitizeDownloadFilename('Секреты монтажа 2026!', 'carousel-deck'),
    'секреты-монтажа-2026'
  );
  assert.equal(
    sanitizeDownloadFilename('Ghidul tău rapid — Știri & Ținte', 'carousel-deck'),
    'ghidul-tău-rapid-știri-ținte'
  );
  assert.equal(
    sanitizeDownloadFilename('Größere Reichweite für Reels', 'carousel-deck'),
    'größere-reichweite-für-reels'
  );
  assert.equal(sanitizeDownloadFilename('!!!   ...   ///', 'slide-export'), 'slide-export');
  assert.equal(sanitizeDownloadFilename('', 'slide-export'), 'slide-export');

  const ruScriptFile = buildSafeScriptFilename({ dayNumber: 4, title: 'Секреты съёмки дома' }, 'pdf');
  assert.equal(ruScriptFile, 'day-4-секреты-съёмки-дома.pdf');

  // 2. Unicode-safe font stacks guarantee Cyrillic/Latin-Extended fallbacks
  const sansStack = buildUnicodeSafeFontStack('Oswald');
  assert.match(sansStack, /"Oswald"/);
  assert.match(sansStack, /"Inter"/);
  assert.match(sansStack, /"Noto Sans"/);

  const serifStack = buildUnicodeSafeFontStack('Playfair Display');
  assert.match(serifStack, /"Noto Serif"/);

  const scriptStack = buildUnicodeSafeFontStack('Caveat');
  assert.match(scriptStack, /"Marck Script"/);

  const canvasFont = buildUnicodeSafeCanvasFont('Montserrat', 42, 700, false);
  assert.match(canvasFont, /^700 42px "Montserrat", .*"Noto Sans"/);

  // 3. Unicode-aware word counter accurately counts Cyrillic & diacritic words
  assert.equal(countUnicodeWords('Как снять вирусный ролик за 30 секунд'), 7);
  assert.equal(countUnicodeWords('Strategia ta de creștere fără stres'), 6);
  assert.equal(countUnicodeWords('   '), 0);

  // 4. Long German compound words & Cyrillic lines wrap cleanly inside narrow boxes
  const fakeMeasure = (s: string) => s.length * 10;
  const wrappedDe = wrapUnicodeCanvasLines('Videoproduktionsstrategie für Creator', 120, fakeMeasure);
  assert.ok(wrappedDe.length >= 3, `Expected oversized German word to split cleanly, got: ${JSON.stringify(wrappedDe)}`);
  for (const line of wrappedDe) {
    assert.ok(fakeMeasure(line) <= 120, `Wrapped line "${line}" exceeded 120px width`);
  }

  const wrappedRu = wrapUnicodeCanvasLines('Секреты монтажа и цветокоррекции', 140, fakeMeasure, 3);
  assert.ok(wrappedRu.length >= 2 && wrappedRu.length <= 3);
});

test('Sprint i18n-5: Zero residual English-prompt leaks across backend + full Visual/Carousel/Storyboard/Scene AI route & cache isolation coverage', () => {
  // 1. Zero illegitimate hardcoded English prompt directives anywhere in server.ts, server/, src/routes/, src/services/
  const backendFiles = [
    'server.ts',
    ...walkFiles(path.resolve(ROOT_DIR, 'server'), '.ts'),
    ...walkFiles(path.resolve(ROOT_DIR, 'src/routes'), '.ts'),
    ...walkFiles(path.resolve(ROOT_DIR, 'src/services'), '.ts'),
  ].filter((f) => !f.endsWith('.test.ts'));

  const englishPromptLeakRe =
    /\b(?:in plain(?: spoken)? English|plain-English|Respond in English|in English only|Write in English|Always answer in English|Reply in English)\b/i;

  const leakHits: string[] = [];
  for (const rel of backendFiles) {
    const lines = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (englishPromptLeakRe.test(line)) {
        leakHits.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 120)}`);
      }
    });
  }
  assert.deepEqual(
    leakHits,
    [],
    `Found hardcoded English prompt leak(s) in backend:\n${leakHits.join('\n')}`
  );

  // 2. Verify visualStudioRoutes.ts & storyboardFrameService.ts wire getRequestUiLanguage + localizeServerError
  const visualRoutesSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'src/routes/visualStudioRoutes.ts'), 'utf8');
  assert.ok(visualRoutesSrc.includes('getRequestUiLanguage(req)'));
  assert.ok(visualRoutesSrc.includes('buildAiLanguageDirective'));
  assert.ok(visualRoutesSrc.includes('localizeServerError'));

  const sbFrameSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'server/storyboardFrameService.ts'), 'utf8');
  assert.ok(sbFrameSrc.includes('getRequestUiLanguage(req)'));
  assert.ok(sbFrameSrc.includes('localizeServerError'));

  // 3. Verify server-only 8-language visual error localization works for all 8 languages
  for (const lang of ['en', 'de', 'ro', 'es', 'fr', 'it', 'pt', 'ru'] as const) {
    const err = localizeServerError('IMAGE_REQUIRED', lang, 'fallback');
    assert.ok(err.error.length > 10 && err.error !== 'fallback');
    if (lang === 'ru') assert.match(err.error, /\p{Script=Cyrillic}/u);
    if (lang === 'de') assert.match(err.error, /Foto/i);
  }

  // 4. Verify all Sprint 5 Visual/Carousel/Storyboard/Scene/Director AI routes in server.ts wire language & cache isolation
  const serverSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'server.ts'), 'utf8');
  const sprint5Routes = [
    "'/api/ai/ig-stories/regenerate-frame'",
    "'/api/director/frame-doctor'",
    "'/api/director/camera-recipe'",
    "'/api/director/packaging'",
    "'/api/director/set-rescue'",
    "'/api/director/transitions'",
    "'/api/carousels/ideas'",
    "'/api/carousels/generate'",
    "'/api/carousels/analyze-reference'",
    "'/api/carousels/design-photos'",
    "'/api/carousels/audit-layout'",
    "'/api/carousels/analyze-style-ref'",
    "'/api/carousels/hook-variants'",
    "'/api/storyboard/plan'",
    "'/api/storyboard/frame-art'",
    "'/api/storyboard/organize'",
    "'/api/scenes/generate'",
    "'/api/scenes/scan-location'",
    "'/api/scenes/concept-still'",
    "'/api/instagram/import-views-scan'",
  ];

  for (const routeLiteral of sprint5Routes) {
    const idx = serverSrc.indexOf(routeLiteral);
    assert.ok(idx !== -1, `Route not found in server.ts: ${routeLiteral}`);
    const nextRouteIdx = serverSrc
      .slice(idx + routeLiteral.length)
      .search(/\n\s*app\.(?:post|get|put|patch|delete)\(/);
    const routeWindow =
      nextRouteIdx !== -1
        ? serverSrc.slice(idx, idx + routeLiteral.length + nextRouteIdx)
        : serverSrc.slice(idx, idx + 12000);
    assert.ok(
      routeWindow.includes('getRequestUiLanguage(req)'),
      `Route ${routeLiteral} does not read getRequestUiLanguage(req)`
    );
    assert.ok(
      routeWindow.includes('buildAiLanguageDirective'),
      `Route ${routeLiteral} does not inject buildAiLanguageDirective`
    );
  }

  // Verify cache-key language isolation on cached Sprint 5 routes
  const jobsInitIdx = serverSrc.indexOf("app.post('/api/video/jobs/init'");
  const jobsInitWindow = serverSrc.slice(jobsInitIdx, jobsInitIdx + 6500);
  assert.ok(
    jobsInitIdx !== -1 && jobsInitWindow.includes('uiLanguage: jobInitUiLang'),
    '/api/video/jobs/init preUploadCacheKey & job must include uiLanguage'
  );

  const carouselIdeasIdx = serverSrc.indexOf("app.post('/api/carousels/ideas'");
  const carouselIdeasWindow = serverSrc.slice(carouselIdeasIdx, carouselIdeasIdx + 5500);
  assert.ok(
    carouselIdeasIdx !== -1 && carouselIdeasWindow.includes('carouselIdeasUiLang,'),
    '/api/carousels/ideas carouselCacheKey must include carouselIdeasUiLang'
  );

  const scenesGenIdx = serverSrc.indexOf("app.post('/api/scenes/generate'");
  const scenesGenWindow = serverSrc.slice(scenesGenIdx, scenesGenIdx + 4500);
  assert.ok(
    scenesGenIdx !== -1 && scenesGenWindow.includes('uiLanguage: sceneGenUiLang'),
    '/api/scenes/generate persistent cache must include uiLanguage'
  );

  const conceptStillIdx = serverSrc.indexOf("app.post('/api/scenes/concept-still'");
  const conceptStillWindow = serverSrc.slice(conceptStillIdx, conceptStillIdx + 3500);
  assert.ok(
    conceptStillIdx !== -1 && conceptStillWindow.includes('uiLanguage: conceptStillUiLang'),
    '/api/scenes/concept-still persistent cache must include uiLanguage'
  );

  // Verify dual-language directive split contract
  const dualDir = buildAiLanguageDirective({
    uiLanguage: 'de',
    contentLanguage: 'English',
    scope: 'script_and_content',
  });
  assert.match(dualDir, /German/i);
  assert.match(dualDir, /English/i);
});

test('Global i18n integrity: 0 missing static t() keys, 0 unlocalized .ts UI templates, and 0 critical 1-to-N word English UI clones across all 7 non-EN locales', () => {
  const missing = scanMissingTranslationKeys(ROOT_DIR);
  assert.deepEqual(
    missing,
    [],
    `Found ${missing.length} unresolved static t() keys:\n${missing
      .slice(0, 20)
      .map((m) => `  ${m.file} -> ${m.key}`)
      .join('\n')}`
  );

  const tsTemplateLeaks = scanTsFilesForUnlocalizedUiTemplates(ROOT_DIR);
  assert.deepEqual(
    tsTemplateLeaks,
    [],
    `Found ${tsTemplateLeaks.length} unlocalized .ts UI template leak(s):\n${tsTemplateLeaks
      .slice(0, 15)
      .map((l) => `  ${l.file}:${l.line} ${l.snippet}`)
      .join('\n')}`
  );

  // Strict 1-to-N word English UI clone guard across ALL 7 non-English target languages
  const strictlyTranslatedActionClones = new Set([
    'adapt script',
    'build shot list',
    'build tutorial',
    'build storyboard',
    'build listicle',
    'build comparison',
    'build skit script',
    'build transformation',
    'load fresh videos',
    'pull fresh videos',
    'use this idea',
    'more like this',
    'my niche',
    'creative inspo',
    'feed memory',
    'change',
    'save',
    'dictate',
    'what is your video about?',
    'general trending · set your niche in creator dna',
    'free plan',
    'needs setup',
    'awaiting duration data',
  ]);

  const allLocaleCloneLeaks: string[] = [];
  for (const locale of TARGET_LOCALES) {
    for (const ns of ALL_8_NAMESPACES) {
      const enPath = path.join(LOCALES_ROOT, 'en', `${ns}.json`);
      const targetPath = path.join(LOCALES_ROOT, locale, `${ns}.json`);
      if (!fs.existsSync(targetPath)) continue;
      const enFlat = flattenLocaleDict(JSON.parse(fs.readFileSync(enPath, 'utf8')));
      const targetFlat = flattenLocaleDict(JSON.parse(fs.readFileSync(targetPath, 'utf8')));
      for (const [k, enVal] of Object.entries(enFlat)) {
        const trVal = targetFlat[k];
        if (typeof trVal !== 'string') continue;
        const normEn = enVal.trim().toLowerCase();
        const normTr = trVal.trim().toLowerCase();
        if (normTr === normEn && strictlyTranslatedActionClones.has(normEn)) {
          allLocaleCloneLeaks.push(`${locale}/${ns}.${k}: "${trVal}"`);
        }
      }
    }
  }
  assert.deepEqual(
    allLocaleCloneLeaks,
    [],
    `Found 1-to-N word untranslated English UI action clones across non-EN locales:\n${allLocaleCloneLeaks.slice(0, 25).join('\n')}`
  );

  const bannedRoRuEnglishUiRe =
    /\b(?:Load Fresh Videos|Creative Inspo|Feed Memory|Talking Head|Video Editor|Channel Pulse|Script Studio|Adapt Script|DM Inbox|AI Sound Lab|Quick Notes)\b/;
  const loanwordLeaks: string[] = [];
  for (const locale of ['ro', 'ru'] as const) {
    for (const ns of ALL_8_NAMESPACES) {
      const targetPath = path.join(LOCALES_ROOT, locale, `${ns}.json`);
      if (!fs.existsSync(targetPath)) continue;
      const flat = flattenLocaleDict(JSON.parse(fs.readFileSync(targetPath, 'utf8')));
      for (const [k, v] of Object.entries(flat)) {
        if (bannedRoRuEnglishUiRe.test(v)) {
          loanwordLeaks.push(`${locale}/${ns}.${k}: "${v}"`);
        }
      }
    }
  }
  assert.deepEqual(
    loanwordLeaks,
    [],
    `Found untranslated English UI loanwords in ro/ru locales:\n${loanwordLeaks.slice(0, 20).join('\n')}`
  );
});
