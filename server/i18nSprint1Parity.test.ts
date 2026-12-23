import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SUPPORTED_UI_LANGUAGES,
  UI_LANGUAGE_META,
  type UiLanguage,
} from '../src/i18n/supportedLanguages.ts';
import {
  tFromDict,
  type TranslationDict,
} from '../src/i18n/i18nEngine.ts';
import {
  getLocalizedNicheLabel,
  resolveCanonicalNicheId,
} from '../src/i18n/nicheLabels.ts';
import {
  SPRINT1_LOCALIZED_FILES,
  scanFilesForI18nLeaks,
} from '../scripts/check-i18n-leaks.ts';
import {
  buildOnboardingAnalyzeViralPrompt,
  buildOnboardingSynthesizePrompt,
} from '../src/routes/onboardingRoutes.ts';
import { buildBrandAnalysisPrompt } from './onboardingBrandAnalysis.ts';
import { buildWinnerExtractionPrompt } from './onboardingWinners.ts';
import { localizeServerError } from './requestLanguage.ts';
import { sanitizeCreatorProfilePayload } from '../src/utils/onboardingUtils.ts';
import { buildCoreToolTourSteps } from '../src/utils/newcomerGuideModel.ts';

const ROOT_DIR = process.cwd();
const LOCALES_DIR = path.resolve(ROOT_DIR, 'src/i18n/locales');

function loadLocaleJson(lang: UiLanguage, ns: 'common' | 'public'): TranslationDict {
  const filePath = path.join(LOCALES_DIR, lang, `${ns}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as TranslationDict;
}

function flattenStringLeaves(obj: TranslationDict, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      out.set(fullKey, v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [subK, subV] of flattenStringLeaves(v as TranslationDict, fullKey)) {
        out.set(subK, subV);
      }
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  const found = new Set<string>();
  const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value)) !== null) {
    found.add(m[1]);
  }
  return Array.from(found).sort();
}

function countAlphabeticWords(value: string): number {
  const stripped = value
    .replace(/\{\{[^}]+\}\}/g, ' ')
    .replace(/\{[a-zA-Z0-9_]+,\s*plural,/g, ' ')
    .replace(/\b(?:zero|one|two|few|many|other)\s*\{/g, ' ');
  const matches = stripped.match(/\p{L}{2,}/gu);
  return matches ? matches.length : 0;
}

test('Sprint i18n-1: all 8 languages have 100% key and placeholder parity across common.json and public.json', () => {
  for (const ns of ['common', 'public'] as const) {
    const enLeaves = flattenStringLeaves(loadLocaleJson('en', ns));
    assert.ok(enLeaves.size > 40, `Expected substantial ${ns}.json key count (got ${enLeaves.size})`);

    for (const lang of SUPPORTED_UI_LANGUAGES) {
      const leaves = flattenStringLeaves(loadLocaleJson(lang, ns));
      const missing: string[] = [];
      const extra: string[] = [];
      const empty: string[] = [];
      const placeholderMismatches: string[] = [];

      for (const [k, enVal] of enLeaves) {
        if (!leaves.has(k)) {
          missing.push(k);
          continue;
        }
        const val = leaves.get(k)!;
        if (!val.trim()) {
          empty.push(k);
          continue;
        }
        const enPh = extractPlaceholders(enVal);
        const langPh = extractPlaceholders(val);
        if (JSON.stringify(enPh) !== JSON.stringify(langPh)) {
          placeholderMismatches.push(`${k}: expected ${enPh.join(',')} got ${langPh.join(',')}`);
        }
      }
      for (const k of leaves.keys()) {
        if (!enLeaves.has(k)) extra.push(k);
      }

      assert.deepEqual(missing, [], `[${lang}/${ns}] Missing keys: ${missing.join(', ')}`);
      assert.deepEqual(extra, [], `[${lang}/${ns}] Extra keys: ${extra.join(', ')}`);
      assert.deepEqual(empty, [], `[${lang}/${ns}] Empty values: ${empty.join(', ')}`);
      assert.deepEqual(
        placeholderMismatches,
        [],
        `[${lang}/${ns}] Placeholder mismatches: ${placeholderMismatches.join('; ')}`
      );
    }
  }
});

test('Sprint i18n-1: non-EN locales contain zero untranslated >=4-word English sentences in common.json and public.json', () => {
  const EXEMPT_KEYS = new Set([
    // Proper-noun / brand / statutory identifiers allowed to match
    'plurals.reels',
    'public.router.titles.impressum',
    'public.legal.impressum.eyebrow',
    'public.legal.privacy.eyebrow',
    'public.legal.terms.eyebrow',
    'public.legal.withdraw.eyebrow',
    'public.auth.namePlaceholder',
    'public.legal.withdraw.fullNamePlaceholder',
    'public.onboarding.winners.manualUrlPlaceholder',
    'public.onboarding.guided.handlePlaceholderYt',
    'public.onboarding.guided.handlePlaceholderTt',
    'public.onboarding.guided.handlePlaceholderWeb',
  ]);

  for (const ns of ['common', 'public'] as const) {
    const enLeaves = flattenStringLeaves(loadLocaleJson('en', ns));
    for (const lang of SUPPORTED_UI_LANGUAGES) {
      if (lang === 'en') continue;
      const leaves = flattenStringLeaves(loadLocaleJson(lang, ns));
      const identicalLong: string[] = [];
      for (const [key, enVal] of enLeaves) {
        if (EXEMPT_KEYS.has(key)) continue;
        if (countAlphabeticWords(enVal) < 4) continue;
        const val = leaves.get(key);
        if (val === enVal) {
          identicalLong.push(`${key} = "${val}"`);
        }
      }
      assert.deepEqual(
        identicalLong,
        [],
        `[${lang}/${ns}] Untranslated English strings found:\n${identicalLong.join('\n')}`
      );
    }
  }
});

test('Sprint i18n-1: en/public.json landing copy respects all banned marketing regex guards', () => {
  const enPublic = loadLocaleJson('en', 'public');
  const landingOnly = (enPublic.public as TranslationDict).landing as TranslationDict;
  const landingBlob = JSON.stringify(landingOnly);

  const bannedPatterns: Array<{ name: string; re: RegExp }> = [
    { name: 'unlock*', re: /\bunlock(?:s|ed|ing)?\b/i },
    { name: 'seamless', re: /\bseamless\b/i },
    { name: 'supercharge', re: /\bsupercharge\b/i },
    { name: 'elevate', re: /\belevate\b/i },
    { name: 'unleash', re: /\bunleash\b/i },
    { name: '10x', re: /\b10x\b/i },
    { name: 'game-changer', re: /\bgame-?changer\b/i },
    { name: '7-day free trial', re: /7-day free trial/i },
    { name: 'credit rollover', re: /credit rollover/i },
    { name: 'USD dollar price', re: /\$\d/ },
    { name: 'legacy amber hex', re: /#E89D3C/i },
  ];

  for (const { name, re } of bannedPatterns) {
    assert.equal(
      re.test(landingBlob),
      false,
      `en/public.json landing copy violated banned pattern "${name}"`
    );
  }
});

test('Sprint i18n-1: ICU plural forms work natively across English, Romanian, and Cyrillic Russian', () => {
  const enCommon = loadLocaleJson('en', 'common');
  const roCommon = loadLocaleJson('ro', 'common');
  const ruCommon = loadLocaleJson('ru', 'common');

  assert.equal(tFromDict('en', enCommon, 'plurals.winners', { count: 1 }), '1 analyzed winner');
  assert.equal(tFromDict('en', enCommon, 'plurals.winners', { count: 3 }), '3 analyzed winners');

  const ro1 = tFromDict('ro', roCommon, 'plurals.winners', { count: 1 });
  const ro3 = tFromDict('ro', roCommon, 'plurals.winners', { count: 3 });
  assert.ok(ro1.includes('1') && ro3.includes('3') && ro1 !== ro3);

  const ru1 = tFromDict('ru', ruCommon, 'plurals.winners', { count: 1 });
  const ru2 = tFromDict('ru', ruCommon, 'plurals.winners', { count: 2 });
  const ru5 = tFromDict('ru', ruCommon, 'plurals.winners', { count: 5 });
  assert.match(ru1, /\p{Script=Cyrillic}/u);
  assert.match(ru2, /\p{Script=Cyrillic}/u);
  assert.match(ru5, /\p{Script=Cyrillic}/u);
  assert.notEqual(ru1.replace(/\d+/g, ''), ru2.replace(/\d+/g, ''));
  assert.notEqual(ru2.replace(/\d+/g, ''), ru5.replace(/\d+/g, ''));
});

test('Sprint i18n-1: AST i18n leak scanner reports 0 hardcoded untranslated strings across all 17 localized TSX files', () => {
  assert.equal(SPRINT1_LOCALIZED_FILES.length, 17);
  const leaks = scanFilesForI18nLeaks(ROOT_DIR, SPRINT1_LOCALIZED_FILES);
  assert.deepEqual(
    leaks,
    [],
    `Found ${leaks.length} i18n leak(s):\n${leaks
      .map((l) => `  ${l.file}:${l.line}:${l.column} [${l.kind}${l.attrName ? `:${l.attrName}` : ''}] "${l.text}"`)
      .join('\n')}`
  );
});

test('Sprint i18n-1: canonical niche mapping stays canonical across en -> ru -> de and preserves Cyrillic custom niches', () => {
  const enCommon = loadLocaleJson('en', 'common');
  const deCommon = loadLocaleJson('de', 'common');
  const ruCommon = loadLocaleJson('ru', 'common');

  assert.equal(resolveCanonicalNicheId('Fitness & Performance'), 'fitness');
  assert.equal(resolveCanonicalNicheId('filmmaking'), 'filmmaking');
  assert.equal(resolveCanonicalNicheId('Кулинария и рецепты'), null);

  const enFitness = getLocalizedNicheLabel('Fitness & Performance', (k) =>
    tFromDict('en', enCommon, k)
  );
  const deFitness = getLocalizedNicheLabel('Fitness & Performance', (k) =>
    tFromDict('de', deCommon, k)
  );
  const ruFitness = getLocalizedNicheLabel('Fitness & Performance', (k) =>
    tFromDict('ru', ruCommon, k)
  );

  assert.equal(enFitness, 'Fitness & Performance');
  assert.ok(deFitness !== enFitness && deFitness.length > 3);
  assert.match(ruFitness, /\p{Script=Cyrillic}/u);

  const customCyrillic = 'Домашняя выпечка на закваске';
  assert.equal(
    getLocalizedNicheLabel(customCyrillic, (k) => tFromDict('ru', ruCommon, k)),
    customCyrillic
  );
  assert.equal(
    getLocalizedNicheLabel(customCyrillic, (k) => tFromDict('de', deCommon, k)),
    customCyrillic
  );
});

test('Sprint i18n-1: all 4 onboarding AI prompt builders inject native language directives across all 8 languages', () => {
  const profile = sanitizeCreatorProfilePayload({
    niche: 'Filmmaking & Video',
    businessType: 'solo-creator',
    primaryGrowthObjective: 'followers-subscribers',
    currentBottleneck: 'opening-hooks',
  });

  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const meta = UI_LANGUAGE_META[lang];
    const viralPrompt = buildOnboardingAnalyzeViralPrompt({
      nicheLabel: 'Filmmaking',
      occupationsSkills: ['Filmmaker'],
      videosPromptBlock: 'WINNER #1: "1-lamp desk setup"',
      uiLanguage: lang,
    });
    const synthPrompt = buildOnboardingSynthesizePrompt({
      baseProfile: profile,
      presetLabel: 'Filmmaking',
      selectedNichesList: ['Filmmaking'],
      occupationsList: ['Filmmaker'],
      businessModelsList: ['Personal Brand / Creator'],
      brandVoicesList: ['Direct & Zero-Fluff'],
      includesFilmmaking: true,
      viralBlock: '(none)',
      linksBlock: '(none)',
      uiLanguage: lang,
    });
    const brandPrompt = buildBrandAnalysisPrompt({
      signals: {
        platform: 'instagram',
        resolvedHandle: 'creator_test',
        resolvedUrl: 'https://instagram.com/creator_test',
        displayName: 'Creator Test',
        bio: 'Short-form creator',
        followers: 12000,
        isPrivate: false,
        posts: [],
        websiteSnippets: [],
        hasSufficientPublicData: true,
      },
      optionalContext: 'I teach lighting on a budget',
      uiLanguage: lang,
    });
    const winnerPrompt = buildWinnerExtractionPrompt({
      sourceType: 'video_url',
      platform: 'instagram',
      sourceShortcode: 'ABC123',
      sourceUrl: 'https://instagram.com/reel/ABC123/',
      titleHint: 'Desk lamp hook',
      transcript: 'Turn off your ceiling light before you hit record.',
      caption: 'Lighting test',
      views: 150000,
      likes: 8200,
      comments: 190,
      outlierScore: 4.5,
      durationSec: 28,
      analysisSource: 'transcript_only',
      dna: { niche: 'Filmmaking' },
      uiLanguage: lang,
    });

    for (const [label, prompt] of [
      ['analyze-viral', viralPrompt],
      ['synthesize', synthPrompt],
      ['analyze-brand', brandPrompt],
      ['analyze-winner', winnerPrompt],
    ] as const) {
      assert.ok(
        prompt.includes(`[LANG=${meta.englishName} (${meta.code})]`),
        `[${lang}] ${label} prompt missing directive for ${meta.englishName}`
      );
      if (lang !== 'en') {
        assert.ok(
          prompt.includes(meta.nativeName),
          `[${lang}] ${label} prompt missing native name "${meta.nativeName}"`
        );
      }
    }
  }
});

test('Sprint i18n-1: newcomerGuideModel returns 6 localized tour steps across all 8 launch languages', () => {
  const enHeadlines = buildCoreToolTourSteps('en').map((s) => s.headline);
  for (const lang of SUPPORTED_UI_LANGUAGES) {
    const steps = buildCoreToolTourSteps(lang);
    assert.equal(steps.length, 6, `[${lang}] expected 6 tour steps`);
    if (lang !== 'en') {
      assert.notEqual(
        steps[0].headline,
        enHeadlines[0],
        `[${lang}] tour step 1 headline must be localized`
      );
    }
    if (lang === 'ru') {
      assert.match(steps[0].headline, /\p{Script=Cyrillic}/u);
    }
  }
});

test('Sprint i18n-1: backend error codes for guest auth, legal withdrawal, and onboarding localize natively in DE and RU', () => {
  const codes = [
    'GUEST_INVALID_ORIGIN',
    'GUEST_RATE_LIMITED',
    'WITHDRAWAL_RATE_LIMITED',
    'WITHDRAWAL_INVALID_EMAIL',
    'ONBOARDING_INSUFFICIENT_DATA',
    'ONBOARDING_ANALYZE_FAILED',
    'ONBOARDING_NO_REELS',
  ];

  for (const code of codes) {
    const en = localizeServerError(code, 'en', 'fallback').error;
    const de = localizeServerError(code, 'de', 'fallback').error;
    const ru = localizeServerError(code, 'ru', 'fallback').error;
    assert.notEqual(de, en, `[${code}] German error should differ from English`);
    assert.match(ru, /\p{Script=Cyrillic}/u, `[${code}] Russian error should contain Cyrillic`);
  }
});
