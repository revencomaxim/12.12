import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_LOCALIZED_FILES,
  SPRINT2_LOCALIZED_FILES,
  scanFilesForI18nLeaks,
} from '../scripts/check-i18n-leaks.ts';
import {
  parseNamespacedKey,
  resolveNestedKey,
  tFromDict,
} from '../src/i18n/i18nEngine.ts';
import {
  localizeRateLimitBucketLabel,
  localizeServerError,
} from './requestLanguage.ts';
import { SUPPORTED_UI_LANGUAGES } from '../src/i18n/supportedLanguages.ts';

const ROOT_DIR = process.cwd();

function loadLocaleJson(lang: string, ns: string): Record<string, unknown> {
  const filePath = path.resolve(ROOT_DIR, 'src/i18n/locales', lang, `${ns}.json`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
}

function flattenLeaves(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flattenLeaves(v as Record<string, unknown>, full));
    } else if (typeof v === 'string') {
      out[full] = v;
    }
  }
  return out;
}

test('Sprint i18n-2: AST leak scanner reports 0 hardcoded untranslated strings across all Sprint 1 + Sprint 2 TSX files', () => {
  assert.ok(SPRINT2_LOCALIZED_FILES.length >= 18);
  const leaks = scanFilesForI18nLeaks(ROOT_DIR, ALL_LOCALIZED_FILES);
  assert.deepEqual(leaks, []);
});

test('Sprint i18n-2: en/workspace.json and en/settings.json are non-empty and all static keys used in Sprint 2 resolve cleanly', () => {
  const workspaceEn = loadLocaleJson('en', 'workspace');
  const settingsEn = loadLocaleJson('en', 'settings');
  const commonEn = loadLocaleJson('en', 'common');
  const publicEn = loadLocaleJson('en', 'public');

  const workspaceFlat = flattenLeaves(workspaceEn);
  const settingsFlat = flattenLeaves(settingsEn);
  assert.ok(Object.keys(workspaceFlat).length >= 900);
  assert.ok(Object.keys(settingsFlat).length >= 600);

  for (const [k, v] of [...Object.entries(workspaceFlat), ...Object.entries(settingsFlat)]) {
    assert.ok(v.trim().length > 0, `Empty English translation for key: ${k}`);
  }

  const dicts: Record<string, Record<string, unknown>> = {
    workspace: workspaceEn,
    settings: settingsEn,
    common: commonEn,
    public: publicEn,
  };

  const filesToScan = [
    ...SPRINT2_LOCALIZED_FILES,
    'src/components/layout/workspaceNavigation.ts',
    'src/utils/directorGuidanceEngine.ts',
    'src/utils/creatorMasteryProfile.ts',
    'src/utils/newcomerGuideModel.ts',
  ];

  const missing: Array<{ file: string; key: string }> = [];
  const keyRe = /\bt\(\s*['"]([a-zA-Z0-9_.:-]+)['"]/g;
  for (const rel of filesToScan) {
    const src = fs.readFileSync(path.resolve(ROOT_DIR, rel), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = keyRe.exec(src)) !== null) {
      const rawKey = m[1];
      if (!rawKey.includes('.') && !rawKey.includes(':')) continue;
      const { ns, key } = parseNamespacedKey(rawKey);
      let found: string | null = null;
      if (ns && dicts[ns]) {
        found = resolveNestedKey(dicts[ns], key);
      } else {
        for (const dict of Object.values(dicts)) {
          const v = resolveNestedKey(dict, key);
          if (v !== null) {
            found = v;
            break;
          }
        }
      }
      if (found === null) {
        missing.push({ file: rel, key: rawKey });
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('Sprint i18n-2: parseNamespacedKey & tFromDict support workspace: and settings: prefixes cleanly', () => {
  const settingsEn = loadLocaleJson('en', 'settings');
  assert.deepEqual(parseNamespacedKey('settings:studioSettings.doneBtn'), {
    ns: 'settings',
    key: 'studioSettings.doneBtn',
  });
  assert.equal(tFromDict('en', settingsEn, 'settings:studioSettings.doneBtn'), 'Done');
});

test('Sprint i18n-2: server-only billing, credit, and rate-limit error codes localize across all 8 languages without bloating common.json', () => {
  const commonEn = loadLocaleJson('en', 'common') as { errors?: Record<string, string> };
  assert.equal(commonEn.errors?.STRIPE_NOT_CONFIGURED, undefined);
  assert.equal(commonEn.errors?.NO_STRIPE_CUSTOMER, undefined);
  assert.equal(commonEn.errors?.FAIR_USE_RATE_LIMITED, undefined);
  assert.equal(commonEn.errors?.UNSUPPORTED_SUBSCRIPTION_PLAN, undefined);

  const codes: Array<{ code: string; params?: Record<string, string | number> }> = [
    { code: 'INSUFFICIENT_CREDITS', params: { remaining: 1, required: 5 } },
    { code: 'PLAN_UPGRADE_REQUIRED', params: { requiredPlan: 'Starter' } },
    { code: 'RATE_LIMITED', params: { bucket: 'AI Script Studio', retryAfterSeconds: 45 } },
    { code: 'RATE_LIMITED_DAY', params: { bucket: 'AI Script Studio', retryAfterSeconds: 120 } },
    { code: 'FAIR_USE_RATE_LIMITED', params: { limit: 30, retryAfterSeconds: 60 } },
    { code: 'BILLING_UNAVAILABLE' },
    { code: 'STRIPE_NOT_CONFIGURED' },
    { code: 'NO_CREDITS_CHARGED' },
  ];

  for (const lang of SUPPORTED_UI_LANGUAGES) {
    for (const { code, params } of codes) {
      const payload = localizeServerError(code, lang, 'fallback', params);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, code);
      assert.ok(payload.error.trim().length > 0, `Empty error for ${code} in ${lang}`);
      assert.notEqual(payload.error, 'fallback', `Fell back for ${code} in ${lang}`);
      if (lang === 'ru') {
        assert.match(payload.error, /[\u0400-\u04FF]/, `Expected Cyrillic for ${code} in ru`);
      }
    }
    const bucketLabel = localizeRateLimitBucketLabel('script', lang);
    assert.ok(bucketLabel.trim().length > 0, `Empty bucket label for ${lang}`);
  }
});
