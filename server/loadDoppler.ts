import fs from 'node:fs';
import path from 'node:path';

export type DopplerLoadStatus = 'loaded' | 'skipped' | 'error';

export interface DopplerStatusResult {
  status: DopplerLoadStatus;
  loadedCount: number;
}

export interface LoadDopplerOptions {
  env?: Record<string, string | undefined>;
  dotEnvPath?: string | null;
  fetchFn?: typeof fetch;
  silent?: boolean;
}

const DOPPLER_DOWNLOAD_URL =
  'https://api.doppler.com/v3/configs/config/secrets/download?format=json';

function cleanDopplerValue(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return stripOuterQuotes(raw);
}

export function resolveDopplerToken(
  targetEnv: Record<string, string | undefined> = process.env
): string {
  const primary = cleanDopplerValue(targetEnv.DOPPLER_TOKEN);
  if (primary && !isPlaceholderEnvValue(primary)) return primary;
  const fallback = cleanDopplerValue(targetEnv.DOPPLER_API_TOKEN);
  if (fallback && !isPlaceholderEnvValue(fallback)) return fallback;
  return '';
}

export function isScopedDopplerServiceToken(token: string): boolean {
  return token.startsWith('dp.st.');
}

export function requiresDopplerProjectAndConfig(token: string): boolean {
  return (
    token.startsWith('dp.pt.') ||
    token.startsWith('dp.sa.') ||
    token.startsWith('dp.ct.')
  );
}

export function validateDopplerCredentials(
  token: string,
  targetEnv: Record<string, string | undefined> = process.env
): string | null {
  if (!token) return null;
  if (requiresDopplerProjectAndConfig(token)) {
    const project = cleanDopplerValue(targetEnv.DOPPLER_PROJECT);
    const config = cleanDopplerValue(targetEnv.DOPPLER_CONFIG);
    if (!project || !config) {
      return 'Personal/Service Account Doppler token requires DOPPLER_PROJECT and DOPPLER_CONFIG (or use a dp.st.* Service Token)';
    }
  }
  return null;
}

export function buildDopplerDownloadUrl(
  targetEnv: Record<string, string | undefined> = process.env,
  explicitToken?: string
): string {
  const token = cleanDopplerValue(explicitToken) || resolveDopplerToken(targetEnv);
  if (token && isScopedDopplerServiceToken(token)) {
    return DOPPLER_DOWNLOAD_URL;
  }
  const project = cleanDopplerValue(targetEnv.DOPPLER_PROJECT);
  const config = cleanDopplerValue(targetEnv.DOPPLER_CONFIG);
  if (project && config) {
    const params = new URLSearchParams({
      format: 'json',
      project,
      config,
    });
    return `https://api.doppler.com/v3/configs/config/secrets/download?${params.toString()}`;
  }
  return DOPPLER_DOWNLOAD_URL;
}

const DOPPLER_SECRET_DELETE_BASE_URL =
  'https://api.doppler.com/v3/configs/config/secret';
const DOPPLER_SECRETS_UPDATE_URL =
  'https://api.doppler.com/v3/configs/config/secrets';

const ALLOWED_SCRAPECREATORS_MUTATION_VAR_REGEX =
  /^(?:[A-Z0-9_]*_)?SCRAPE_?CREATORS?(?:_[A-Z0-9_]+)?$|^(?:SCRAPE|SC)_API_KEYS?(?:_[A-Z0-9_]+)?$/i;

const STRICT_DISALLOWED_SCRAPECREATORS_TOKENS = new Set([
  'URL',
  'URI',
  'ENDPOINT',
  'HEADER',
  'HEADERS',
  'SIGNATURE',
  'TIMEOUT',
  'HOST',
  'PORT',
  'ENABLED',
  'ENABLE',
  'DISABLED',
  'DISABLE',
  'DEBUG',
  'VERBOSE',
  'LOG',
  'LOGS',
  'RETRIES',
  'RETRY',
  'CONCURRENCY',
  'TTL',
  'INTERVAL',
  'COOLDOWN',
  'DELAY',
  'MS',
  'SEC',
  'SECONDS',
  'PROXY',
  'MOCK',
  'WEBHOOK',
  'ORIGIN',
  'DOMAIN',
  'REGION',
  'PATH',
  'DIR',
]);

const AMBIGUOUS_CONFIG_SCRAPECREATORS_TOKENS = new Set([
  'MODE',
  'DRY',
  'AGENT',
  'BUDGET',
  'COST',
  'STATUS',
  'HEALTH',
  'FLAG',
  'FEATURE',
  'VERSION',
  'LIMIT',
  'BATCH',
  'WINDOW',
  'EMAIL',
  'PROJECT',
  'CONFIG',
  'ENVIRONMENT',
  'ENV',
  'COUNT',
  'MAX',
  'MIN',
  'QUOTA',
  'RATE',
  'CACHE',
]);

const EXPLICIT_SECRET_KEY_TOKENS = new Set(['KEY', 'KEYS', 'TOKEN', 'TOKENS']);

/**
 * HARD SECURITY ALLOWLIST for any automated Doppler mutation (DELETE or UPDATE).
 * Strictly permits ONLY ScrapeCreators API key/token secret names (e.g. `SCRAPECREATORS_API_KEY*`,
 * `SCRAPECREATOR_API_KEY*`, `SCRAPE_CREATORS_KEY*`, `SCRAPECREATORS_TOKEN*`, `SCRAPE_API_KEY*`,
 * `SC_API_KEY*`, `SCRAPECREATORS_2`) and rejects all non-ScrapeCreators secrets and config vars.
 */
export function isAllowedScrapeCreatorsVarName(varName: string): boolean {
  if (typeof varName !== 'string') return false;
  const trimmed = varName.trim();
  if (!trimmed || trimmed !== varName) return false;
  const upper = trimmed.toUpperCase();
  if (!/^[A-Z][A-Z0-9_]*$/.test(upper)) return false;
  if (/^(VITE_|NEXT_PUBLIC_|PUBLIC_)/.test(upper)) return false;
  if (!ALLOWED_SCRAPECREATORS_MUTATION_VAR_REGEX.test(upper)) return false;

  const tokens = upper.split('_').filter(Boolean);
  const hasExplicitKeyToken = tokens.some((token) => EXPLICIT_SECRET_KEY_TOKENS.has(token));

  for (const token of tokens) {
    if (STRICT_DISALLOWED_SCRAPECREATORS_TOKENS.has(token)) {
      return false;
    }
    if (!hasExplicitKeyToken && AMBIGUOUS_CONFIG_SCRAPECREATORS_TOKENS.has(token)) {
      return false;
    }
  }
  return true;
}

export function buildDopplerSecretDeleteUrl(
  varName: string,
  targetEnv: Record<string, string | undefined> = process.env,
  explicitToken?: string
): string {
  const token = cleanDopplerValue(explicitToken) || resolveDopplerToken(targetEnv);
  const params = new URLSearchParams({ name: varName });
  if (!token || !isScopedDopplerServiceToken(token)) {
    const project = cleanDopplerValue(targetEnv.DOPPLER_PROJECT);
    const config = cleanDopplerValue(targetEnv.DOPPLER_CONFIG);
    if (project && config) {
      params.set('project', project);
      params.set('config', config);
    }
  }
  return `${DOPPLER_SECRET_DELETE_BASE_URL}?${params.toString()}`;
}

export function buildDopplerSecretsUpdatePayload(
  varName: string,
  value: string,
  targetEnv: Record<string, string | undefined> = process.env,
  explicitToken?: string
): Record<string, unknown> {
  const token = cleanDopplerValue(explicitToken) || resolveDopplerToken(targetEnv);
  const payload: Record<string, unknown> = {
    secrets: {
      [varName]: value,
    },
  };
  if (!token || !isScopedDopplerServiceToken(token)) {
    const project = cleanDopplerValue(targetEnv.DOPPLER_PROJECT);
    const config = cleanDopplerValue(targetEnv.DOPPLER_CONFIG);
    if (project && config) {
      payload.project = project;
      payload.config = config;
    }
  }
  return payload;
}

const DOPPLER_METADATA_KEYS = new Set([
  'DOPPLER_PROJECT',
  'DOPPLER_ENVIRONMENT',
  'DOPPLER_CONFIG',
]);

let latestDopplerStatus: DopplerStatusResult = {
  status: 'skipped',
  loadedCount: 0,
};

const latestDopplerSecrets = new Map<string, string>();

export function getDopplerStatus(): DopplerStatusResult {
  return { ...latestDopplerStatus };
}

export function getDopplerSecret(key: string): string | undefined {
  return latestDopplerSecrets.get(key);
}

function stripOuterQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isPlaceholderEnvValue(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = stripOuterQuotes(raw);
  if (!trimmed) return true;
  if (
    /^(MY_GEMINI_API_KEY|YOUR_GEMINI_API_KEY|YOUR_API_KEY|REPLACE_ME|CHANGE_ME|PLACEHOLDER|NONE|NULL|UNDEFINED|VALUE)$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^VALUE\s+or\s+\$\{\{[^}]+\}\}$/i.test(trimmed)) {
    return true;
  }
  if (/^\$\{\{?[^}]+\}?\}$/.test(trimmed)) {
    return true;
  }
  return /^<[^>]+>$/.test(trimmed);
}

function redactSecretSubstrings(text: string, token?: string): string {
  let out = String(text || 'Unknown error');
  if (token) {
    out = out.split(token).join('[REDACTED]');
  }
  out = out.replace(/dp\.(?:st|pt|sa|ct)\.[A-Za-z0-9._-]+/g, '[REDACTED]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

async function extractDopplerErrorMessage(
  response: Response,
  token: string
): Promise<string> {
  const prefix = `Doppler HTTP ${response.status}`;
  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    return prefix;
  }
  const trimmed = rawText.trim();
  if (!trimmed) return prefix;

  let detail = '';
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (Array.isArray(parsed.messages) && parsed.messages.length > 0) {
        detail = parsed.messages
          .map((m) => String(m ?? '').trim())
          .filter(Boolean)
          .join('; ');
      } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
        detail = parsed.message.trim();
      } else if (typeof parsed.error === 'string' && parsed.error.trim()) {
        detail = parsed.error.trim();
      }
    }
  } catch {
    detail = trimmed;
  }

  if (!detail) {
    detail = trimmed;
  }

  const safeDetail = redactSecretSubstrings(detail, token).slice(0, 300);
  return safeDetail ? `${prefix}: ${safeDetail}` : prefix;
}

/**
 * Lightweight `.env` parser that fills missing keys into `targetEnv` without
 * overwriting any already-set environment variables.
 */
export function parseAndApplyDotEnvFile(
  dotEnvPath: string,
  targetEnv: Record<string, string | undefined>
): number {
  if (!dotEnvPath || !fs.existsSync(dotEnvPath)) return 0;
  let content = '';
  try {
    content = fs.readFileSync(dotEnvPath, 'utf8');
  } catch {
    return 0;
  }

  let applied = 0;
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eqIndex + 1).trim();
    const hasDoubleQuotes = value.startsWith('"') && value.endsWith('"') && value.length >= 2;
    const hasSingleQuotes = value.startsWith("'") && value.endsWith("'") && value.length >= 2;
    if (hasDoubleQuotes) {
      value = value.slice(1, -1).replace(/\\n/g, '\n').replace(/\\r/g, '\r');
    } else if (hasSingleQuotes) {
      value = value.slice(1, -1);
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    if (!targetEnv[key]) {
      targetEnv[key] = value;
      applied += 1;
    }
  }
  return applied;
}

/**
 * Ensures Supabase credential aliases stay aligned regardless of whether Doppler
 * stores legacy (`SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY`) or modern
 * (`SUPABASE_SECRET_KEY` / `SUPABASE_PUBLISHABLE_KEY`) names.
 */
export function alignSupabaseEnvAliases(
  targetEnv: Record<string, string | undefined>
): void {
  if (!targetEnv.SUPABASE_SERVICE_ROLE_KEY && targetEnv.SUPABASE_SECRET_KEY) {
    targetEnv.SUPABASE_SERVICE_ROLE_KEY = targetEnv.SUPABASE_SECRET_KEY;
  } else if (!targetEnv.SUPABASE_SECRET_KEY && targetEnv.SUPABASE_SERVICE_ROLE_KEY) {
    targetEnv.SUPABASE_SECRET_KEY = targetEnv.SUPABASE_SERVICE_ROLE_KEY;
  }

  if (!targetEnv.SUPABASE_ANON_KEY && targetEnv.SUPABASE_PUBLISHABLE_KEY) {
    targetEnv.SUPABASE_ANON_KEY = targetEnv.SUPABASE_PUBLISHABLE_KEY;
  } else if (!targetEnv.SUPABASE_PUBLISHABLE_KEY && targetEnv.SUPABASE_ANON_KEY) {
    targetEnv.SUPABASE_PUBLISHABLE_KEY = targetEnv.SUPABASE_ANON_KEY;
  }
}

export async function loadDopplerSecrets(
  options?: LoadDopplerOptions
): Promise<DopplerStatusResult> {
  const targetEnv: Record<string, string | undefined> =
    options?.env ?? (process.env as Record<string, string | undefined>);
  const useDefaultEnv = options?.env === undefined;

  if (options?.dotEnvPath !== null) {
    const resolvedDotEnv =
      options?.dotEnvPath ?? path.resolve(process.cwd(), '.env');
    if (useDefaultEnv && options?.dotEnvPath === undefined) {
      try {
        await import('dotenv/config');
      } catch {
        // Fallback parser below still runs cleanly when dotenv is unavailable
      }
    }
    parseAndApplyDotEnvFile(resolvedDotEnv, targetEnv);
  }

  const token = resolveDopplerToken(targetEnv);
  if (!token) {
    alignSupabaseEnvAliases(targetEnv);
    const skipped: DopplerStatusResult = { status: 'skipped', loadedCount: 0 };
    if (useDefaultEnv) {
      latestDopplerStatus = skipped;
    }
    return skipped;
  }

  const credentialValidationError = validateDopplerCredentials(token, targetEnv);
  if (credentialValidationError) {
    if (!options?.silent) {
      console.warn(`[Doppler] ${credentialValidationError}`);
    }
    alignSupabaseEnvAliases(targetEnv);
    const errResult: DopplerStatusResult = { status: 'error', loadedCount: 0 };
    if (useDefaultEnv) {
      latestDopplerStatus = errResult;
    }
    return errResult;
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const dopplerUrl = buildDopplerDownloadUrl(targetEnv, token);

  try {
    const response = await fetchImpl(dopplerUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      const errMsg = await extractDopplerErrorMessage(response, token);
      if (!options?.silent) {
        console.warn(`[Doppler] Failed to hydrate secrets (${errMsg}).`);
      }
      alignSupabaseEnvAliases(targetEnv);
      const errResult: DopplerStatusResult = { status: 'error', loadedCount: 0 };
      if (useDefaultEnv) {
        latestDopplerStatus = errResult;
      }
      return errResult;
    }

    const parsed = (await response.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (!options?.silent) {
        console.warn('[Doppler] Unexpected secrets payload format.');
      }
      alignSupabaseEnvAliases(targetEnv);
      const errResult: DopplerStatusResult = { status: 'error', loadedCount: 0 };
      if (useDefaultEnv) {
        latestDopplerStatus = errResult;
      }
      return errResult;
    }

    let loadedCount = 0;
    if (useDefaultEnv) {
      latestDopplerSecrets.clear();
    }
    for (const [key, rawValue] of Object.entries(parsed as Record<string, unknown>)) {
      if (!key || DOPPLER_METADATA_KEYS.has(key)) continue;
      if (
        typeof rawValue !== 'string' &&
        typeof rawValue !== 'number' &&
        typeof rawValue !== 'boolean'
      ) {
        continue;
      }
      const value = stripOuterQuotes(String(rawValue));
      if (!value || isPlaceholderEnvValue(value)) continue;
      if (useDefaultEnv) {
        latestDopplerSecrets.set(key, value);
      }
      if (!targetEnv[key] || isPlaceholderEnvValue(targetEnv[key])) {
        targetEnv[key] = value;
        loadedCount += 1;
      }
    }

    alignSupabaseEnvAliases(targetEnv);

    if (!options?.silent) {
      console.log(`[Doppler] Hydrated ${loadedCount} secrets into server runtime.`);
    }

    const loadedResult: DopplerStatusResult = { status: 'loaded', loadedCount };
    if (useDefaultEnv) {
      latestDopplerStatus = loadedResult;
    }
    return loadedResult;
  } catch (err) {
    const safeMsg = redactSecretSubstrings(
      err instanceof Error ? err.message : String(err || 'Request failed'),
      token
    );
    if (!options?.silent) {
      console.warn(`[Doppler] Secrets hydration skipped due to error: ${safeMsg}`);
    }
    alignSupabaseEnvAliases(targetEnv);
    const errResult: DopplerStatusResult = { status: 'error', loadedCount: 0 };
    if (useDefaultEnv) {
      latestDopplerStatus = errResult;
    }
    return errResult;
  }
}

export interface RefreshDopplerOptions {
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  silent?: boolean;
  keyFilter?: (key: string) => boolean;
  overwriteExisting?: boolean;
  pruneMissingMatchingFilter?: boolean;
}

export interface RefreshDopplerResult {
  status: DopplerLoadStatus;
  secrets: Record<string, string>;
  updatedCount: number;
  prunedCount: number;
  error?: string | null;
  dopplerProject?: string | null;
  dopplerConfig?: string | null;
  totalDopplerSecretCount?: number;
  unmatchedScrapeVarNames?: string[];
}

/**
 * Runtime Doppler refresh helper that fetches current secrets from Doppler without touching `.env`
 * and optionally overwrites/prunes a filtered subset (e.g., ScrapeCreators key rotation).
 */
export async function refreshDopplerSecrets(
  options?: RefreshDopplerOptions
): Promise<RefreshDopplerResult> {
  const targetEnv: Record<string, string | undefined> =
    options?.env ?? (process.env as Record<string, string | undefined>);
  const useDefaultEnv = options?.env === undefined;
  const token = resolveDopplerToken(targetEnv);

  if (!token) {
    return {
      status: 'skipped',
      secrets: {},
      updatedCount: 0,
      prunedCount: 0,
      error: null,
    };
  }

  const credentialValidationError = validateDopplerCredentials(token, targetEnv);
  if (credentialValidationError) {
    if (!options?.silent) {
      console.warn(`[Doppler] ${credentialValidationError}`);
    }
    return {
      status: 'error',
      secrets: {},
      updatedCount: 0,
      prunedCount: 0,
      error: credentialValidationError,
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.max(500, Math.round(options.timeoutMs))
      : 5000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const dopplerUrl = buildDopplerDownloadUrl(targetEnv, token);

  try {
    const response = await fetchImpl(dopplerUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      const msg = await extractDopplerErrorMessage(response, token);
      if (!options?.silent) {
        console.warn(`[Doppler] ${msg}.`);
      }
      return {
        status: 'error',
        secrets: {},
        updatedCount: 0,
        prunedCount: 0,
        error: msg,
      };
    }

    const parsed = (await response.json().catch(() => null)) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      const msg = 'Doppler returned an unexpected payload.';
      if (!options?.silent) {
        console.warn(`[Doppler] ${msg}`);
      }
      return {
        status: 'error',
        secrets: {},
        updatedCount: 0,
        prunedCount: 0,
        error: msg,
      };
    }

    const parsedRecord = parsed as Record<string, unknown>;
    const dopplerProject =
      typeof parsedRecord.DOPPLER_PROJECT === 'string' && parsedRecord.DOPPLER_PROJECT.trim()
        ? stripOuterQuotes(parsedRecord.DOPPLER_PROJECT)
        : null;
    const dopplerConfig =
      typeof parsedRecord.DOPPLER_CONFIG === 'string' && parsedRecord.DOPPLER_CONFIG.trim()
        ? stripOuterQuotes(parsedRecord.DOPPLER_CONFIG)
        : null;

    const secrets: Record<string, string> = {};
    const unmatchedScrapeVarNames: string[] = [];
    let totalDopplerSecretCount = 0;
    for (const [key, rawValue] of Object.entries(parsedRecord)) {
      if (!key || DOPPLER_METADATA_KEYS.has(key)) continue;
      if (
        typeof rawValue !== 'string' &&
        typeof rawValue !== 'number' &&
        typeof rawValue !== 'boolean'
      ) {
        continue;
      }
      const value = stripOuterQuotes(String(rawValue));
      if (!value || isPlaceholderEnvValue(value)) continue;
      totalDopplerSecretCount += 1;
      if (useDefaultEnv) {
        latestDopplerSecrets.set(key, value);
      }
      if (!options?.keyFilter || options.keyFilter(key)) {
        secrets[key] = value;
      } else if (/SCRAPE|CREATOR/i.test(key)) {
        unmatchedScrapeVarNames.push(key);
      }
    }

    let prunedCount = 0;
    const matchedSecretCount = Object.keys(secrets).length;
    if (options?.pruneMissingMatchingFilter && options?.keyFilter && matchedSecretCount > 0) {
      for (const existingKey of Object.keys(targetEnv)) {
        if (!options.keyFilter(existingKey)) continue;
        if (!(existingKey in secrets)) {
          delete targetEnv[existingKey];
          prunedCount += 1;
        }
      }
    }

    let updatedCount = 0;
    for (const [key, value] of Object.entries(secrets)) {
      const shouldSet = options?.overwriteExisting
        ? targetEnv[key] !== value
        : !targetEnv[key] || isPlaceholderEnvValue(targetEnv[key]);
      if (shouldSet) {
        targetEnv[key] = value;
        updatedCount += 1;
      }
    }

    if (useDefaultEnv) {
      latestDopplerStatus = {
        status: 'loaded',
        loadedCount: Math.max(latestDopplerStatus.loadedCount, latestDopplerSecrets.size),
      };
    }

    return {
      status: 'loaded',
      secrets,
      updatedCount,
      prunedCount,
      error: null,
      dopplerProject,
      dopplerConfig,
      totalDopplerSecretCount,
      ...(unmatchedScrapeVarNames.length > 0 ? { unmatchedScrapeVarNames } : {}),
    };
  } catch (err) {
    const safeMsg = redactSecretSubstrings(
      err instanceof Error ? err.message : String(err || 'Request failed'),
      token
    );
    if (!options?.silent) {
      console.warn(`[Doppler] Runtime refresh failed: ${safeMsg}`);
    }
    return {
      status: 'error',
      secrets: {},
      updatedCount: 0,
      prunedCount: 0,
      error: safeMsg,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface DopplerSecretMutationOptions {
  name: string;
  env?: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  silent?: boolean;
}

export interface DopplerSecretUpdateOptions extends DopplerSecretMutationOptions {
  value: string;
}

export interface DopplerSecretMutationResult {
  ok: boolean;
  deleted?: boolean;
  updated?: boolean;
  alreadyMissing?: boolean;
  blocked: boolean;
  readOnly: boolean;
  status: number | null;
  error: string | null;
}

/**
 * Deletes a single ScrapeCreators key secret in Doppler.
 * HARD SECURITY ALLOWLIST: Refuses ANY secret name that does not match
 * `isAllowedScrapeCreatorsVarName(name)` (`/^SCRAPE_?CREATORS.*KEY/i`, excluding metadata vars).
 * Handles 404 as cleanly deleted and 401/403 read-only tokens without throwing.
 */
export async function deleteDopplerSecret(
  options: DopplerSecretMutationOptions
): Promise<DopplerSecretMutationResult> {
  const name = String(options?.name ?? '');
  if (!isAllowedScrapeCreatorsVarName(name)) {
    const err = `Refused to delete non-allowlisted Doppler secret "${name || '(empty)'}". Only ScrapeCreators API key vars may be auto-pruned.`;
    if (!options?.silent) {
      console.warn(`[Doppler] ${err}`);
    }
    return {
      ok: false,
      deleted: false,
      blocked: true,
      readOnly: false,
      status: null,
      error: err,
    };
  }

  const targetEnv: Record<string, string | undefined> =
    options?.env ?? (process.env as Record<string, string | undefined>);
  const useDefaultEnv = options?.env === undefined;
  const token = resolveDopplerToken(targetEnv);

  if (!token) {
    return {
      ok: false,
      deleted: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: 'DOPPLER_TOKEN not configured',
    };
  }

  const credentialValidationError = validateDopplerCredentials(token, targetEnv);
  if (credentialValidationError) {
    return {
      ok: false,
      deleted: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: credentialValidationError,
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.max(500, Math.round(options.timeoutMs))
      : 5000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = buildDopplerSecretDeleteUrl(name, targetEnv, token);

  try {
    const response = await fetchImpl(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 404) {
      if (useDefaultEnv) {
        latestDopplerSecrets.delete(name);
      }
      return {
        ok: true,
        deleted: true,
        alreadyMissing: true,
        blocked: false,
        readOnly: false,
        status: 404,
        error: null,
      };
    }

    if (response.ok) {
      if (useDefaultEnv) {
        latestDopplerSecrets.delete(name);
      }
      return {
        ok: true,
        deleted: true,
        alreadyMissing: false,
        blocked: false,
        readOnly: false,
        status: response.status,
        error: null,
      };
    }

    const msg = await extractDopplerErrorMessage(response, token);
    const readOnly = response.status === 401 || response.status === 403;
    if (!options?.silent) {
      console.warn(`[Doppler] Secret delete failed for ${name} (${msg}).`);
    }
    return {
      ok: false,
      deleted: false,
      blocked: false,
      readOnly,
      status: response.status,
      error: msg,
    };
  } catch (err) {
    const safeMsg = redactSecretSubstrings(
      err instanceof Error ? err.message : String(err || 'Request failed'),
      token
    );
    if (!options?.silent) {
      console.warn(`[Doppler] Secret delete error for ${name}: ${safeMsg}`);
    }
    return {
      ok: false,
      deleted: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: safeMsg,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Updates a single ScrapeCreators list secret in Doppler (e.g., stripping a dead key out of
 * `SCRAPECREATORS_API_KEYS` while keeping remaining working keys intact).
 * HARD SECURITY ALLOWLIST: Refuses ANY secret name outside `isAllowedScrapeCreatorsVarName(name)`.
 */
export async function updateDopplerSecret(
  options: DopplerSecretUpdateOptions
): Promise<DopplerSecretMutationResult> {
  const name = String(options?.name ?? '');
  if (!isAllowedScrapeCreatorsVarName(name)) {
    const err = `Refused to update non-allowlisted Doppler secret "${name || '(empty)'}". Only ScrapeCreators API key vars may be auto-pruned.`;
    if (!options?.silent) {
      console.warn(`[Doppler] ${err}`);
    }
    return {
      ok: false,
      updated: false,
      blocked: true,
      readOnly: false,
      status: null,
      error: err,
    };
  }

  const targetEnv: Record<string, string | undefined> =
    options?.env ?? (process.env as Record<string, string | undefined>);
  const useDefaultEnv = options?.env === undefined;
  const token = resolveDopplerToken(targetEnv);

  if (!token) {
    return {
      ok: false,
      updated: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: 'DOPPLER_TOKEN not configured',
    };
  }

  const credentialValidationError = validateDopplerCredentials(token, targetEnv);
  if (credentialValidationError) {
    return {
      ok: false,
      updated: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: credentialValidationError,
    };
  }

  const fetchImpl = options?.fetchFn ?? fetch;
  const timeoutMs =
    typeof options?.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? Math.max(500, Math.round(options.timeoutMs))
      : 5000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const payload = buildDopplerSecretsUpdatePayload(name, options.value, targetEnv, token);

  try {
    const response = await fetchImpl(DOPPLER_SECRETS_UPDATE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (response.ok) {
      if (useDefaultEnv) {
        latestDopplerSecrets.set(name, options.value);
      }
      return {
        ok: true,
        updated: true,
        blocked: false,
        readOnly: false,
        status: response.status,
        error: null,
      };
    }

    const msg = await extractDopplerErrorMessage(response, token);
    const readOnly = response.status === 401 || response.status === 403;
    if (!options?.silent) {
      console.warn(`[Doppler] Secret update failed for ${name} (${msg}).`);
    }
    return {
      ok: false,
      updated: false,
      blocked: false,
      readOnly,
      status: response.status,
      error: msg,
    };
  } catch (err) {
    const safeMsg = redactSecretSubstrings(
      err instanceof Error ? err.message : String(err || 'Request failed'),
      token
    );
    if (!options?.silent) {
      console.warn(`[Doppler] Secret update error for ${name}: ${safeMsg}`);
    }
    return {
      ok: false,
      updated: false,
      blocked: false,
      readOnly: false,
      status: null,
      error: safeMsg,
    };
  } finally {
    clearTimeout(timer);
  }
}
