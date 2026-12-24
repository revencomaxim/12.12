import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_LOCALIZED_FILES,
  SPRINT4_LOCALIZED_FILES,
  scanFilesForI18nLeaks,
} from '../scripts/check-i18n-leaks.ts';
import {
  extractPlaceholders,
  flattenLocaleDict,
  TARGET_LOCALES,
} from '../scripts/translate-locales.ts';
import {
  clearLocaleCacheForTests,
  loadLocaleNamespace,
  parseNamespacedKey,
  resolveNestedKey,
  tFromDict,
} from '../src/i18n/i18nEngine.ts';
import {
  extractInlineHashtags,
  generateNoteHashtags,
  normalizeHashtag,
} from '../src/utils/notesUtils.ts';
import {
  formatDisplayDate,
  formatMonthYear,
  getCalendarWeekdaysMondayFirst,
} from '../src/utils/plannerUtils.ts';
import { getWeekDaysForOffset } from '../src/utils/weeklyPlanModel.ts';
import {
  cleanCaptionHookLine,
  getReelFormattedPostedDate,
  tokenizeForMatching,
} from '../src/utils/reelOutlierUtils.ts';
import { buildFallbackThreadTitle } from '../src/utils/copilotThreadUtils.ts';
import { normalizeSoundKeySegment } from '../src/utils/audioLibraryUtils.ts';
import {
  computeTrackedChannelAudit,
  detectHookPatternsFromText,
} from '../src/utils/trackedChannelIntelligence.ts';
import { evaluateDeterministicReelTriage } from './videoRadarTriageService.ts';
import { buildReelBreakdownLangCacheKey } from '../src/services/reelsDatabaseService.ts';
import { buildAiLanguageDirective } from './requestLanguage.ts';

const ROOT_DIR = process.cwd();

function loadLocaleJson(lang: string, ns: string): Record<string, unknown> {
  const filePath = path.resolve(ROOT_DIR, 'src/i18n/locales', lang, `${ns}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

function extractIcuPluralVars(template: string): string[] {
  const vars = new Set<string>();
  const re = /\{([a-zA-Z0-9_]+)\s*,\s*plural\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template)) !== null) {
    vars.add(m[1]);
  }
  return Array.from(vars).sort();
}

function validateIcuPluralSyntax(key: string, template: string): void {
  if (!template.includes(', plural,')) return;
  let depth = 0;
  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    assert.ok(depth >= 0, `Unbalanced closing brace in ICU plural at ${key}: ${template}`);
  }
  assert.equal(depth, 0, `Unclosed brace in ICU plural at ${key}: ${template}`);
  assert.match(
    template,
    /\bother\s*\{/,
    `ICU plural block missing required "other {...}" arm at ${key}: ${template}`
  );
}

test('Sprint i18n-4: AST leak scanner reports 0 hardcoded untranslated strings across Sprint 1 + Sprint 2 + Sprint 3 + Sprint 4 TSX files', () => {
  assert.ok(
    SPRINT4_LOCALIZED_FILES.length >= 50,
    `Expected >= 50 Sprint 4 localized files, found ${SPRINT4_LOCALIZED_FILES.length}`
  );
  const leaks = scanFilesForI18nLeaks(ROOT_DIR, ALL_LOCALIZED_FILES);
  assert.deepEqual(leaks, []);
});

test('Sprint i18n-4: en/explore.json and en/board.json parse cleanly, validate placeholders & ICU plurals, and resolve every static explore:* / board:* key', () => {
  const exploreEn = loadLocaleJson('en', 'explore');
  const boardEn = loadLocaleJson('en', 'board');
  const dicts: Record<'explore' | 'board', Record<string, unknown>> = {
    explore: exploreEn,
    board: boardEn,
  };

  for (const ns of ['explore', 'board'] as const) {
    const flat = flattenLocaleDict(dicts[ns]);
    const keys = Object.keys(flat);
    assert.ok(keys.length >= 500, `Expected >= 500 keys in en/${ns}.json, got ${keys.length}`);

    let pluralKeyCount = 0;
    for (const [k, v] of Object.entries(flat)) {
      assert.ok(v.trim().length > 0, `Empty English translation for key: ${ns}:${k}`);
      if (v.includes(', plural,')) {
        pluralKeyCount += 1;
        validateIcuPluralSyntax(`${ns}:${k}`, v);
      }
      const strippedPlurals = v.replace(
        /\{[a-zA-Z0-9_]+\s*,\s*plural\s*,[^{}]*(?:\{[^{}]*\}[^{}]*)+\}/g,
        ''
      );
      const openCount = (strippedPlurals.match(/\{\{/g) || []).length;
      const closeCount = (strippedPlurals.match(/\}\}/g) || []).length;
      assert.equal(openCount, closeCount, `Mismatched {{...}} placeholders at ${ns}:${k}: ${v}`);
    }
    assert.ok(
      pluralKeyCount >= 5,
      `Expected >= 5 ICU plural keys in en/${ns}.json, got ${pluralKeyCount}`
    );
  }

  // Verify every static explore:* and board:* key referenced in Sprint 4 TSX + pure utils resolves cleanly
  const filesToCheck = [
    ...SPRINT4_LOCALIZED_FILES,
    'src/utils/trackedChannelIntelligence.ts',
    'src/utils/plannerUtils.ts',
    'src/utils/weeklyPlanModel.ts',
    'src/utils/notesUtils.ts',
  ];
  const missing: Array<{ file: string; key: string }> = [];
  const keyRe = /\b(?:t|label)\(\s*['"]((?:explore|board):[a-zA-Z0-9_.-]+)['"]/g;
  for (const rel of filesToCheck) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = keyRe.exec(src)) !== null) {
      const rawKey = m[1];
      const { ns, key } = parseNamespacedKey(rawKey);
      assert.ok(ns === 'explore' || ns === 'board', `Unexpected namespace ${ns} in ${rel}`);
      if (resolveNestedKey(dicts[ns], key) === null) {
        missing.push({ file: rel, key: rawKey });
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('Sprint i18n-4: smart dual-mode 8-language parity for explore & board (strict when non-EN files exist or STRICT_ALL_LOCALES=1; otherwise lazy fallback validation)', async () => {
  const namespaces = ['explore', 'board'] as const;
  const enDicts = {
    explore: loadLocaleJson('en', 'explore'),
    board: loadLocaleJson('en', 'board'),
  };

  const existingCount = namespaces.reduce(
    (sum, ns) =>
      sum +
      TARGET_LOCALES.filter((lang) =>
        fs.existsSync(path.resolve(ROOT_DIR, 'src/i18n/locales', lang, `${ns}.json`))
      ).length,
    0
  );
  const strictMode =
    process.env.STRICT_ALL_LOCALES === '1' ||
    existingCount === TARGET_LOCALES.length * namespaces.length;

  if (strictMode) {
    for (const ns of namespaces) {
      const enFlat = flattenLocaleDict(enDicts[ns]);
      const enKeys = Object.keys(enFlat).sort();

      for (const lang of TARGET_LOCALES) {
        const targetPath = path.resolve(ROOT_DIR, 'src/i18n/locales', lang, `${ns}.json`);
        assert.ok(fs.existsSync(targetPath), `Missing required locale file: ${targetPath}`);
        const dict = loadLocaleJson(lang, ns);
        const flat = flattenLocaleDict(dict);
        const keys = Object.keys(flat).sort();
        assert.deepEqual(keys, enKeys, `Key parity mismatch for ${lang}/${ns}.json`);

        let untranslatedLongCount = 0;
        for (const k of enKeys) {
          const enVal = enFlat[k];
          const locVal = flat[k];
          assert.ok(locVal.trim().length > 0, `Empty value at ${lang}/${ns}.json:${k}`);
          assert.deepEqual(
            extractPlaceholders(locVal),
            extractPlaceholders(enVal),
            `Placeholder mismatch at ${lang}/${ns}.json:${k}`
          );
          assert.deepEqual(
            extractIcuPluralVars(locVal),
            extractIcuPluralVars(enVal),
            `ICU plural variable mismatch at ${lang}/${ns}.json:${k}`
          );
          validateIcuPluralSyntax(`${lang}/${ns}:${k}`, locVal);

          const wordCount = enVal
            .replace(/\{\{[^}]+\}\}/g, '')
            .trim()
            .split(/\s+/)
            .filter(Boolean).length;
          if (wordCount >= 4 && locVal.trim() === enVal.trim()) {
            untranslatedLongCount += 1;
          }
        }
        assert.equal(
          untranslatedLongCount,
          0,
          `Found ${untranslatedLongCount} untranslated >=4-word English string(s) in ${lang}/${ns}.json`
        );
      }
    }
  } else {
    // Fallback mode before local CLI translation: verify i18nEngine registers lazy explore & board and falls back to EN cleanly
    const engineSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'src/i18n/i18nEngine.ts'), 'utf8');
    assert.match(engineSrc, /['"]explore['"]/);
    assert.match(engineSrc, /['"]board['"]/);

    clearLocaleCacheForTests();
    for (const lang of TARGET_LOCALES) {
      const loadedExplore = await loadLocaleNamespace(lang, 'explore');
      const loadedBoard = await loadLocaleNamespace(lang, 'board');
      assert.equal(typeof loadedExplore, 'object');
      assert.equal(typeof loadedBoard, 'object');

      const fallbackToday = tFromDict(lang, null, 'explore:calendar.today', undefined, enDicts.explore);
      assert.equal(fallbackToday, 'Today');

      const pluralNotesOne = tFromDict(
        lang,
        null,
        'explore:ideaNotes.addedHashtagsCount',
        { count: 1 },
        enDicts.explore
      );
      const pluralNotesMany = tFromDict(
        lang,
        null,
        'explore:ideaNotes.addedHashtagsCount',
        { count: 24 },
        enDicts.explore
      );
      assert.ok(pluralNotesOne.includes('1'), `Expected 1 in notes plural for ${lang}, got: ${pluralNotesOne}`);
      assert.ok(pluralNotesMany.includes('24'), `Expected 24 in notes plural for ${lang}, got: ${pluralNotesMany}`);

      const pluralCardsOne = tFromDict(
        lang,
        null,
        'board:canvas.cardsCount',
        { count: 1 },
        enDicts.board
      );
      const pluralCardsMany = tFromDict(
        lang,
        null,
        'board:canvas.cardsCount',
        { count: 5 },
        enDicts.board
      );
      assert.ok(pluralCardsOne.includes('1'), `Expected 1 in cards plural for ${lang}, got: ${pluralCardsOne}`);
      assert.ok(pluralCardsMany.includes('5'), `Expected 5 in cards plural for ${lang}, got: ${pluralCardsMany}`);
    }
  }
});

test('Sprint i18n-4: Cyrillic & European diacritic search, hashtag, tokenizer & radar triage regression suite', () => {
  // 1. Notes hashtag normalization & extraction preserve Cyrillic while stripping Latin accents
  assert.equal(normalizeHashtag('#хук'), '#хук');
  assert.equal(normalizeHashtag('монтаж_рилс'), '#монтаж_рилс');
  assert.equal(normalizeHashtag('#Română'), '#romana');
  assert.equal(normalizeHashtag('#Größer'), '#großer');

  const inlineTags = extractInlineHashtags('Идея для #хук и #монтаж plus #Română');
  assert.ok(inlineTags.includes('#хук'), `Expected #хук in ${JSON.stringify(inlineTags)}`);
  assert.ok(inlineTags.includes('#монтаж'), `Expected #монтаж in ${JSON.stringify(inlineTags)}`);

  const genTags = generateNoteHashtags({
    title: 'Сильный хук для роликов',
    content: 'Разбор сценария и света в кадре #монтаж',
    category: 'hook',
  });
  assert.ok(genTags.includes('#монтаж'), `Expected #монтаж in generated hashtags: ${JSON.stringify(genTags)}`);

  // 2. Reel outlier caption cleaner & tokenizer preserve Cyrillic and German/Romanian diacritics
  const cleanedHook = cleanCaptionHookLine('Как удержать зрителя за 3 секунды #рилс #монтаж');
  assert.equal(cleanedHook, 'Как удержать зрителя за 3 секунды');
  const tokens = tokenizeForMatching('Свет и монтаж для Reels — größer & cârlig');
  assert.ok(tokens.includes('свет'), `Expected Cyrillic token "свет" in ${JSON.stringify(tokens)}`);
  assert.ok(tokens.includes('монтаж'), `Expected Cyrillic token "монтаж" in ${JSON.stringify(tokens)}`);
  assert.ok(tokens.includes('größer'), `Expected German token "größer" in ${JSON.stringify(tokens)}`);
  assert.ok(tokens.includes('cârlig'), `Expected Romanian token "cârlig" in ${JSON.stringify(tokens)}`);

  // 3. Copilot thread fallback title & audio sound key normalization preserve Cyrillic
  const ruThreadTitle = buildFallbackThreadTitle('Как снять ролик за 30 секунд');
  assert.ok(ruThreadTitle.includes('Как снять ролик'), `Expected Cyrillic thread title, got: ${ruThreadTitle}`);
  assert.equal(normalizeSoundKeySegment('Монтаж — Бит 1'), 'монтаж бит 1');
  assert.equal(normalizeSoundKeySegment('Größer Sound'), 'großer sound');

  // 4. Tracked Channel hook pattern detection works on Russian/German/Romanian captions
  const ruPatterns = detectHookPatternsFromText('Почему 90% новичков допускают эту ошибку — стоп!');
  assert.ok(ruPatterns.length > 0, `Expected multilingual hook patterns for Russian caption, got ${JSON.stringify(ruPatterns)}`);
  const dePatterns = detectHookPatternsFromText('Warum 3 Fehler dein Video ruinieren');
  assert.ok(dePatterns.length > 0, `Expected multilingual hook patterns for German caption, got ${JSON.stringify(dePatterns)}`);

  const audit = computeTrackedChannelAudit(
    'creator_ru',
    [
      {
        shortcode: 'RU1',
        creator_handle: 'creator_ru',
        caption: 'Почему 90% новичков допускают эту ошибку #монтаж',
        views: 120000,
        likes: 6400,
        comments: 310,
        duration_seconds: 28,
        outlier_score: 4.5,
      },
      {
        shortcode: 'RU2',
        creator_handle: 'creator_ru',
        caption: 'Как снять ролик дома за 5 минут',
        views: 25000,
        likes: 900,
        comments: 42,
        duration_seconds: 45,
        outlier_score: 1.0,
      },
    ],
    { uiLanguage: 'ru' }
  );
  assert.equal(audit.reelCount, 2);
  assert.ok(audit.recurringHooks.length > 0);

  // 5. VideoRadar deterministic triage matches Cyrillic niche pillars cleanly
  const triage = evaluateDeterministicReelTriage(
    {
      shortcode: 'RU_TRIAGE_1',
      username: 'videomaker_ru',
      caption: 'Секрет монтажа и цветокоррекции для коротких роликов в 2026 году',
      transcriptSnippet: 'Сегодня покажу быстрый монтаж и свет для съёмки ролика на телефон',
      views: 185000,
      likes: 12400,
      comments: 480,
      duration_sec: 32,
      search_tags: ['монтаж', 'съёмка'],
    },
    {
      targetNichePillars: ['монтаж', 'съёмка'],
      targetLanguage: 'Russian',
    }
  );
  assert.equal(triage.detectedLanguage, 'ru');
  assert.ok(
    triage.relevanceScore >= 65,
    `Expected Cyrillic pillar relevanceScore >= 65, got ${triage.relevanceScore} (${triage.rejectReason || 'admitted'})`
  );
});

test('Sprint i18n-4: Locale-aware calendar weekdays, month labels, and posted dates replace hardcoded en-US', () => {
  const deWeekdays = getCalendarWeekdaysMondayFirst('de');
  const ruWeekdays = getCalendarWeekdaysMondayFirst('ru');
  const roWeekdays = getCalendarWeekdaysMondayFirst('ro');
  assert.equal(deWeekdays.length, 7);
  assert.equal(ruWeekdays.length, 7);
  assert.equal(roWeekdays.length, 7);
  assert.notEqual(deWeekdays[0], 'Mon');
  assert.match(ruWeekdays[0], /\p{Script=Cyrillic}/u);
  assert.notEqual(roWeekdays[0], 'Mon');

  const deMonth = formatMonthYear(2026, 0, 'de');
  const ruMonth = formatMonthYear(2026, 0, 'ru');
  const roMonth = formatMonthYear(2026, 0, 'ro');
  assert.match(deMonth, /Januar/i);
  assert.match(ruMonth, /\p{Script=Cyrillic}/u);
  assert.match(roMonth, /Ianuarie/i);

  const deWeek = getWeekDaysForOffset(new Date('2026-04-08T12:00:00Z'), 0, 'de');
  assert.equal(deWeek.length, 7);
  assert.notEqual(deWeek[0].dayShort, 'Mon');

  const deDisplay = formatDisplayDate('2026-04-08', '2026-04-08', 'de');
  assert.ok(deDisplay.length > 0);

  const ruPosted = getReelFormattedPostedDate({ timestamp: '2026-01-15T12:00:00Z' }, 'ru');
  assert.ok(ruPosted && /\p{Script=Cyrillic}/u.test(ruPosted), `Expected Cyrillic posted date, got: ${ruPosted}`);
});

test('Sprint i18n-4: Dual-language AI routes, cache-key language isolation, 0 English prompt leaks, and 0 manual refresh buttons on Tracked Channels', () => {
  // 1. Verify dual-language split directive works cleanly
  const coachingRu = buildAiLanguageDirective({
    uiLanguage: 'ru',
    contentLanguage: 'English',
    scope: 'chat_and_coaching',
  });
  assert.match(coachingRu, /Russian/i);
  assert.match(coachingRu, /English/i);

  // 2. Verify Reel AI breakdown cache keys are isolated by uiLanguage
  const keyEn = buildReelBreakdownLangCacheKey('C123ABC', 'en');
  const keyDe = buildReelBreakdownLangCacheKey('C123ABC', 'de');
  const keyRu = buildReelBreakdownLangCacheKey('C123ABC', 'ru');
  assert.notEqual(keyEn, keyDe);
  assert.notEqual(keyDe, keyRu);

  // 3. Verify all Sprint 4 server/service modules wire buildAiLanguageDirective / getRequestUiLanguage and have 0 English prompt leaks
  const sprint4ServiceFiles = [
    'src/routes/studioInspirationRoutes.ts',
    'src/services/inspirationAnalyzerService.ts',
    'src/routes/reelsFeedRoutes.ts',
    'src/services/reelsDatabaseService.ts',
    'server/vaultAutoAnalysisService.ts',
  ];
  const englishPromptLeakRe = /\b(?:in plain(?: spoken)? English|Respond in English)\b/i;
  for (const rel of sprint4ServiceFiles) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    assert.ok(!englishPromptLeakRe.test(src), `Hardcoded English prompt leak found in ${rel}`);
    assert.ok(
      src.includes('buildAiLanguageDirective') || src.includes('getRequestUiLanguage'),
      `Expected language wiring in ${rel}`
    );
  }

  // Verify reelsDatabaseService isolates non-English cache reads from canonical English global_reels.ai_breakdown
  const reelsDbSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'src/services/reelsDatabaseService.ts'), 'utf8');
  assert.ok(
    reelsDbSrc.includes('reelAiBreakdownByLangCache'),
    'Expected language-isolated reelAiBreakdownByLangCache in reelsDatabaseService.ts'
  );

  // 4. Verify every Sprint 4 AI route in server.ts wires getRequestUiLanguage(req)
  const serverSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'server.ts'), 'utf8');
  const sprint4Routes = [
    "'/api/brainstorm/sparks'",
    "'/api/brainstorm/questions'",
    "'/api/brainstorm/ideas'",
    "'/api/brainstorm/toolkit'",
    "'/api/video/analyze-url'",
    "'/api/video/blueprint/remix'",
    "'/api/campaign/multiply'",
    "'/api/board/chat'",
    "'/api/board/extract-ready-post'",
    "'/api/board/ingest-url'",
    "'/api/board/mindmap'",
    "'/api/board/outliers'",
    "'/api/board/voice-dna'",
    "'/api/board/repurpose'",
    "'/api/agent/discover-creators'",
    "'/api/instagram/daily-pulse'",
    "'/api/board/analyze-uploaded-video'",
    "'/api/board/suggest-next-step'",
    "'/api/board/search-suggestions'",
    "'/api/board/scout-videos'",
    "'/api/board/ingest-media'",
    "'/api/board/remix-prompt'",
  ];

  for (const routeLiteral of sprint4Routes) {
    const idx = serverSrc.indexOf(routeLiteral);
    assert.ok(idx !== -1, `Route not found in server.ts: ${routeLiteral}`);
    const nextRouteIdx = serverSrc
      .slice(idx + routeLiteral.length)
      .search(/\n\s*app\.(?:post|get|put|patch|delete)\(/);
    const routeWindow =
      nextRouteIdx !== -1
        ? serverSrc.slice(idx, idx + routeLiteral.length + nextRouteIdx)
        : serverSrc.slice(idx, idx + 15000);
    assert.ok(
      routeWindow.includes('getRequestUiLanguage(req)'),
      `Route ${routeLiteral} does not read getRequestUiLanguage(req)`
    );
    assert.ok(
      routeWindow.includes('buildAiLanguageDirective'),
      `Route ${routeLiteral} does not inject buildAiLanguageDirective`
    );
    assert.ok(
      !englishPromptLeakRe.test(routeWindow),
      `Hardcoded English prompt leak inside route ${routeLiteral}`
    );
  }

  // Verify cache-key isolation on cached Sprint 4 routes in server.ts
  const searchSugIdx = serverSrc.indexOf("'/api/board/search-suggestions'");
  const searchSugWindow = serverSrc.slice(searchSugIdx, searchSugIdx + 1200);
  assert.ok(
    searchSugWindow.includes('buildCompactCacheKey([searchSugUiLang'),
    '/api/board/search-suggestions cacheKey must include uiLanguage'
  );

  const dailyPulseIdx = serverSrc.indexOf("'/api/instagram/daily-pulse'");
  const dailyPulseEnd = serverSrc.indexOf("taskType: 'daily-pulse'", dailyPulseIdx);
  const dailyPulseCacheWindow = serverSrc.slice(dailyPulseEnd, dailyPulseEnd + 600);
  assert.ok(
    dailyPulseCacheWindow.includes('uiLanguage: pulseUiLang'),
    '/api/instagram/daily-pulse persistent cache must include uiLanguage'
  );

  // 5. Verify zero manual refresh buttons on TrackedChannelsIntelligenceView & no hardcoded en-US speech/date leaks in Board components
  const trackedViewSrc = fs
    .readFileSync(path.resolve(ROOT_DIR, 'src/components/TrackedChannelsIntelligenceView.tsx'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  assert.ok(
    !/Manual Refresh|Refresh Channel|Sync Now/i.test(trackedViewSrc),
    'TrackedChannelsIntelligenceView must NOT contain manual refresh buttons (auto-sync only)'
  );

  for (const rel of [
    'src/components/AiBoardCanvas.tsx',
    'src/components/AiBoardCopilotDrawer.tsx',
    'src/components/AiBoardChatNode.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    assert.ok(!src.includes("rec.lang = 'en-US'"), `${rel} must not hardcode rec.lang = 'en-US'`);
    assert.ok(!src.includes('.toLocaleDateString()'), `${rel} must not use bare .toLocaleDateString()`);
    assert.ok(!src.includes('.toLocaleTimeString()'), `${rel} must not use bare .toLocaleTimeString()`);
  }
});
