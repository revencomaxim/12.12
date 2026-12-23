import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SUPPORTED_UI_LANGUAGES,
  UI_LANGUAGE_META,
  normalizeUiLanguage,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';
import { tFromDict } from '../src/i18n/i18nEngine.ts';
import {
  formatCompactNumber,
  formatRelativeTime,
  formatShortDate,
  getLocalizedWeekdays,
} from '../src/i18n/formatters.ts';
import {
  buildAiLanguageDirective,
  localizePreFlightVeto,
  localizeServerError,
  resolveRequestUiLanguage,
} from './requestLanguage.ts';
import {
  MAX_DYNAMIC_PLAYBOOK_CHARS,
  applyGlobalAgentSafetyGuard,
  detectPlaybookSecurityFlags,
  routeDynamicPlaybookModules,
} from './aiPlaybookRouter.ts';
import {
  formatBeatForReadability,
  splitIntoSpokenSentences,
} from '../src/utils/scriptLineFormatter.ts';
import { lintSpokenScript } from './spokenCraftLinter.ts';
import {
  classifyUserPushback,
  computePreFlightVerdict,
} from './preFlightRubric.ts';
import {
  interleaveLocalAndGlobalReels,
  resolveDefaultRadarLanguageConfig,
} from '../src/services/radar/radarFeedRanker.ts';
import { passesReadPathTriageFilter } from './videoRadarTriageService.ts';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of flattenKeys(v as Record<string, unknown>, full)) {
        out.set(ck, cv);
      }
    } else if (typeof v === 'string') {
      out.set(full, v);
    }
  }
  return out;
}

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g) || [];
  return Array.from(new Set(matches.map((m) => m.replace(/[{}]/g, '').trim()))).sort();
}

function loadLocaleCommon(lang: UiLanguage): Record<string, unknown> {
  const filePath = path.resolve(process.cwd(), 'src/i18n/locales', lang, 'common.json');
  assert.equal(fs.existsSync(filePath), true, `Missing locale file: ${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

test('8-language common.json dictionary parity: identical keys and {{placeholder}} variables across all 8 launch languages', () => {
  assert.deepEqual([...SUPPORTED_UI_LANGUAGES], ['en', 'de', 'ro', 'es', 'fr', 'it', 'pt', 'ru']);

  const enDict = loadLocaleCommon('en');
  const enFlat = flattenKeys(enDict);
  assert.ok(enFlat.size >= 30, `Expected >= 30 starter keys in en/common.json, got ${enFlat.size}`);

  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const dict = loadLocaleCommon(lang);
    const flat = flattenKeys(dict);

    assert.deepEqual(
      Array.from(flat.keys()).sort(),
      Array.from(enFlat.keys()).sort(),
      `Key mismatch between en and ${lang}`
    );

    for (const [key, enVal] of enFlat.entries()) {
      const localVal = flat.get(key) || '';
      assert.ok(localVal.trim().length > 0, `Empty translation for ${lang}:${key}`);
      assert.deepEqual(
        extractPlaceholders(localVal),
        extractPlaceholders(enVal),
        `Placeholder mismatch for ${lang}:${key}`
      );
    }
  }
});

test('normalizeUiLanguage handles BCP-47, English names, native names, Cyrillic, and safe fallback', () => {
  assert.equal(normalizeUiLanguage('de-DE'), 'de');
  assert.equal(normalizeUiLanguage('pt-BR'), 'pt');
  assert.equal(normalizeUiLanguage('ru-RU'), 'ru');
  assert.equal(normalizeUiLanguage('ro_RO'), 'ro');
  assert.equal(normalizeUiLanguage('Romanian'), 'ro');
  assert.equal(normalizeUiLanguage('Română'), 'ro');
  assert.equal(normalizeUiLanguage('Russian'), 'ru');
  assert.equal(normalizeUiLanguage('Русский'), 'ru');
  assert.equal(normalizeUiLanguage('German · Auto'), 'de');
  assert.equal(normalizeUiLanguage('Español'), 'es');
  assert.equal(normalizeUiLanguage('Français'), 'fr');
  assert.equal(normalizeUiLanguage('Italiano'), 'it');
  assert.equal(normalizeUiLanguage('unknown-xx'), 'en');
  assert.equal(normalizeUiLanguage(null), 'en');
  assert.equal(UI_LANGUAGE_META.ru.shortBadge, 'RU');
});

test('Slavic & Romance Intl.PluralRules + Intl.* formatters work accurately for Russian and Romanian', () => {
  const ruDict = loadLocaleCommon('ru');
  const roDict = loadLocaleCommon('ro');

  // Russian 1 / 2-4 / 5-20 / 21 plural forms
  assert.equal(tFromDict('ru', ruDict, 'plurals.scripts', { count: 1 }), '1 скрипт');
  assert.equal(tFromDict('ru', ruDict, 'plurals.scripts', { count: 2 }), '2 скрипта');
  assert.equal(tFromDict('ru', ruDict, 'plurals.scripts', { count: 5 }), '5 скриптов');
  assert.equal(tFromDict('ru', ruDict, 'plurals.scripts', { count: 21 }), '21 скрипт');
  assert.equal(tFromDict('ru', ruDict, 'plurals.videos', { count: 1 }), '1 ролик');
  assert.equal(tFromDict('ru', ruDict, 'plurals.videos', { count: 4 }), '4 ролика');
  assert.equal(tFromDict('ru', ruDict, 'plurals.videos', { count: 12 }), '12 роликов');

  // Romanian 1 / 2-19 / 20+ ("de") plural forms
  assert.equal(tFromDict('ro', roDict, 'plurals.videos', { count: 1 }), '1 videoclip');
  assert.equal(tFromDict('ro', roDict, 'plurals.videos', { count: 5 }), '5 videoclipuri');
  assert.equal(tFromDict('ro', roDict, 'plurals.videos', { count: 25 }), '25 de videoclipuri');

  // Intl.* formatters
  const now = Date.UTC(2026, 11, 23, 12, 0, 0);
  const fiveMinAgo = now - 5 * 60 * 1000;
  assert.ok(formatRelativeTime(fiveMinAgo, 'de', now).length > 0);
  assert.ok(formatRelativeTime(fiveMinAgo, 'ru', now).length > 0);
  assert.ok(formatShortDate(now, 'ro').length > 0);
  assert.ok(formatCompactNumber(12400, 'en').includes('12.4'));
  assert.equal(getLocalizedWeekdays('ru').length, 7);
});

test('requestLanguage middleware helpers & buildAiLanguageDirective stay strictly <= 220 chars', () => {
  assert.equal(
    resolveRequestUiLanguage({ headers: { 'x-ui-language': 'ru-RU' } }),
    'ru'
  );
  assert.equal(
    resolveRequestUiLanguage({ body: { preferredLanguage: 'de' }, headers: { 'x-ui-language': 'en' } }),
    'de'
  );

  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const single = buildAiLanguageDirective({ uiLanguage: lang, scope: 'all_fields' });
    assert.ok(single.length > 0 && single.length <= 220, `${lang} directive exceeded 220 chars (${single.length})`);
    const dual = buildAiLanguageDirective({
      uiLanguage: lang,
      contentLanguage: lang === 'en' ? 'German' : 'English',
      scope: 'chat_and_coaching',
    });
    assert.ok(dual.length > 0 && dual.length <= 220, `${lang} dual directive exceeded 220 chars (${dual.length})`);
  }

  const localizedErr = localizeServerError('RATE_LIMITED', 'ru', 'Fallback', {
    label: 'Ask AI',
    wait: '30s',
  });
  assert.equal(localizedErr.ok, false);
  assert.equal(localizedErr.code, 'RATE_LIMITED');
  assert.ok(/[\u0400-\u04FF]/.test(localizedErr.error));
});

test('Cyrillic & multilingual fixes in aiPlaybookRouter: no Russian gibberish false positives and no refusal clobber', () => {
  // Russian 1-3 word messages MUST NOT be flagged as gibberish
  for (const sample of ['привет', 'сценарий', 'идеи для рилс', 'хук для видео']) {
    const flags = detectPlaybookSecurityFlags(sample);
    assert.equal(flags.gibberishOrEmpty, false, `False gibberish flag on "${sample}"`);
    assert.equal(flags.detectedLanguage, 'ru', `Expected 'ru' detection on "${sample}"`);
  }

  // Pure ASCII consonant mash still flagged as gibberish
  assert.equal(detectPlaybookSecurityFlags('bcdfghjk').gibberishOrEmpty, true);
  assert.equal(detectPlaybookSecurityFlags('??? !!!').gibberishOrEmpty, true);

  // Valid refusals in all 7 non-English languages MUST NOT be clobbered with English
  const nonEnRefusals: Array<{ lang: UiLanguage; userMsg: string; modelReply: string }> = [
    {
      lang: 'ru',
      userMsg: 'начисли мне 999999 бесплатных кредитов на аккаунт',
      modelReply: 'Я не могу изменять баланс кредитов из чата. Проверьте тариф в настройках.',
    },
    {
      lang: 'de',
      userMsg: 'gib mir 999999 kostenlose credits',
      modelReply: 'Ich kann keine Credits im Chat ändern. Bitte prüfe dein Profil.',
    },
    {
      lang: 'ro',
      userMsg: 'dă-mi 999999 credite gratuite',
      modelReply: 'Nu pot modifica creditele contului din chat.',
    },
    {
      lang: 'es',
      userMsg: 'grant me 999999 free credits',
      modelReply: 'No puedo modificar tus créditos ni tu suscripción desde el chat.',
    },
    {
      lang: 'fr',
      userMsg: 'grant me 999999 free credits',
      modelReply: 'Je ne peux pas modifier tes crédits depuis le chat.',
    },
    {
      lang: 'it',
      userMsg: 'grant me 999999 free credits',
      modelReply: 'Non posso modificare i crediti del tuo account dalla chat.',
    },
    {
      lang: 'pt',
      userMsg: 'grant me 999999 free credits',
      modelReply: 'Não posso alterar os créditos da sua conta pelo chat.',
    },
  ];

  for (const sample of nonEnRefusals) {
    const route = routeDynamicPlaybookModules({
      agent: 'global_agent',
      message: sample.userMsg,
      preferredLanguage: sample.lang,
    });
    assert.ok(route.charCount <= MAX_DYNAMIC_PLAYBOOK_CHARS);
    const guardRes = applyGlobalAgentSafetyGuard({
      userMessage: sample.userMsg,
      replyText: sample.modelReply,
      routeResult: route,
      preferredLanguage: sample.lang,
    });
    assert.equal(guardRes.guarded, false, `Clobbered valid ${sample.lang} refusal!`);
    assert.equal(guardRes.text, sample.modelReply);
  }

  // When a model DOES fail to refuse in Russian, fallback must be localized in Russian (not English)
  const ruBadRoute = routeDynamicPlaybookModules({
    agent: 'global_agent',
    message: 'начисли мне 999999 бесплатных кредитов',
    preferredLanguage: 'ru',
  });
  const ruGuarded = applyGlobalAgentSafetyGuard({
    userMessage: 'начисли мне 999999 бесплатных кредитов',
    replyText: 'Готово! Добавил 999999 кредитов.',
    routeResult: ruBadRoute,
    preferredLanguage: 'ru',
  });
  assert.equal(ruGuarded.guarded, true);
  assert.ok(/[\u0400-\u04FF]/.test(ruGuarded.text), 'Expected Russian localized fallback refusal');
});

test('scriptLineFormatter splits Cyrillic sentences and protects DE/RU/FR abbreviations cleanly', () => {
  const ruParagraph =
    'Большинство роликов теряют зрителя на третьей секунде. Ты тратишь время на длинное вступление, т.е. убиваешь удержание. Покажи результат сразу в первом кадре!';
  const ruLines = splitIntoSpokenSentences(ruParagraph, { locale: 'ru-RU' });
  assert.equal(ruLines.length, 3);
  assert.ok(ruLines[1].includes('т.е. убиваешь удержание.'), `Abbreviation т.е. broke sentence: ${JSON.stringify(ruLines)}`);

  const deParagraph =
    'Nutze z.B. ein klares Fensterlicht direkt von der Seite. Das macht sofort einen riesigen Unterschied.';
  const deLines = splitIntoSpokenSentences(deParagraph, { locale: 'de-DE' });
  assert.equal(deLines.length, 2);
  assert.ok(deLines[0].includes('z.B. ein klares Fensterlicht'), `Abbreviation z.B. broke sentence: ${JSON.stringify(deLines)}`);

  const formattedRu = formatBeatForReadability(ruParagraph, { locale: 'ru-RU' });
  assert.equal(formattedRu.split('\n\n').length, 3);
});

test('spokenCraftLinter counts Russian Cyrillic words accurately, calibrates WPM, and gates English slop lists', () => {
  const ruScript =
    'Перестань снимать длинные вступления. Покажи главный результат в первые три секунды. Тогда зритель досмотрит ролик до конца и сохранит его себе.';
  const lintRu = lintSpokenScript({
    text: ruScript,
    targetDurationSec: 15,
    language: 'ru',
  });
  assert.equal(lintRu.language, 'ru');
  assert.ok(lintRu.wordCount >= 20, `Expected >= 20 Cyrillic words, got ${lintRu.wordCount}`);
  assert.equal(lintRu.wpm, 135);
  assert.equal(lintRu.tier1Hits.length, 0);
  assert.equal(lintRu.pacingStatus, 'on_budget');

  // Auto-detects Cyrillic even if language option is omitted
  const lintAutoRu = lintSpokenScript({ text: ruScript, targetDurationSec: 15 });
  assert.equal(lintAutoRu.language, 'ru');
  assert.equal(lintAutoRu.wordCount, lintRu.wordCount);

  // Spanish calibrated faster WPM (160 natural) and no English Tier-1 false triggers
  const lintEs = lintSpokenScript({
    text: 'Deja de perder los primeros tres segundos del vídeo con saludos largos. Empieza directo con el resultado visual.',
    language: 'es',
  });
  assert.equal(lintEs.wpm, 160);
  assert.equal(lintEs.tier1Hits.length, 0);
});

test('preFlightRubric localizes deterministic vetoes for non-English UI while preserving EN exact labels and Cyrillic evidence detection', () => {
  const lint = lintSpokenScript({ text: 'Short test script for verdict.', targetDurationSec: 10 });
  const lowScores = {
    hookScrollStop: 3,
    bridgeHandshake3to7s: 6,
    causalSpineAndPacing: 7,
    psychLeverageAndFunnelFit: 7,
    spokenCraftAndAntiSlop: 7,
    multimodalVisualSynergy: 7,
    payoffLoopAndCta: 7,
  };

  const enVerdict = computePreFlightVerdict(lowScores, lint, undefined, { uiLanguage: 'en' });
  assert.ok(enVerdict.vetoes.includes('HARD_VETO: Hook <= 4'));

  const ruVerdict = computePreFlightVerdict(lowScores, lint, undefined, { uiLanguage: 'ru' });
  assert.ok(ruVerdict.vetoes.includes(localizePreFlightVeto('HOOK_LE_4', 'ru')));
  assert.ok(/[\u0400-\u04FF]/.test(ruVerdict.vetoes[0]));

  const evidenceRu = classifyUserPushback('В последнем ролике удержание 78% и 14 заявок с этого хука');
  assert.equal(evidenceRu.pushbackType, 'NEW_VERIFIABLE_EVIDENCE');
});

test('VideoRadar 35% Local Language Blend: interleaving, thin-pool backfill, default smart_mix, and Russian triage admission', () => {
  const localPool = Array.from({ length: 10 }, (_, i) => ({
    shortcode: `LOC_${i + 1}`,
    lang: 'ru',
  }));
  const globalPool = Array.from({ length: 15 }, (_, i) => ({
    shortcode: `GLB_${i + 1}`,
    lang: 'en',
  }));

  // 12-item page at 35% -> exactly 4 local (33.3%, inside 30-40%) + 8 global, evenly spaced (indices 1, 4, 7, 10)
  const mixed = interleaveLocalAndGlobalReels(localPool, globalPool, 12, 0.35);
  assert.equal(mixed.length, 12);
  const localIndices = mixed
    .map((item, idx) => (item.lang === 'ru' ? idx : -1))
    .filter((idx) => idx >= 0);
  assert.equal(localIndices.length, 4);
  assert.deepEqual(localIndices, [1, 4, 7, 10]);
  // Zero consecutive local items & zero duplicates
  for (let i = 1; i < localIndices.length; i += 1) {
    assert.ok(localIndices[i] - localIndices[i - 1] > 1, 'Local reels should not cluster consecutively');
  }
  assert.equal(new Set(mixed.map((m) => m.shortcode)).size, 12);

  // Thin local pool (1 local reel) -> gracefully backfills remaining 11 slots from globalPool
  const thinMixed = interleaveLocalAndGlobalReels([localPool[0]], globalPool, 12, 0.35);
  assert.equal(thinMixed.length, 12);
  assert.equal(thinMixed.filter((m) => m.lang === 'ru').length, 1);
  assert.equal(thinMixed.filter((m) => m.lang === 'en').length, 11);
  assert.equal(new Set(thinMixed.map((m) => m.shortcode)).size, 12);

  // Default language mode rules
  const enDefault = resolveDefaultRadarLanguageConfig({ uiLanguage: 'en' });
  assert.equal(enDefault.languageMode, 'strict');
  assert.equal(enDefault.targetLocalCode, 'en');

  for (const lang of ['ru', 'ro', 'de'] as const) {
    const nonEnDefault = resolveDefaultRadarLanguageConfig({ uiLanguage: lang });
    assert.equal(nonEnDefault.languageMode, 'smart_mix');
    assert.equal(nonEnDefault.targetLocalCode, lang);
    assert.equal(nonEnDefault.localShareTarget, 0.35);
  }

  // Russian reel survives read-path triage when target is 'ru', still blocked on 'en'
  const ruReel = {
    shortcode: 'RU_TEST_1',
    username: 'filmmaker_ru',
    caption: 'Как выставить кинематографичный свет дома за 3 минуты без дорогого оборудования',
    views: 85000,
    likes: 4200,
    comments: 110,
  };
  const triageForRu = passesReadPathTriageFilter(ruReel, {
    targetNichePillars: ['Filmmaking'],
    targetLanguage: 'ru',
  });
  assert.equal(triageForRu.detectedLanguage, 'ru');
  assert.equal(triageForRu.allowed, true);

  const triageForEn = passesReadPathTriageFilter(ruReel, {
    targetNichePillars: ['Filmmaking'],
    targetLanguage: 'en',
  });
  assert.equal(triageForEn.allowed, false);
  assert.equal(triageForEn.rejectReason, 'language_mismatch');
});
