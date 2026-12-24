import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_LOCALIZED_FILES,
  SPRINT3_LOCALIZED_FILES,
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
import { computeBeatWordCount } from '../src/utils/scriptStudioUtils.ts';
import { countLineWords, countSpokenWords, estimateDurationSeconds } from '../src/utils/scriptUtils.ts';
import { countRhythmWords, normalizeRhythmPhraseKey } from '../src/utils/scriptRhythmUtils.ts';
import {
  detectFilmingVoiceCommand,
  normalizeTeleprompterWords,
} from '../src/utils/teleprompterSyncUtils.ts';
import { lintSpokenScript } from '../src/utils/spokenCraftLinter.ts';
import { formatBeatForReadability } from '../src/utils/scriptLineFormatter.ts';
import {
  extractRequestedDurationSeconds,
  scanTextForTabooWords,
} from './aiPolicyGates.ts';
import { detectAdjacentBeatPhraseRepetitions } from './scriptCriticService.ts';
import { extractNormalizedKeywords } from './scriptPlaybookService.ts';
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

test('Sprint i18n-3: AST leak scanner reports 0 hardcoded untranslated strings across Sprint 1 + Sprint 2 + Sprint 3 TSX files', () => {
  assert.ok(
    SPRINT3_LOCALIZED_FILES.length >= 32,
    `Expected >= 32 Sprint 3 localized files, found ${SPRINT3_LOCALIZED_FILES.length}`
  );
  const leaks = scanFilesForI18nLeaks(ROOT_DIR, ALL_LOCALIZED_FILES);
  assert.deepEqual(leaks, []);
});

test('Sprint i18n-3: en/studio.json parses cleanly, validates placeholders & ICU plurals, and resolves every static studio:* key', () => {
  const studioEn = loadLocaleJson('en', 'studio');
  const flat = flattenLocaleDict(studioEn);
  const keys = Object.keys(flat);
  assert.ok(keys.length >= 1000, `Expected >= 1000 keys in en/studio.json, got ${keys.length}`);

  let pluralKeyCount = 0;
  for (const [k, v] of Object.entries(flat)) {
    assert.ok(v.trim().length > 0, `Empty English translation for key: ${k}`);
    if (v.includes(', plural,')) {
      pluralKeyCount += 1;
      validateIcuPluralSyntax(k, v);
    }
    // Ensure all {{placeholder}} tokens are syntactically well-formed (ignore ICU plural closing `}}`)
    const strippedPlurals = v.replace(/\{[a-zA-Z0-9_]+\s*,\s*plural\s*,[^{}]*(?:\{[^{}]*\}[^{}]*)+\}/g, '');
    const openCount = (strippedPlurals.match(/\{\{/g) || []).length;
    const closeCount = (strippedPlurals.match(/\}\}/g) || []).length;
    assert.equal(openCount, closeCount, `Mismatched {{...}} placeholders at ${k}: ${v}`);
  }
  assert.ok(pluralKeyCount >= 15, `Expected >= 15 ICU plural keys in en/studio.json, got ${pluralKeyCount}`);

  // Verify every static studio:* key referenced in Sprint 3 TSX files exists in en/studio.json
  const missing: Array<{ file: string; key: string }> = [];
  const keyRe = /\bt\(\s*['"](studio:[a-zA-Z0-9_.-]+)['"]/g;
  for (const rel of SPRINT3_LOCALIZED_FILES) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = keyRe.exec(src)) !== null) {
      const rawKey = m[1];
      const { ns, key } = parseNamespacedKey(rawKey);
      assert.equal(ns, 'studio');
      if (resolveNestedKey(studioEn, key) === null) {
        missing.push({ file: rel, key: rawKey });
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('Sprint i18n-3: smart dual-mode 8-language parity (strict when non-EN studio.json exist or STRICT_ALL_LOCALES=1; otherwise fallback + dry-run validation)', async () => {
  const studioEn = loadLocaleJson('en', 'studio');
  const enFlat = flattenLocaleDict(studioEn);
  const enKeys = Object.keys(enFlat).sort();

  const existingNonEn = TARGET_LOCALES.filter((lang) =>
    fs.existsSync(path.resolve(ROOT_DIR, 'src/i18n/locales', lang, 'studio.json'))
  );
  const strictMode =
    process.env.STRICT_ALL_LOCALES === '1' || existingNonEn.length === TARGET_LOCALES.length;

  if (strictMode) {
    for (const lang of TARGET_LOCALES) {
      const targetPath = path.resolve(ROOT_DIR, 'src/i18n/locales', lang, 'studio.json');
      assert.ok(fs.existsSync(targetPath), `Missing required locale file: ${targetPath}`);
      const dict = loadLocaleJson(lang, 'studio');
      const flat = flattenLocaleDict(dict);
      const keys = Object.keys(flat).sort();
      assert.deepEqual(keys, enKeys, `Key parity mismatch for ${lang}/studio.json`);

      let untranslatedLongCount = 0;
      for (const k of enKeys) {
        const enVal = enFlat[k];
        const locVal = flat[k];
        assert.ok(locVal.trim().length > 0, `Empty value at ${lang}/studio.json:${k}`);
        assert.deepEqual(
          extractPlaceholders(locVal),
          extractPlaceholders(enVal),
          `Placeholder mismatch at ${lang}/studio.json:${k}`
        );
        assert.deepEqual(
          extractIcuPluralVars(locVal),
          extractIcuPluralVars(enVal),
          `ICU plural variable mismatch at ${lang}/studio.json:${k}`
        );
        validateIcuPluralSyntax(`${lang}:${k}`, locVal);

        const wordCount = enVal.replace(/\{\{[^}]+\}\}/g, '').trim().split(/\s+/).filter(Boolean).length;
        if (wordCount >= 4 && locVal.trim() === enVal.trim()) {
          untranslatedLongCount += 1;
        }
      }
      assert.equal(
        untranslatedLongCount,
        0,
        `Found ${untranslatedLongCount} untranslated >=4-word English string(s) in ${lang}/studio.json`
      );
    }
  } else {
    // Fallback mode before local CLI translation: verify English fallback & ICU plural evaluation
    clearLocaleCacheForTests();
    for (const lang of TARGET_LOCALES) {
      const loaded = await loadLocaleNamespace(lang, 'studio');
      assert.equal(typeof loaded, 'object');
      // Verify tFromDict falls back cleanly to en/studio.json and evaluates ICU plurals
      const fallbackTitle = tFromDict(lang, null, 'studio:preflight.drawerTitle', undefined, studioEn);
      assert.equal(fallbackTitle, 'Pre-Flight Audit');
      const pluralOne = tFromDict(lang, null, 'studio:plurals.beatCount', { count: 1 }, studioEn);
      const pluralFive = tFromDict(lang, null, 'studio:plurals.beatCount', { count: 5 }, studioEn);
      assert.ok(pluralOne.includes('1'), `Expected count 1 in plural for ${lang}, got: ${pluralOne}`);
      assert.ok(pluralFive.includes('5'), `Expected count 5 in plural for ${lang}, got: ${pluralFive}`);
    }
  }
});

test('Sprint i18n-3: Cyrillic & Diacritic script-engine regression checks return accurate non-zero metrics', () => {
  const ruSample = 'Привет, мир! Это тест сценария для ролика.';
  const roDeSample = 'Începe cu un cârlig puternic — größer & schneller';

  // 1. Word counting across all frontend utilities
  const ruBeats = [{ id: 'b1', timeSegment: '0-5s', section: 'Hook', spokenScript: ruSample, visualCue: '', onScreenText: '' }];
  const roDeBeats = [{ id: 'b1', timeSegment: '0-5s', section: 'Hook', spokenScript: roDeSample, visualCue: '', onScreenText: '' }];
  assert.equal(countSpokenWords(ruBeats), 7);
  assert.equal(countSpokenWords(roDeBeats), 7);
  assert.equal(countLineWords(ruSample), 7);
  assert.equal(countLineWords(roDeSample), 7);
  assert.equal(computeBeatWordCount(ruBeats[0]), 7);
  assert.equal(computeBeatWordCount(roDeBeats[0]), 7);
  assert.equal(countRhythmWords(ruSample), 7);
  assert.equal(countRhythmWords(roDeSample), 7);

  // 2. Speaking duration & WPM estimation
  assert.ok(estimateDurationSeconds(countSpokenWords(ruBeats), 150) > 0);
  assert.ok(estimateDurationSeconds(countSpokenWords(roDeBeats), 150) > 0);

  // 3. Teleprompter word sync & multilingual hands-free voice commands
  const ruWords = normalizeTeleprompterWords(ruSample);
  assert.equal(ruWords.length, 7);
  assert.equal(ruWords[0], 'привет');
  assert.equal(ruWords[6], 'ролика');

  const roDeWords = normalizeTeleprompterWords(roDeSample);
  assert.equal(roDeWords.length, 7);
  assert.equal(roDeWords[0], 'începe');
  assert.equal(roDeWords[5], 'größer');

  assert.equal(detectFilmingVoiceCommand('следующий бит'), 'next_beat');
  assert.equal(detectFilmingVoiceCommand('nächster beat'), 'next_beat');
  assert.equal(detectFilmingVoiceCommand('următorul beat'), 'next_beat');
  assert.equal(detectFilmingVoiceCommand('дубль два'), 'restart_beat');
  assert.equal(detectFilmingVoiceCommand('проверь кадр'), 'check_frame');

  // 4. Readability beat formatter preserves Cyrillic/diacritic words
  const formattedRu = formatBeatForReadability(ruSample);
  assert.ok(formattedRu.includes('Привет, мир!'));
  assert.ok(formattedRu.includes('ролика.'));

  // 5. Rhythm key normalization preserves Cyrillic & diacritics
  assert.equal(normalizeRhythmPhraseKey('Привет, мир!'), 'привет мир');
  assert.equal(normalizeRhythmPhraseKey('Größer & schneller!'), 'größer schneller');

  // 6. Spoken-craft pre-flight linter handles Cyrillic & Romanian/German accurately
  const ruLint = lintSpokenScript({
    text: `${ruSample} Вчера мы проверили этот способ на десяти коротких роликах и получили рост.`,
    targetDurationSec: 15,
  });
  assert.equal(ruLint.wordCount, 19);
  assert.ok(ruLint.estimatedDurationSec > 0);
  assert.equal(ruLint.language, 'ru');

  const roLint = lintSpokenScript({
    text: roDeSample,
    targetDurationSec: 10,
  });
  assert.equal(roLint.wordCount, 7);
  assert.ok(roLint.estimatedDurationSec > 0);

  // 7. Server-side Unicode duration extraction, taboo scan, repetition detection & keyword extraction
  assert.equal(extractRequestedDurationSeconds('Сделай сценарий на 45 секунд'), 45);
  assert.equal(extractRequestedDurationSeconds('Mach ein 30 Sekunden Skript'), 30);
  assert.equal(extractRequestedDurationSeconds('Fă un script de 60 secunde'), 60);

  const tabooHits = scanTextForTabooWords('Începe cu un cârlig puternic și größer', ['cârlig', 'größer']);
  assert.deepEqual(tabooHits.sort(), ['cârlig', 'größer']);

  const ruKeywords = extractNormalizedKeywords(ruSample);
  assert.ok(ruKeywords.has('привет'));
  assert.ok(ruKeywords.has('сценария'));

  const repetitions = detectAdjacentBeatPhraseRepetitions([
    'Это тест сценария для ролика и главный поворот в кадре.',
    'Повторяем это тест сценария для ролика еще раз на экране.',
  ]);
  assert.ok(repetitions.length > 0, 'Expected Cyrillic adjacent beat repetition to be detected');
});

test('Sprint i18n-3: Dual-language AI contract wired across all Script & Production AI routes with 0 hardcoded English prompt leaks', () => {
  // 1. Verify dual-language split directive keeps coaching in UI language and script in content language
  const splitDirective = buildAiLanguageDirective({
    uiLanguage: 'de',
    contentLanguage: 'English',
    scope: 'script_and_content',
  });
  assert.match(splitDirective, /German/i);
  assert.match(splitDirective, /English/i);

  const ruCoaching = buildAiLanguageDirective({
    uiLanguage: 'ru',
    contentLanguage: 'Spanish',
    scope: 'chat_and_coaching',
  });
  assert.match(ruCoaching, /Russian/i);

  // 2. Verify all Sprint 3 server service files have ZERO hardcoded "in plain English" / "Respond in English" / "default English" leaks
  const studioServiceFiles = [
    'server/briefCopilotService.ts',
    'server/scriptBriefService.ts',
    'server/scriptCriticService.ts',
    'server/hookBankRankService.ts',
    'server/structureCompilerService.ts',
    'server/blueprintPreviewService.ts',
    'server/roughCutAnalyzeService.ts',
    'server/roughCutAssembleService.ts',
    'server/preFlightRubric.ts',
  ];

  const englishPromptLeakRe = /\b(?:in plain(?: spoken)? English|Respond in English|default English)\b/i;
  for (const rel of studioServiceFiles) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    assert.ok(
      !englishPromptLeakRe.test(src),
      `Hardcoded English-only prompt directive found in ${rel}`
    );
    if (rel !== 'server/scriptCriticService.ts') {
      assert.ok(
        src.includes('buildAiLanguageDirective'),
        `Expected buildAiLanguageDirective wiring in ${rel}`
      );
    }
  }

  // 3. Verify every Sprint 3 Script & Production AI route in server.ts wires getRequestUiLanguage
  const serverSrc = fs.readFileSync(path.resolve(ROOT_DIR, 'server.ts'), 'utf8');
  const sprint3Routes = [
    "'/api/scripts/generate'",
    "'/api/scripts/brief-questions'",
    "'/api/scripts/brief-sparks'",
    "'/api/scripts/rank-hook-bank'",
    "'/api/scripts/generate-concepts-from-brief'",
    "'/api/scripts/compile-structure'",
    "'/api/scripts/slot-suggestions'",
    "'/api/scripts/blueprint-dna-preview'",
    "'/api/scripts/rough-cut-analyze'",
    "'/api/scripts/rough-cut-assemble'",
    "'/api/scripts/from-chat'",
    "'/api/scripts/revise'",
    "'/api/scripts/text-hooks'",
    "'/api/scripts/rewrite-beat'",
    "'/api/scripts/gravity-cut-notes'",
    "'/api/scripts/rhythm-liveness'",
    "'/api/scripts/analyze-performance'",
    "'/api/director/shot-list'",
    "'/api/director/hook-autopsy'",
    "'/api/director/polish'",
    "'/api/director/voice-turn'",
    "'/api/director/check-frame'",
    "'/api/vault/adapt-hooks'",
  ];

  for (const routeLiteral of sprint3Routes) {
    const idx = serverSrc.indexOf(routeLiteral);
    assert.ok(idx !== -1, `Route not found in server.ts: ${routeLiteral}`);
    const nextRouteIdx = serverSrc.slice(idx + routeLiteral.length).search(/\napp\.(?:post|get|put|patch|delete)\(/);
    const routeWindow =
      nextRouteIdx !== -1
        ? serverSrc.slice(idx, idx + routeLiteral.length + nextRouteIdx)
        : serverSrc.slice(idx, idx + 12000);
    assert.ok(
      routeWindow.includes('getRequestUiLanguage(req)'),
      `Route ${routeLiteral} does not read getRequestUiLanguage(req)`
    );
  }

  // 4. Verify frontend Studio files send X-UI-Language and don't hardcode rec.lang = 'en-US' or bare .toLocaleDateString()
  const scriptStudioSrc = fs.readFileSync(
    path.resolve(ROOT_DIR, 'src/components/ScriptStudioView.tsx'),
    'utf8'
  );
  assert.ok(
    scriptStudioSrc.includes("'X-UI-Language': getActiveUiLanguage()"),
    'ScriptStudioView storyboard-frame config fetch must send X-UI-Language header'
  );

  const filmingSrc = fs.readFileSync(
    path.resolve(ROOT_DIR, 'src/components/FilmingModeModal.tsx'),
    'utf8'
  );
  assert.ok(
    !filmingSrc.includes("rec.lang = 'en-US'"),
    'FilmingModeModal must use active BCP-47 locale instead of hardcoded en-US'
  );

  const analyzerSrc = fs.readFileSync(
    path.resolve(ROOT_DIR, 'src/components/ScriptLearningAnalyzerSection.tsx'),
    'utf8'
  );
  assert.ok(
    !analyzerSrc.includes('.toLocaleDateString()'),
    'ScriptLearningAnalyzerSection must use formatShortDate instead of bare toLocaleDateString()'
  );
});
