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

    const secrets: Record<string, string> = {};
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
      if (!options?.keyFilter || options.keyFilter(key)) {
        secrets[key] = value;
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
