import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';
import { isSupabaseStudioConfigured } from './supabaseStudioStore.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD &&
      process.env.SQL_DB_NAME
  );
}

export function isStudioSyncBackendConfigured(): boolean {
  return isCloudSqlConfigured() || isSupabaseStudioConfigured();
}

function createMockPool(): Pool {
  const emptyResult = { rows: [], rowCount: 0 };
  const mockClient = {
    query: async () => emptyResult,
    release: () => {},
  };
  return {
    query: async () => emptyResult,
    connect: async () => mockClient,
    end: async () => {},
    on: () => mockClient,
  } as unknown as Pool;
}

function createMockDrizzleDb(): ReturnType<typeof drizzle<typeof schema>> {
  const createChain = (resolvedValue: unknown = []): unknown => {
    const fn = () => createChain(resolvedValue);
    return new Proxy(fn, {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (val: unknown) => void, reject?: (err: unknown) => void) =>
            Promise.resolve(resolvedValue).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (reject: (err: unknown) => void) => Promise.resolve(resolvedValue).catch(reject);
        }
        if (prop === 'finally') {
          return (cb: () => void) => Promise.resolve(resolvedValue).finally(cb);
        }
        if (
          prop === 'findMany' ||
          prop === 'findFirst' ||
          prop === 'findUnique'
        ) {
          return async () => (prop === 'findMany' ? [] : null);
        }
        if (prop === 'create' || prop === 'update') {
          return async (d?: { data?: unknown }) => d?.data ?? {};
        }
        if (prop === 'delete') {
          return async () => ({});
        }
        return () => createChain(resolvedValue);
      },
    });
  };

  return new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
    get(_target, prop) {
      if (prop === 'then' || prop === 'catch' || prop === 'finally') {
        return undefined;
      }
      if (prop === 'query') {
        return new Proxy(
          {},
          {
            get() {
              return createChain([]);
            },
          }
        );
      }
      return () => createChain([]);
    },
  });
}

export const createPool = () => {
  if (!isCloudSqlConfigured()) {
    return createMockPool();
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 10000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      allowExitOnIdle: false,
    });

    global._postgresPool.on('error', handleIdlePoolError);
  }
  return global._postgresPool;
};

let db: ReturnType<typeof drizzle<typeof schema>>;
try {
  if (!isCloudSqlConfigured()) {
    if (!isSupabaseStudioConfigured()) {
      console.warn('[db] Studio cloud database not configured — using in-memory fallback');
    }
    db = createMockDrizzleDb();
  } else {
    const pool = createPool();
    db = drizzle(pool, { schema });
  }
} catch {
  console.warn('[db] Database not connected — using fallback');
  db = createMockDrizzleDb();
}
const pool = createPool();
export { db };

export function isTransientPgConnectionError(err: unknown): boolean {
  const visited = new Set<unknown>();
  let current: unknown = err;
  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const obj = current as { message?: unknown; code?: unknown; cause?: unknown };
    const code = typeof obj.code === 'string' ? obj.code.trim().toUpperCase() : '';
    const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
    if (
      code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNREFUSED' ||
      code === '57P01' ||
      code === '57P02' ||
      code === '57P03' ||
      code === '08000' ||
      code === '08003' ||
      code === '08006'
    ) {
      return true;
    }
    if (
      msg.includes('connection terminated unexpectedly') ||
      msg.includes('connection terminated') ||
      msg.includes('econnreset') ||
      msg.includes('connection reset') ||
      msg.includes('socket hang up') ||
      msg.includes('terminating connection due to administrator command') ||
      msg.includes('the database system is starting up')
    ) {
      return true;
    }
    current = obj.cause;
  }
  return false;
}

export async function withTransientDbRetry<T>(
  operation: () => Promise<T>,
  label = 'db_query',
  maxRetries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (!isTransientPgConnectionError(err) || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = attempt === 0 ? 250 : 750;
      console.warn(
        `[db] Transient connection error in ${label} (attempt ${attempt + 1}/${maxRetries + 1}); retrying in ${delayMs}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export function formatPgErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    const msg = err.message || 'Unknown SQL error';
    return typeof code === 'string' && code.trim() ? `${msg} (${code.trim()})` : msg;
  }
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; code?: unknown };
    if (typeof obj.message === 'string' && obj.message.trim()) {
      const code = typeof obj.code === 'string' && obj.code.trim() ? ` (${obj.code.trim()})` : '';
      return `${obj.message.trim()}${code}`;
    }
  }
  return String(err ?? 'Unknown SQL error');
}

export function handleIdlePoolError(err: unknown): void {
  const message = formatPgErrorMessage(err);
  if (isTransientPgConnectionError(err)) {
    // pg-pool automatically evicts errored idle clients; log a clean warning without dumping
    // Node Client/EventEmitter internals (_events, _connectionError) or triggering error capture.
    console.warn(`[db] Idle SQL pool client disconnected (pool will reconnect automatically): ${message}`);
    return;
  }
  console.error(`[db] Unexpected SQL pool error: ${message}`);
}

export async function closeDatabasePool(): Promise<void> {
  if (!global._postgresPool) return;
  const activePool = global._postgresPool;
  global._postgresPool = undefined;
  try {
    await activePool.end();
  } catch (err) {
    console.warn(`[db] Error while closing PostgreSQL pool: ${formatPgErrorMessage(err)}`);
  }
}

// ============================================================================
// "Send to @YouTuMax" Instagram DM Bot — Multi-Tenant Storage & Database Sync
// ============================================================================

import crypto from 'node:crypto';
import type { ProductionFormat } from '../types/script.ts';
import type { AiBoard } from '../types/aiBoard.ts';
import type {
  InstagramDmCommandMode,
  InstagramDmExtractedHookTemplate,
  InstagramDmLightingBreakdown,
} from '../services/instagramDmCommands.ts';
import { parseInstagramDmCommand } from '../services/instagramDmCommands.ts';
import {
  createEmptyCreatorMemoryStore,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils.ts';
import {
  claimWebhookMidInSupabase,
  deleteDmInboxItemInSupabase,
  deleteUnusedPairingCodesForUserInSupabase,
  getActivePairingCodeForUserFromSupabase,
  getLastSupabaseErrorForTable,
  getUserLinkByIgsidFromSupabase,
  getUserLinkByUserIdFromSupabase,
  isSupabaseServiceRoleConfigured,
  listDmInboxItemsFromSupabase,
  loadBotConfigFromSupabase,
  lookupPairingCodeFromSupabase,
  markPairingCodeUsedInSupabase,
  probeInstagramSupabaseTables,
  saveBotConfigToSupabase,
  savePairingCodeToSupabase,
  setIgDmSupabasePersistenceDisabledForTests,
  touchUserLinkLastMessageInSupabase,
  unlinkUserByUserIdInSupabase,
  updateUserLinkUsernameHintInSupabase,
  upsertDmInboxItemToSupabase,
  upsertUserLinkToSupabase,
  type SupabaseTableHealthCheckResult,
} from '../../server/igDmSupabaseStore.ts';
import { clearWebhookReceiptsForTests } from '../../server/igDmWebhookLog.ts';

export {
  getLastSupabaseErrorForTable,
  probeInstagramSupabaseTables,
  type SupabaseTableHealthCheckResult,
};

export type InstagramDmMediaType = 'ig_reel' | 'ig_post' | 'video' | 'image';
export type InstagramDmInboxStatus = 'processing' | 'ready' | 'failed';

export interface InstagramDmVisualBreakdown {
  formatDetected: ProductionFormat;
  hookMechanic: string;
  pacingNotes: string;
  lightingAndFraming: string;
  whyItWorked: string;
}

export interface InstagramDmConceptBeat {
  id: string;
  label: string;
  timing: string;
  visualDirection: string;
  audioOrDialogue: string;
  onScreenText?: string;
}

export interface InstagramDmTailoredConcept {
  id: string;
  title: string;
  productionFormat: ProductionFormat;
  hook: string;
  angleSummary: string;
  beats: InstagramDmConceptBeat[];
  combinedIngredients?: string[];
}

export interface InstagramBotConfigRecord {
  bot_handle: string;
  ig_account_id: string;
  login_config_id: string;
  access_token: string;
  app_secret: string;
  webhook_verify_token: string;
  updated_at: string;
  updated_by: string;
}

export type InstagramGraphApiMode = 'unified_login' | 'instagram_login' | 'unconfigured';

export interface MaskedInstagramBotConfig {
  botHandle: string;
  igAccountId: string;
  loginConfigId: string;
  accessTokenMasked: string;
  hasAccessToken: boolean;
  tokenApiMode: InstagramGraphApiMode;
  graphApiBaseUrl: string;
  appSecretMasked: string;
  hasAppSecret: boolean;
  webhookVerifyTokenMasked: string;
  hasWebhookVerifyToken: boolean;
  isReadyForWebhook: boolean;
  isReadyForOutboundDm: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface InstagramPairingCodeRecord {
  code: string;
  user_id: string;
  expires_at: number; // epoch ms
  used_at: number | null; // epoch ms
}

export interface InstagramUserLinkRecord {
  id: string;
  user_id: string;
  igsid: string;
  ig_username_hint: string | null;
  last_message_at: string;
  created_at: string;
}

export interface InstagramWebhookDedupeRecord {
  mid: string;
  received_at: number;
}

export type InstagramWebhookOutboundReplyStatus =
  | 'sent'
  | 'failed'
  | 'skipped'
  | 'simulated';

export interface InstagramWebhookLogRecord {
  id: string;
  received_at: string;
  http_status: number;
  signature_valid: boolean;
  signature_detail: string | null;
  sender_igsid: string | null;
  matched_code: string | null;
  matched_reel_url: string | null;
  action_kind: string | null;
  outbound_reply_status: InstagramWebhookOutboundReplyStatus;
  outbound_reply_error: string | null;
  payload_format: 'messaging' | 'changes' | 'mixed' | 'unknown';
}

export interface InstagramDmInboxRecord {
  id: string;
  user_id: string;
  igsid: string;
  mid: string;
  media_type: InstagramDmMediaType;
  source_url: string | null;
  sender_note: string | null;
  command_mode: InstagramDmCommandMode;
  status: InstagramDmInboxStatus;
  error_message: string | null;
  blueprint_summary_json: InstagramDmVisualBreakdown | null;
  tailored_concepts_json: InstagramDmTailoredConcept[];
  extracted_hook_template_json: InstagramDmExtractedHookTemplate | null;
  adapted_hooks_json: string[];
  lighting_breakdown_json: InstagramDmLightingBreakdown | null;
  auto_board_json: AiBoard | null;
  thumbnail_url: string | null;
  bot_reply_preview: string | null;
  is_simulated: boolean;
  archived: boolean;
  created_at: string;
}

export type UsageLedgerWorkflowType =
  | 'dm_reel_analysis'
  | 'dm_hook_command'
  | 'dm_lighting_command'
  | 'dm_board_command'
  | 'visual_taste_dna'
  | 'cross_reel_synthesis';

export interface UsageLedgerRecord {
  id: string;
  user_id: string;
  workflow_type: UsageLedgerWorkflowType;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  estimated_usd: number;
  created_at: string;
}

export interface MetaDataDeletionConfirmationRecord {
  confirmation_code: string;
  igsid: string;
  deleted_links: number;
  deleted_inbox_items: number;
  deleted_pairing_codes: number;
  created_at: string;
}

export const INSTAGRAM_PAIRING_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_INSTAGRAM_BOT_HANDLE = 'youtumaxapp';
export const DEFAULT_INSTAGRAM_IG_ACCOUNT_ID = '17841475114186248';
export const DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID = '1888120895693987';
export const DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN = 'youtumax_verify_2026_9f3a';
export const DEFAULT_INSTAGRAM_DM_DAILY_QUOTA = 15;

const DISABLED_OPTIONAL_ENV_SENTINELS = new Set(['none', 'off', 'disabled']);

/**
 * Normalizes optional infrastructure env vars (`GCS_MEDIA_BUCKET`, `CLOUD_TASKS_QUEUE_PATH`).
 * Empty strings, `"none"`, `"off"`, or `"disabled"` (case-insensitive) are treated as unset (`null`).
 */
export function resolveOptionalInfraEnv(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (DISABLED_OPTIONAL_ENV_SENTINELS.has(trimmed.toLowerCase())) {
    return null;
  }
  return trimmed;
}

export type InstagramTokenPrefix = 'EAA' | 'IGAA' | 'IGQ' | 'unknown' | 'none';

export interface ResolvedInstagramGraphApiTarget {
  apiMode: InstagramGraphApiMode;
  baseUrl: string;
  igAccountId: string;
  messagesEndpoint: string;
  profileTestEndpoint: string;
  detectedPrefix: InstagramTokenPrefix;
  tokenPrefixValid: boolean;
}

/**
 * Strips accidental quotes, `Bearer ` prefixes, and copy/paste whitespace/newlines
 * from an Instagram / Meta OAuth access token. Rejects masked placeholders
 * (`••••xxxx` / `****xxxx`) by returning an empty string.
 */
export function sanitizeInstagramAccessToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (!cleaned) return '';
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  cleaned = cleaned.replace(/^bearer\s+/i, '').trim();
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || isMaskedPlaceholderValue(cleaned)) {
    return '';
  }
  cleaned = cleaned.replace(/\s+/g, '');
  if (!cleaned || isMaskedPlaceholderValue(cleaned) || /^\d{8,30}$/.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function detectInstagramTokenPrefix(raw: unknown): InstagramTokenPrefix {
  const token = sanitizeInstagramAccessToken(raw);
  if (!token) return 'none';
  if (token.startsWith('EAA')) return 'EAA';
  if (token.startsWith('IGAA')) return 'IGAA';
  if (token.startsWith('IGQ')) return 'IGQ';
  return 'unknown';
}

export function getEnvInstagramAccessToken(): string {
  const candidates = [
    process.env.INSTAGRAM_ACCESS_TOKEN,
    process.env.META_INSTAGRAM_ACCESS_TOKEN,
    process.env.IG_ACCESS_TOKEN,
    process.env.META_ACCESS_TOKEN,
  ];
  for (const candidate of candidates) {
    const cleaned = sanitizeInstagramAccessToken(candidate);
    if (cleaned) return cleaned;
  }
  return '';
}

/**
 * Auto-selects the Meta Graph API host & path based on the Access Token prefix:
 * - `EAA...` (Unified Login / Business Integration System User):
 *   Uses `https://graph.facebook.com/v27.0` and ALWAYS uses an explicit numeric
 *   `INSTAGRAM_IG_ACCOUNT_ID` (never `/me`).
 * - `IGAA...` / `IGQ...` (Instagram Login):
 *   Uses `https://graph.instagram.com/v21.0`.
 */
export function resolveInstagramGraphApiTarget(params: {
  accessToken: string | null | undefined;
  igAccountId?: string | null;
}): ResolvedInstagramGraphApiTarget {
  const token = sanitizeInstagramAccessToken(params.accessToken);
  const detectedPrefix = detectInstagramTokenPrefix(token);
  const rawAccountId = typeof params.igAccountId === 'string' ? params.igAccountId.trim() : '';

  if (detectedPrefix === 'EAA') {
    const baseUrl = 'https://graph.facebook.com/v27.0';
    // NEVER use `/me` with an EAA token; require an explicit numeric IG Account ID
    const numericId =
      rawAccountId && /^\d+$/.test(rawAccountId) ? rawAccountId : DEFAULT_INSTAGRAM_IG_ACCOUNT_ID;
    return {
      apiMode: 'unified_login',
      baseUrl,
      igAccountId: numericId,
      messagesEndpoint: `${baseUrl}/${encodeURIComponent(numericId)}/messages`,
      profileTestEndpoint: `${baseUrl}/${encodeURIComponent(numericId)}?fields=id,username`,
      detectedPrefix,
      tokenPrefixValid: true,
    };
  }

  const baseUrl = 'https://graph.instagram.com/v21.0';
  const legacyAccountId = rawAccountId || DEFAULT_INSTAGRAM_IG_ACCOUNT_ID;
  const isRecognizedIgToken = detectedPrefix === 'IGAA' || detectedPrefix === 'IGQ';
  return {
    apiMode: token ? 'instagram_login' : 'unconfigured',
    baseUrl,
    igAccountId: legacyAccountId,
    messagesEndpoint: `${baseUrl}/me/messages`,
    profileTestEndpoint: `${baseUrl}/me?fields=id,username`,
    detectedPrefix,
    tokenPrefixValid: isRecognizedIgToken,
  };
}

const BOT_CONFIG_SQL_REFRESH_MS = 3_000;
let runtimeBotConfigOverride: Partial<InstagramBotConfigRecord> | null = null;
let lastBotConfigSqlLoadedAtMs = 0;
let bypassSqlForTests = false;
const pairingCodesByCode = new Map<string, InstagramPairingCodeRecord>();
const userLinksByIgsid = new Map<string, InstagramUserLinkRecord>();
const userLinksByUserId = new Map<string, InstagramUserLinkRecord>();
const webhookDedupeByMid = new Map<string, InstagramWebhookDedupeRecord>();
const webhookActivityLogs: InstagramWebhookLogRecord[] = [];
const dmInboxById = new Map<string, InstagramDmInboxRecord>();
const usageLedgerRecords: UsageLedgerRecord[] = [];
const dailyQuotaUsageByUserAndDay = new Map<string, number>();
const analyzedDmCountByUserId = new Map<string, number>();
const creatorMemoryByUserId = new Map<string, CreatorMemoryStore>();
const dataDeletionConfirmations = new Map<string, MetaDataDeletionConfirmationRecord>();

const INSTAGRAM_BOT_REQUIRED_TABLES = [
  'instagram_bot_config',
  'instagram_pairing_codes',
  'instagram_user_links',
  'instagram_webhook_dedupe',
  'instagram_dm_inbox',
  'usage_ledger',
  'instagram_webhook_logs',
] as const;

let igTablesInitialized = false;
let igTablesRetryAfterMs = 0;

async function ensureInstagramBotSqlTables(): Promise<boolean> {
  if (bypassSqlForTests || !isCloudSqlConfigured()) return false;
  if (igTablesInitialized) return true;
  if (igTablesRetryAfterMs > Date.now()) return false;
  try {
    // Tables are managed via Drizzle schema migrations (SQL_ADMIN_USER).
    // Only perform read-only checks with the least-privilege runtime SQL_USER.
    const res = await withTransientDbRetry(
      () =>
        pool.query<{ table_name: string }>(
          `SELECT table_name
           FROM information_schema.tables
           WHERE table_schema = 'public'
             AND table_name = ANY($1::text[])`,
          [INSTAGRAM_BOT_REQUIRED_TABLES]
        ),
      'ensureInstagramBotSqlTables:check'
    );
    const present = new Set(res.rows.map((r) => String(r.table_name)));
    const missing = INSTAGRAM_BOT_REQUIRED_TABLES.filter((t) => !present.has(t));
    if (missing.length > 0) {
      console.warn(
        `PostgreSQL instagram tables missing (${missing.join(', ')}); push Drizzle schema via UpdateSchema.`
      );
      igTablesRetryAfterMs = Date.now() + 15_000;
      return false;
    }
    await withTransientDbRetry(
      () => pool.query('SELECT singleton_id FROM instagram_bot_config LIMIT 0'),
      'ensureInstagramBotSqlTables:probe'
    );
    igTablesInitialized = true;
    igTablesRetryAfterMs = 0;
    return true;
  } catch (err) {
    console.warn(`PostgreSQL instagram tables unavailable (will retry in 15s): ${formatPgErrorMessage(err)}`);
    igTablesRetryAfterMs = Date.now() + 15_000;
    return false;
  }
}

/**
 * Masks any secret token to its last 4 characters (e.g. `••••a91f`).
 * Never exposes raw secret values to frontend responses.
 */
export function maskSecretToken(raw: string | null | undefined): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

export function isMaskedPlaceholderValue(raw: string | null | undefined): boolean {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.startsWith('••••') || trimmed.startsWith('****') || /^[•*]{3,}/.test(trimmed);
}

export function sanitizeInstagramHandleInput(raw: string | null | undefined): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  const withoutAt = trimmed.replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
  return withoutAt || DEFAULT_INSTAGRAM_BOT_HANDLE;
}

export interface NamedInstagramSecret {
  envName: string;
  secret: string;
}

export interface MaskedInstagramSecretStatus {
  envName: string;
  configured: boolean;
  maskedTail: string | null;
}

function maskTail4(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  if (trimmed.length <= 4) return '****';
  return `****${trimmed.slice(-4)}`;
}

/**
 * Returns every unique non-empty Meta/Instagram App Secret configured across
 * Doppler/env aliases and saved Studio Settings, labeled with its exact source name.
 */
export function getNamedInstagramAppSecrets(
  savedAppSecret?: string | null
): NamedInstagramSecret[] {
  const candidates: Array<{ envName: string; raw: string | null | undefined }> = [
    { envName: 'INSTAGRAM_APP_SECRET', raw: process.env.INSTAGRAM_APP_SECRET },
    { envName: 'META_APP_SECRET', raw: process.env.META_APP_SECRET },
    { envName: 'FACEBOOK_APP_SECRET', raw: process.env.FACEBOOK_APP_SECRET },
    { envName: 'FB_APP_SECRET', raw: process.env.FB_APP_SECRET },
    { envName: 'SAVED_STUDIO_SETTINGS', raw: savedAppSecret },
  ];
  const seen = new Set<string>();
  const result: NamedInstagramSecret[] = [];
  for (const item of candidates) {
    const clean = typeof item.raw === 'string' ? item.raw.trim() : '';
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push({ envName: item.envName, secret: clean });
  }
  return result;
}

export function getConfiguredInstagramAppSecrets(savedAppSecret?: string | null): string[] {
  return getNamedInstagramAppSecrets(savedAppSecret).map((entry) => entry.secret);
}

export function getConfiguredInstagramVerifyTokens(savedVerifyToken?: string | null): string[] {
  return Array.from(
    new Set(
      [
        savedVerifyToken,
        process.env.IG_WEBHOOK_VERIFY_TOKEN,
        process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
        process.env.META_WEBHOOK_VERIFY_TOKEN,
        process.env.WEBHOOK_VERIFY_TOKEN,
        DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
      ]
        .map((val) => (typeof val === 'string' ? val.trim() : ''))
        .filter(Boolean)
    )
  );
}

/**
 * Returns ONLY masked last-4 tails (`****8060`) for Meta/Instagram secrets.
 * Never returns raw secrets, tokens, or credentials.
 */
export function getInstagramSecretsMaskedSummary(
  savedCfg?: Pick<
    InstagramBotConfigRecord,
    'app_secret' | 'webhook_verify_token' | 'access_token'
  > | null
): MaskedInstagramSecretStatus[] {
  const entries: Array<{ envName: string; val: string | undefined }> = [
    {
      envName: 'INSTAGRAM_APP_SECRET',
      val: (process.env.INSTAGRAM_APP_SECRET || '').trim() || undefined,
    },
    {
      envName: 'META_APP_SECRET',
      val: (process.env.META_APP_SECRET || '').trim() || undefined,
    },
    {
      envName: 'FACEBOOK_APP_SECRET',
      val: (process.env.FACEBOOK_APP_SECRET || process.env.FB_APP_SECRET || '').trim() || undefined,
    },
    {
      envName: 'INSTAGRAM_WEBHOOK_VERIFY_TOKEN',
      val: (process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN || '').trim() || undefined,
    },
    {
      envName: 'IG_WEBHOOK_VERIFY_TOKEN',
      val: (
        process.env.IG_WEBHOOK_VERIFY_TOKEN ||
        process.env.META_WEBHOOK_VERIFY_TOKEN ||
        process.env.WEBHOOK_VERIFY_TOKEN ||
        ''
      ).trim() || undefined,
    },
    {
      envName: 'INSTAGRAM_ACCESS_TOKEN',
      val: (
        process.env.INSTAGRAM_ACCESS_TOKEN ||
        process.env.META_INSTAGRAM_ACCESS_TOKEN ||
        process.env.IG_ACCESS_TOKEN ||
        savedCfg?.access_token ||
        ''
      ).trim() || undefined,
    },
  ];

  return entries.map(({ envName, val }) => ({
    envName,
    configured: Boolean(val),
    maskedTail: maskTail4(val),
  }));
}

export const DOPPLER_META_ENV_ALLOWLIST = [
  'INSTAGRAM_APP_SECRET',
  'META_APP_SECRET',
  'FACEBOOK_APP_SECRET',
  'FB_APP_SECRET',
  'INSTAGRAM_WEBHOOK_VERIFY_TOKEN',
  'IG_WEBHOOK_VERIFY_TOKEN',
  'META_WEBHOOK_VERIFY_TOKEN',
  'WEBHOOK_VERIFY_TOKEN',
  'INSTAGRAM_ACCESS_TOKEN',
  'META_INSTAGRAM_ACCESS_TOKEN',
  'IG_ACCESS_TOKEN',
  'INSTAGRAM_BOT_HANDLE',
  'INSTAGRAM_IG_ACCOUNT_ID',
  'INSTAGRAM_LOGIN_CONFIG_ID',
] as const;

/**
 * Re-reads ONLY the Meta/Instagram env vars from Doppler into `process.env`
 * without modifying GEMINI_API_KEY or restarting the server.
 */
export async function syncMetaEnvFromDoppler(options?: {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<{
  ok: boolean;
  updatedKeys: string[];
  checkedKeys: number;
  error?: string;
}> {
  const targetEnv =
    options?.env ?? (process.env as Record<string, string | undefined>);
  const dopplerToken = (targetEnv.DOPPLER_TOKEN || '').trim();
  if (!dopplerToken) {
    return {
      ok: false,
      updatedKeys: [],
      checkedKeys: DOPPLER_META_ENV_ALLOWLIST.length,
      error: 'DOPPLER_TOKEN is not configured on this server.',
    };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  try {
    const resp = await fetchFn(
      'https://api.doppler.com/v3/configs/config/secrets/download?format=json',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${dopplerToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      }
    );

    if (!resp.ok) {
      return {
        ok: false,
        updatedKeys: [],
        checkedKeys: DOPPLER_META_ENV_ALLOWLIST.length,
        error: `Doppler returned HTTP ${resp.status}.`,
      };
    }

    const parsed = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        updatedKeys: [],
        checkedKeys: DOPPLER_META_ENV_ALLOWLIST.length,
        error: 'Unexpected response payload from Doppler.',
      };
    }

    const updatedKeys: string[] = [];
    for (const key of DOPPLER_META_ENV_ALLOWLIST) {
      const raw = parsed[key];
      if (typeof raw === 'string' && raw.trim()) {
        const nextVal = raw.trim();
        if (targetEnv[key] !== nextVal) {
          updatedKeys.push(key);
        }
        targetEnv[key] = nextVal;
      }
    }

    // Clear stale in-memory bot config override secrets so fresh Doppler values apply immediately
    if (options?.env === undefined && updatedKeys.length > 0) {
      if (runtimeBotConfigOverride) {
        if (
          updatedKeys.some((k) =>
            ['INSTAGRAM_APP_SECRET', 'META_APP_SECRET', 'FACEBOOK_APP_SECRET', 'FB_APP_SECRET'].includes(k)
          )
        ) {
          runtimeBotConfigOverride.app_secret = '';
        }
        if (
          updatedKeys.some((k) =>
            [
              'INSTAGRAM_WEBHOOK_VERIFY_TOKEN',
              'IG_WEBHOOK_VERIFY_TOKEN',
              'META_WEBHOOK_VERIFY_TOKEN',
              'WEBHOOK_VERIFY_TOKEN',
            ].includes(k)
          )
        ) {
          runtimeBotConfigOverride.webhook_verify_token = '';
        }
        if (
          updatedKeys.some((k) =>
            ['INSTAGRAM_ACCESS_TOKEN', 'META_INSTAGRAM_ACCESS_TOKEN', 'IG_ACCESS_TOKEN'].includes(k)
          )
        ) {
          runtimeBotConfigOverride.access_token = '';
        }
      }
      lastBotConfigSqlLoadedAtMs = 0;
    }

    return {
      ok: true,
      updatedKeys,
      checkedKeys: DOPPLER_META_ENV_ALLOWLIST.length,
    };
  } catch (err) {
    const safeErr =
      err instanceof Error
        ? err.message.split(dopplerToken).join('[REDACTED]')
        : 'Doppler sync request failed.';
    return {
      ok: false,
      updatedKeys: [],
      checkedKeys: DOPPLER_META_ENV_ALLOWLIST.length,
      error: safeErr,
    };
  }
}

export function hasInstagramServiceRoleDb(): boolean {
  return isCloudSqlConfigured() || isSupabaseServiceRoleConfigured();
}

/**
 * Loads Instagram DM Bot configuration in strict priority order:
 * 1. Saved Studio Settings (DB / runtime override)
 * 2. `process.env` (supporting all Meta / Instagram env var aliases)
 * 3. Non-secret defaults (secrets `access_token` and `app_secret` are never hardcoded)
 */
export async function getInstagramBotConfig(): Promise<InstagramBotConfigRecord> {
  const envHandle = (process.env.INSTAGRAM_BOT_HANDLE || '').trim();
  const envAccountId = (process.env.INSTAGRAM_IG_ACCOUNT_ID || '').trim();
  const envLoginConfigId = (process.env.INSTAGRAM_LOGIN_CONFIG_ID || '').trim();
  const envAccessToken = getEnvInstagramAccessToken();
  const envAppSecret = (
    process.env.INSTAGRAM_APP_SECRET ||
    process.env.META_APP_SECRET ||
    process.env.FACEBOOK_APP_SECRET ||
    process.env.FB_APP_SECRET ||
    ''
  ).trim();
  const envVerifyToken = (
    process.env.IG_WEBHOOK_VERIFY_TOKEN ||
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN ||
    process.env.META_WEBHOOK_VERIFY_TOKEN ||
    process.env.WEBHOOK_VERIFY_TOKEN ||
    ''
  ).trim();

  const shouldRefreshFromDb =
    !runtimeBotConfigOverride || Date.now() - lastBotConfigSqlLoadedAtMs >= BOT_CONFIG_SQL_REFRESH_MS;

  if (shouldRefreshFromDb) {
    if (await ensureInstagramBotSqlTables()) {
      try {
        const res = await pool.query(
          'SELECT bot_handle, ig_account_id, login_config_id, access_token, app_secret, webhook_verify_token, updated_at, updated_by FROM instagram_bot_config WHERE singleton_id = 1 LIMIT 1'
        );
        lastBotConfigSqlLoadedAtMs = Date.now();
        if (res.rows[0]) {
          const row = res.rows[0];
          runtimeBotConfigOverride = {
            bot_handle: String(row.bot_handle || '').trim(),
            ig_account_id: String(row.ig_account_id || '').trim(),
            login_config_id: String(row.login_config_id || '').trim(),
            access_token: String(row.access_token || '').trim(),
            app_secret: String(row.app_secret || '').trim(),
            webhook_verify_token: String(row.webhook_verify_token || '').trim(),
            updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
            updated_by: String(row.updated_by || 'admin'),
          };
        }
      } catch {
        // Fall back to Supabase / in-memory + env + non-secret defaults
      }
    } else if (isSupabaseServiceRoleConfigured()) {
      const sbCfg = await loadBotConfigFromSupabase();
      lastBotConfigSqlLoadedAtMs = Date.now();
      if (sbCfg) {
        runtimeBotConfigOverride = sbCfg;
      }
    }
  }

  const ov = runtimeBotConfigOverride;
  const resolvedBotHandle = sanitizeInstagramHandleInput(
    (ov?.bot_handle || '').trim() || envHandle || DEFAULT_INSTAGRAM_BOT_HANDLE
  );
  const resolvedIgAccountId =
    (ov?.ig_account_id || '').trim() || envAccountId || DEFAULT_INSTAGRAM_IG_ACCOUNT_ID;
  const resolvedLoginConfigId =
    (ov?.login_config_id || '').trim() || envLoginConfigId || DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID;
  const sanitizedOverrideToken = sanitizeInstagramAccessToken(ov?.access_token);
  const overridePrefix = detectInstagramTokenPrefix(sanitizedOverrideToken);
  const envPrefix = detectInstagramTokenPrefix(envAccessToken);
  const hasValidEnvPrefix = envPrefix === 'EAA' || envPrefix === 'IGAA' || envPrefix === 'IGQ';
  const hasValidOverridePrefix =
    overridePrefix === 'EAA' || overridePrefix === 'IGAA' || overridePrefix === 'IGQ';
  const resolvedAccessToken = hasValidOverridePrefix
    ? sanitizedOverrideToken
    : hasValidEnvPrefix
      ? envAccessToken
      : sanitizedOverrideToken || envAccessToken;
  const resolvedAppSecret = (ov?.app_secret || '').trim() || envAppSecret;
  const resolvedVerifyToken =
    (ov?.webhook_verify_token || '').trim() ||
    envVerifyToken ||
    DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN;

  return {
    bot_handle: resolvedBotHandle,
    ig_account_id: resolvedIgAccountId,
    login_config_id: resolvedLoginConfigId,
    access_token: resolvedAccessToken,
    app_secret: resolvedAppSecret,
    webhook_verify_token: resolvedVerifyToken,
    updated_at: ov?.updated_at || new Date().toISOString(),
    updated_by: ov?.updated_by || (envAccessToken || envAppSecret ? 'env' : 'default'),
  };
}

export async function getMaskedInstagramBotConfig(): Promise<MaskedInstagramBotConfig> {
  const cfg = await getInstagramBotConfig();
  const hasAccessToken = Boolean(cfg.access_token);
  const hasAppSecret = Boolean(cfg.app_secret);
  const hasWebhookVerifyToken = Boolean(cfg.webhook_verify_token);
  const graphTarget = resolveInstagramGraphApiTarget({
    accessToken: cfg.access_token,
    igAccountId: cfg.ig_account_id,
  });

  return {
    botHandle: cfg.bot_handle,
    igAccountId: cfg.ig_account_id || DEFAULT_INSTAGRAM_IG_ACCOUNT_ID,
    loginConfigId: cfg.login_config_id || DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID,
    accessTokenMasked: maskSecretToken(cfg.access_token),
    hasAccessToken,
    tokenApiMode: graphTarget.apiMode,
    graphApiBaseUrl: graphTarget.baseUrl,
    appSecretMasked: maskSecretToken(cfg.app_secret),
    hasAppSecret,
    webhookVerifyTokenMasked: maskSecretToken(cfg.webhook_verify_token),
    hasWebhookVerifyToken,
    isReadyForWebhook: hasAppSecret && hasWebhookVerifyToken,
    isReadyForOutboundDm: hasAccessToken,
    updatedAt: cfg.updated_at,
    updatedBy: cfg.updated_by,
  };
}

export async function saveInstagramBotConfig(
  updates: {
    botHandle?: string;
    igAccountId?: string;
    loginConfigId?: string;
    accessToken?: string;
    appSecret?: string;
    webhookVerifyToken?: string;
  },
  updatedBy: string
): Promise<MaskedInstagramBotConfig> {
  const current = await getInstagramBotConfig();
  const nowIso = new Date().toISOString();

  const nextBotHandle =
    updates.botHandle !== undefined
      ? sanitizeInstagramHandleInput(updates.botHandle)
      : current.bot_handle;
  const nextIgAccountId =
    updates.igAccountId !== undefined
      ? updates.igAccountId.trim() || DEFAULT_INSTAGRAM_IG_ACCOUNT_ID
      : current.ig_account_id;
  const nextLoginConfigId =
    updates.loginConfigId !== undefined
      ? updates.loginConfigId.trim() || DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID
      : current.login_config_id;

  const sanitizedUpdateToken = sanitizeInstagramAccessToken(updates.accessToken);
  const nextAccessToken =
    updates.accessToken !== undefined && sanitizedUpdateToken !== ''
      ? sanitizedUpdateToken
      : current.access_token;

  const nextAppSecret =
    updates.appSecret !== undefined &&
    updates.appSecret.trim() !== '' &&
    !isMaskedPlaceholderValue(updates.appSecret)
      ? updates.appSecret.trim()
      : current.app_secret;

  const nextVerifyToken =
    updates.webhookVerifyToken !== undefined &&
    updates.webhookVerifyToken.trim() !== '' &&
    !isMaskedPlaceholderValue(updates.webhookVerifyToken)
      ? updates.webhookVerifyToken.trim()
      : current.webhook_verify_token;

  const nextConfigRecord: InstagramBotConfigRecord = {
    bot_handle: nextBotHandle,
    ig_account_id: nextIgAccountId,
    login_config_id: nextLoginConfigId,
    access_token: nextAccessToken,
    app_secret: nextAppSecret,
    webhook_verify_token: nextVerifyToken,
    updated_at: nowIso,
    updated_by: updatedBy || 'admin',
  };
  runtimeBotConfigOverride = nextConfigRecord;
  lastBotConfigSqlLoadedAtMs = Date.now();

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        `INSERT INTO instagram_bot_config (
           singleton_id, bot_handle, ig_account_id, login_config_id, access_token, app_secret, webhook_verify_token, updated_at, updated_by
         ) VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (singleton_id) DO UPDATE SET
           bot_handle = EXCLUDED.bot_handle,
           ig_account_id = EXCLUDED.ig_account_id,
           login_config_id = EXCLUDED.login_config_id,
           access_token = EXCLUDED.access_token,
           app_secret = EXCLUDED.app_secret,
           webhook_verify_token = EXCLUDED.webhook_verify_token,
           updated_at = EXCLUDED.updated_at,
           updated_by = EXCLUDED.updated_by`,
        [
          nextBotHandle,
          nextIgAccountId,
          nextLoginConfigId,
          nextAccessToken,
          nextAppSecret,
          nextVerifyToken,
          nowIso,
          updatedBy || 'admin',
        ]
      );
    } catch (err) {
      console.warn('Could not persist instagram_bot_config to PostgreSQL:', err);
    }
  }

  await saveBotConfigToSupabase(nextConfigRecord);

  return getMaskedInstagramBotConfig();
}

function generatePairingCodeString(): string {
  // 4-digit numeric pairing code between 1000 and 9999 (inclusive)
  return String(crypto.randomInt(1000, 10_000));
}

function isPairingCodeActiveInMemory(code: string, nowMs: number): boolean {
  const existing = pairingCodesByCode.get(code);
  return Boolean(existing && existing.used_at === null && existing.expires_at > nowMs);
}

export interface InstagramPairingCodeWriteResult {
  record: InstagramPairingCodeRecord;
  persistedSql: boolean;
  persistedSupabase: boolean;
  persisted: boolean;
  storeMode: 'cloud_sql' | 'supabase_service_role' | 'ram_fallback';
  persistenceError: string | null;
}

export async function createInstagramPairingCodeWithMeta(
  userId: string,
  nowMs = Date.now()
): Promise<InstagramPairingCodeWriteResult> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) {
    throw new Error('userId is required to generate an Instagram pairing code.');
  }

  // Invalidate any previous unused codes for this user in memory
  for (const [key, existing] of pairingCodesByCode.entries()) {
    if (existing.user_id === cleanUserId && existing.used_at === null) {
      pairingCodesByCode.delete(key);
    }
  }

  const sqlReady = await ensureInstagramBotSqlTables();
  if (sqlReady) {
    try {
      await pool.query(
        'DELETE FROM instagram_pairing_codes WHERE user_id = $1 AND used_at IS NULL',
        [cleanUserId]
      );
    } catch (err) {
      console.warn('Could not invalidate prior instagram_pairing_codes in PostgreSQL:', err);
    }
  }
  await deleteUnusedPairingCodesForUserInSupabase(cleanUserId);

  const expiresAt = nowMs + INSTAGRAM_PAIRING_CODE_TTL_MS;
  let savedRecord: InstagramPairingCodeRecord | null = null;
  let persistedSql = false;
  let persistedSupabase = false;

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const candidate = generatePairingCodeString();
    if (isPairingCodeActiveInMemory(candidate, nowMs)) {
      continue;
    }

    let attemptSqlSaved = false;
    if (sqlReady) {
      try {
        const res = await pool.query(
          `INSERT INTO instagram_pairing_codes (code, user_id, expires_at, used_at)
           VALUES ($1, $2, $3, NULL)
           ON CONFLICT (code) DO UPDATE SET
             user_id = EXCLUDED.user_id,
             expires_at = EXCLUDED.expires_at,
             used_at = NULL
           WHERE instagram_pairing_codes.used_at IS NOT NULL
              OR instagram_pairing_codes.expires_at <= $4
           RETURNING code`,
          [candidate, cleanUserId, expiresAt, nowMs]
        );
        if (res.rowCount === 0) {
          // Collided with another user's active unexpired code in PostgreSQL; retry
          continue;
        }
        attemptSqlSaved = true;
      } catch (err) {
        console.warn('Could not persist instagram_pairing_codes to PostgreSQL:', err);
      }
    }

    const candidateRecord: InstagramPairingCodeRecord = {
      code: candidate,
      user_id: cleanUserId,
      expires_at: expiresAt,
      used_at: null,
    };

    const sbSave = await savePairingCodeToSupabase(candidateRecord);
    if (sbSave === 'collision') {
      continue;
    }

    savedRecord = candidateRecord;
    persistedSql = attemptSqlSaved;
    persistedSupabase = sbSave === 'saved';
    break;
  }

  if (!savedRecord) {
    throw new Error('Unable to allocate a unique 4-digit pairing code right now. Please retry.');
  }

  pairingCodesByCode.set(savedRecord.code, savedRecord);
  const storeMode: 'cloud_sql' | 'supabase_service_role' | 'ram_fallback' = persistedSupabase
    ? 'supabase_service_role'
    : persistedSql
      ? 'cloud_sql'
      : 'ram_fallback';
  const persistenceError =
    !persistedSql && !persistedSupabase
      ? getLastSupabaseErrorForTable('instagram_pairing_codes')
      : null;

  return {
    record: savedRecord,
    persistedSql,
    persistedSupabase,
    persisted: persistedSql || persistedSupabase,
    storeMode,
    persistenceError,
  };
}

export async function createInstagramPairingCode(
  userId: string,
  nowMs = Date.now()
): Promise<InstagramPairingCodeRecord> {
  const result = await createInstagramPairingCodeWithMeta(userId, nowMs);
  return result.record;
}

export async function getActiveInstagramPairingCodeForUser(
  userId: string,
  nowMs = Date.now()
): Promise<InstagramPairingCodeRecord | null> {
  const cleanUserId = userId.trim();

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        `SELECT code, user_id, expires_at, used_at
         FROM instagram_pairing_codes
         WHERE user_id = $1 AND used_at IS NULL AND expires_at > $2
         ORDER BY expires_at DESC
         LIMIT 1`,
        [cleanUserId, nowMs]
      );
      if (res.rows[0]) {
        const record: InstagramPairingCodeRecord = {
          code: String(res.rows[0].code),
          user_id: String(res.rows[0].user_id),
          expires_at: Number(res.rows[0].expires_at),
          used_at: res.rows[0].used_at !== null ? Number(res.rows[0].used_at) : null,
        };
        pairingCodesByCode.set(record.code, record);
        return record;
      }
      for (const [key, existing] of pairingCodesByCode.entries()) {
        if (existing.user_id === cleanUserId && existing.used_at === null) {
          pairingCodesByCode.delete(key);
        }
      }
      return null;
    } catch {
      // Fall back to Supabase / in-memory map
    }
  }

  const sbLookup = await getActivePairingCodeForUserFromSupabase(cleanUserId, nowMs);
  if (sbLookup.found) {
    if (sbLookup.record) {
      pairingCodesByCode.set(sbLookup.record.code, sbLookup.record);
      return sbLookup.record;
    }
    for (const [key, existing] of pairingCodesByCode.entries()) {
      if (existing.user_id === cleanUserId && existing.used_at === null) {
        pairingCodesByCode.delete(key);
      }
    }
    return null;
  }

  for (const record of pairingCodesByCode.values()) {
    if (
      record.user_id === cleanUserId &&
      record.used_at === null &&
      record.expires_at > nowMs
    ) {
      return record;
    }
  }
  return null;
}

/**
 * Looks up a pairing code across PostgreSQL, Supabase Service Role (multi-instance stores), and memory.
 */
export async function lookupInstagramPairingCode(
  code: string
): Promise<InstagramPairingCodeRecord | null> {
  const normalizedCode = code.trim().toUpperCase();
  if (!normalizedCode) return null;

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        'SELECT code, user_id, expires_at, used_at FROM instagram_pairing_codes WHERE code = $1 LIMIT 1',
        [normalizedCode]
      );
      if (res.rows[0]) {
        const record: InstagramPairingCodeRecord = {
          code: String(res.rows[0].code),
          user_id: String(res.rows[0].user_id),
          expires_at: Number(res.rows[0].expires_at),
          used_at: res.rows[0].used_at !== null ? Number(res.rows[0].used_at) : null,
        };
        pairingCodesByCode.set(normalizedCode, record);
        return record;
      }
      return null;
    } catch {
      // Fall back to Supabase / memory
    }
  }

  const sbLookup = await lookupPairingCodeFromSupabase(normalizedCode);
  if (sbLookup.found) {
    if (sbLookup.record) {
      pairingCodesByCode.set(normalizedCode, sbLookup.record);
      return sbLookup.record;
    }
    return null;
  }

  return pairingCodesByCode.get(normalizedCode) || null;
}

export async function consumeInstagramPairingCode(params: {
  code: string;
  igsid: string;
  igUsernameHint?: string | null;
  nowMs?: number;
}): Promise<
  | { ok: true; link: InstagramUserLinkRecord; dbPersisted: boolean; storeMode: 'cloud_sql' | 'supabase_service_role' | 'ram_fallback' }
  | { ok: false; reason: 'not_found' | 'expired' | 'already_used' | 'db_write_failed'; error?: string }
> {
  const normalizedCode = params.code.trim().toUpperCase();
  const cleanIgsid = params.igsid.trim();
  const nowMs = params.nowMs ?? Date.now();

  const record = await lookupInstagramPairingCode(normalizedCode);

  if (!record) {
    return { ok: false, reason: 'not_found' };
  }
  if (record.used_at !== null) {
    return { ok: false, reason: 'already_used' };
  }
  if (record.expires_at <= nowMs) {
    return { ok: false, reason: 'expired' };
  }

  let markedInSql = false;
  if (await ensureInstagramBotSqlTables()) {
    try {
      const updateRes = await pool.query(
        'UPDATE instagram_pairing_codes SET used_at = $1 WHERE code = $2 AND used_at IS NULL RETURNING code',
        [nowMs, normalizedCode]
      );
      if (updateRes.rowCount === 0) {
        record.used_at = nowMs;
        pairingCodesByCode.set(normalizedCode, record);
        return { ok: false, reason: 'already_used' };
      }
      markedInSql = true;
    } catch (err) {
      console.warn('Could not mark instagram_pairing_codes used in PostgreSQL:', err);
    }
  }

  const sbMarked = await markPairingCodeUsedInSupabase(normalizedCode, nowMs);
  if (sbMarked === 'already_used') {
    record.used_at = nowMs;
    pairingCodesByCode.set(normalizedCode, record);
    return { ok: false, reason: 'already_used' };
  }
  if (sbMarked === 'missing_row' && !markedInSql) {
    console.warn(
      `[IG Pairing] Pairing code ${normalizedCode} was found outside Supabase (missing_row) — continuing link write so valid code is not falsely rejected as already_used.`
    );
  }

  const linkResult = await upsertInstagramUserLinkWithMeta({
    userId: record.user_id,
    igsid: cleanIgsid,
    igUsernameHint: params.igUsernameHint ?? null,
    nowMs,
  });

  // If a shared database is configured, do NOT falsely report success when the user link failed to persist
  const dbConfigured = hasInstagramServiceRoleDb() || isCloudSqlConfigured();
  if (dbConfigured && !linkResult.persisted) {
    return {
      ok: false,
      reason: 'db_write_failed',
      error:
        linkResult.persistenceError ||
        'Could not persist Instagram account link to the database.',
    };
  }

  record.used_at = nowMs;
  pairingCodesByCode.set(normalizedCode, record);

  return {
    ok: true,
    link: linkResult.link,
    dbPersisted: linkResult.persisted,
    storeMode: linkResult.storeMode,
  };
}

export interface InstagramUserLinkWriteResult {
  link: InstagramUserLinkRecord;
  persistedSql: boolean;
  persistedSupabase: boolean;
  persisted: boolean;
  storeMode: 'cloud_sql' | 'supabase_service_role' | 'ram_fallback';
  persistenceError: string | null;
}

export async function upsertInstagramUserLinkWithMeta(params: {
  userId: string;
  igsid: string;
  igUsernameHint?: string | null;
  nowMs?: number;
}): Promise<InstagramUserLinkWriteResult> {
  const cleanUserId = params.userId.trim();
  const cleanIgsid = params.igsid.trim();
  const nowIso = new Date(params.nowMs ?? Date.now()).toISOString();

  const prevByUser = userLinksByUserId.get(cleanUserId);
  const prevByIgsid = userLinksByIgsid.get(cleanIgsid);

  const record: InstagramUserLinkRecord = {
    id: prevByIgsid?.id || prevByUser?.id || `iglink_${crypto.randomUUID()}`,
    user_id: cleanUserId,
    igsid: cleanIgsid,
    ig_username_hint: params.igUsernameHint?.trim() || prevByIgsid?.ig_username_hint || null,
    last_message_at: nowIso,
    created_at: prevByIgsid?.created_at || prevByUser?.created_at || nowIso,
  };

  let persistedSql = false;
  let sqlError: string | null = null;
  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query('DELETE FROM instagram_user_links WHERE user_id = $1 OR igsid = $2', [
        cleanUserId,
        cleanIgsid,
      ]);
      await pool.query(
        `INSERT INTO instagram_user_links (id, user_id, igsid, ig_username_hint, last_message_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          record.id,
          record.user_id,
          record.igsid,
          record.ig_username_hint,
          record.last_message_at,
          record.created_at,
        ]
      );
      persistedSql = true;
    } catch (err) {
      sqlError = err instanceof Error ? err.message : String(err);
      console.warn('Could not persist instagram_user_links to PostgreSQL:', err);
    }
  }

  const persistedSupabase = await upsertUserLinkToSupabase(record);
  const persisted = persistedSql || persistedSupabase;
  const dbConfigured = hasInstagramServiceRoleDb() || isCloudSqlConfigured();

  // Only mutate in-memory caches if persistence succeeded or running in pure local RAM mode
  if (persisted || !dbConfigured) {
    if (prevByUser && prevByUser.igsid !== cleanIgsid) {
      userLinksByIgsid.delete(prevByUser.igsid);
    }
    if (prevByIgsid && prevByIgsid.user_id !== cleanUserId) {
      userLinksByUserId.delete(prevByIgsid.user_id);
    }
    userLinksByIgsid.set(cleanIgsid, record);
    userLinksByUserId.set(cleanUserId, record);
  }

  const storeMode: 'cloud_sql' | 'supabase_service_role' | 'ram_fallback' = persistedSupabase
    ? 'supabase_service_role'
    : persistedSql
      ? 'cloud_sql'
      : 'ram_fallback';
  const persistenceError = !persisted
    ? getLastSupabaseErrorForTable('instagram_user_links') || sqlError
    : null;

  return {
    link: record,
    persistedSql,
    persistedSupabase,
    persisted,
    storeMode,
    persistenceError,
  };
}

export async function upsertInstagramUserLink(params: {
  userId: string;
  igsid: string;
  igUsernameHint?: string | null;
  nowMs?: number;
}): Promise<InstagramUserLinkRecord> {
  const result = await upsertInstagramUserLinkWithMeta(params);
  return result.link;
}

export async function updateInstagramUserLinkUsernameHint(
  igsid: string,
  igUsernameHint: string
): Promise<void> {
  const cleanIgsid = igsid.trim();
  const cleanUsername = igUsernameHint.trim().replace(/^@+/, '');
  if (!cleanIgsid || !cleanUsername) return;

  const existing = userLinksByIgsid.get(cleanIgsid);
  if (existing) {
    existing.ig_username_hint = cleanUsername;
    userLinksByIgsid.set(cleanIgsid, existing);
    userLinksByUserId.set(existing.user_id, existing);
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        'UPDATE instagram_user_links SET ig_username_hint = $1 WHERE igsid = $2',
        [cleanUsername, cleanIgsid]
      );
    } catch {
      // ignore
    }
  }
  await updateUserLinkUsernameHintInSupabase(cleanIgsid, cleanUsername);
}

export async function getInstagramUserLinkByUserId(
  userId: string
): Promise<InstagramUserLinkRecord | null> {
  const cleanUserId = userId.trim();

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        'SELECT id, user_id, igsid, ig_username_hint, last_message_at, created_at FROM instagram_user_links WHERE user_id = $1 LIMIT 1',
        [cleanUserId]
      );
      if (res.rows[0]) {
        const row = res.rows[0];
        const link: InstagramUserLinkRecord = {
          id: String(row.id),
          user_id: String(row.user_id),
          igsid: String(row.igsid),
          ig_username_hint: row.ig_username_hint ? String(row.ig_username_hint) : null,
          last_message_at: new Date(row.last_message_at).toISOString(),
          created_at: new Date(row.created_at).toISOString(),
        };
        userLinksByUserId.set(cleanUserId, link);
        userLinksByIgsid.set(link.igsid, link);
        return link;
      }
      const stale = userLinksByUserId.get(cleanUserId);
      if (stale) {
        userLinksByUserId.delete(cleanUserId);
        userLinksByIgsid.delete(stale.igsid);
      }
      return null;
    } catch {
      // Fall back to Supabase / memory
    }
  }

  const sbLookup = await getUserLinkByUserIdFromSupabase(cleanUserId);
  if (sbLookup.found) {
    if (sbLookup.link) {
      userLinksByUserId.set(cleanUserId, sbLookup.link);
      userLinksByIgsid.set(sbLookup.link.igsid, sbLookup.link);
      return sbLookup.link;
    }
    const stale = userLinksByUserId.get(cleanUserId);
    if (stale) {
      userLinksByUserId.delete(cleanUserId);
      userLinksByIgsid.delete(stale.igsid);
    }
    return null;
  }

  return userLinksByUserId.get(cleanUserId) || null;
}

export async function getInstagramUserLinkByIgsid(
  igsid: string
): Promise<InstagramUserLinkRecord | null> {
  const cleanIgsid = igsid.trim();

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        'SELECT id, user_id, igsid, ig_username_hint, last_message_at, created_at FROM instagram_user_links WHERE igsid = $1 LIMIT 1',
        [cleanIgsid]
      );
      if (res.rows[0]) {
        const row = res.rows[0];
        const link: InstagramUserLinkRecord = {
          id: String(row.id),
          user_id: String(row.user_id),
          igsid: String(row.igsid),
          ig_username_hint: row.ig_username_hint ? String(row.ig_username_hint) : null,
          last_message_at: new Date(row.last_message_at).toISOString(),
          created_at: new Date(row.created_at).toISOString(),
        };
        userLinksByIgsid.set(cleanIgsid, link);
        userLinksByUserId.set(link.user_id, link);
        return link;
      }
      const stale = userLinksByIgsid.get(cleanIgsid);
      if (stale) {
        userLinksByIgsid.delete(cleanIgsid);
        userLinksByUserId.delete(stale.user_id);
      }
      return null;
    } catch {
      // Fall back to Supabase / memory
    }
  }

  const sbLookup = await getUserLinkByIgsidFromSupabase(cleanIgsid);
  if (sbLookup.found) {
    if (sbLookup.link) {
      userLinksByIgsid.set(cleanIgsid, sbLookup.link);
      userLinksByUserId.set(sbLookup.link.user_id, sbLookup.link);
      return sbLookup.link;
    }
    const stale = userLinksByIgsid.get(cleanIgsid);
    if (stale) {
      userLinksByIgsid.delete(cleanIgsid);
      userLinksByUserId.delete(stale.user_id);
    }
    return null;
  }

  return userLinksByIgsid.get(cleanIgsid) || null;
}

export async function touchInstagramUserLinkLastMessage(
  igsid: string,
  nowMs = Date.now()
): Promise<void> {
  const link = await getInstagramUserLinkByIgsid(igsid);
  if (!link) return;
  const nowIso = new Date(nowMs).toISOString();
  link.last_message_at = nowIso;
  userLinksByIgsid.set(link.igsid, link);
  userLinksByUserId.set(link.user_id, link);

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        'UPDATE instagram_user_links SET last_message_at = $1 WHERE igsid = $2',
        [nowIso, link.igsid]
      );
    } catch {
      // ignore
    }
  }
  await touchUserLinkLastMessageInSupabase(link.igsid, nowIso);
}

export async function unlinkInstagramAccountByUserId(userId: string): Promise<boolean> {
  const cleanUserId = userId.trim();
  const existing = await getInstagramUserLinkByUserId(cleanUserId);
  if (existing) {
    userLinksByUserId.delete(cleanUserId);
    userLinksByIgsid.delete(existing.igsid);
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query('DELETE FROM instagram_user_links WHERE user_id = $1', [cleanUserId]);
    } catch {
      // ignore
    }
  }
  await unlinkUserByUserIdInSupabase(cleanUserId);
  return Boolean(existing);
}

/**
 * Idempotency guard for Meta webhook retries.
 * Returns `true` if `mid` has NOT been processed before (and records it),
 * or `false` if `mid` was already processed.
 */
export async function claimInstagramWebhookMid(
  mid: string,
  nowMs = Date.now()
): Promise<boolean> {
  const cleanMid = mid.trim();
  if (!cleanMid) return false;
  if (webhookDedupeByMid.has(cleanMid)) {
    return false;
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        'INSERT INTO instagram_webhook_dedupe (mid, received_at) VALUES ($1, $2) ON CONFLICT (mid) DO NOTHING RETURNING mid',
        [cleanMid, nowMs]
      );
      if (res.rowCount === 0) {
        webhookDedupeByMid.set(cleanMid, { mid: cleanMid, received_at: nowMs });
        return false;
      }
    } catch {
      // fall through to Supabase / in-memory dedupe
    }
  }

  const sbClaim = await claimWebhookMidInSupabase(cleanMid, nowMs);
  if (sbClaim === 'duplicate') {
    webhookDedupeByMid.set(cleanMid, { mid: cleanMid, received_at: nowMs });
    return false;
  }

  webhookDedupeByMid.set(cleanMid, { mid: cleanMid, received_at: nowMs });
  return true;
}

export async function createInstagramDmInboxItem(input: {
  id?: string;
  user_id: string;
  igsid: string;
  mid: string;
  media_type: InstagramDmMediaType;
  source_url?: string | null;
  sender_note?: string | null;
  command_mode?: InstagramDmCommandMode;
  status?: InstagramDmInboxStatus;
  error_message?: string | null;
  blueprint_summary_json?: InstagramDmVisualBreakdown | null;
  tailored_concepts_json?: InstagramDmTailoredConcept[];
  extracted_hook_template_json?: InstagramDmExtractedHookTemplate | null;
  adapted_hooks_json?: string[];
  lighting_breakdown_json?: InstagramDmLightingBreakdown | null;
  auto_board_json?: AiBoard | null;
  thumbnail_url?: string | null;
  bot_reply_preview?: string | null;
  is_simulated?: boolean;
  archived?: boolean;
  created_at?: string;
}): Promise<InstagramDmInboxRecord> {
  const parsedCommand = parseInstagramDmCommand(input.sender_note);
  const record: InstagramDmInboxRecord = {
    id: input.id || `igdm_${crypto.randomUUID()}`,
    user_id: input.user_id.trim(),
    igsid: input.igsid.trim(),
    mid: input.mid.trim(),
    media_type: input.media_type,
    source_url: input.source_url?.trim() || null,
    sender_note: input.sender_note?.trim() || null,
    command_mode: input.command_mode || parsedCommand.mode,
    status: input.status || 'processing',
    error_message: input.error_message || null,
    blueprint_summary_json: input.blueprint_summary_json || null,
    tailored_concepts_json: Array.isArray(input.tailored_concepts_json)
      ? input.tailored_concepts_json
      : [],
    extracted_hook_template_json: input.extracted_hook_template_json || null,
    adapted_hooks_json: Array.isArray(input.adapted_hooks_json) ? input.adapted_hooks_json : [],
    lighting_breakdown_json: input.lighting_breakdown_json || null,
    auto_board_json: input.auto_board_json || null,
    thumbnail_url: input.thumbnail_url || null,
    bot_reply_preview: input.bot_reply_preview || null,
    is_simulated: Boolean(input.is_simulated),
    archived: Boolean(input.archived),
    created_at: input.created_at || new Date().toISOString(),
  };

  dmInboxById.set(record.id, record);

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        `INSERT INTO instagram_dm_inbox (
           id, user_id, igsid, mid, media_type, source_url, sender_note, command_mode, status,
           error_message, blueprint_summary_json, tailored_concepts_json,
           extracted_hook_template_json, adapted_hooks_json, lighting_breakdown_json,
           auto_board_json, thumbnail_url,
           bot_reply_preview, is_simulated, archived, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17, $18, $19, $20, $21)`,
        [
          record.id,
          record.user_id,
          record.igsid,
          record.mid,
          record.media_type,
          record.source_url,
          record.sender_note,
          record.command_mode,
          record.status,
          record.error_message,
          record.blueprint_summary_json ? JSON.stringify(record.blueprint_summary_json) : null,
          JSON.stringify(record.tailored_concepts_json),
          record.extracted_hook_template_json
            ? JSON.stringify(record.extracted_hook_template_json)
            : null,
          JSON.stringify(record.adapted_hooks_json),
          record.lighting_breakdown_json ? JSON.stringify(record.lighting_breakdown_json) : null,
          record.auto_board_json ? JSON.stringify(record.auto_board_json) : null,
          record.thumbnail_url,
          record.bot_reply_preview,
          record.is_simulated,
          record.archived,
          record.created_at,
        ]
      );
    } catch (err) {
      console.warn('Could not insert instagram_dm_inbox row into PostgreSQL:', err);
    }
  }

  await upsertDmInboxItemToSupabase(record);

  return record;
}

export async function updateInstagramDmInboxItemSystem(
  id: string,
  updates: Partial<
    Pick<
      InstagramDmInboxRecord,
      | 'status'
      | 'error_message'
      | 'command_mode'
      | 'blueprint_summary_json'
      | 'tailored_concepts_json'
      | 'extracted_hook_template_json'
      | 'adapted_hooks_json'
      | 'lighting_breakdown_json'
      | 'auto_board_json'
      | 'thumbnail_url'
      | 'bot_reply_preview'
      | 'source_url'
      | 'sender_note'
    >
  >
): Promise<InstagramDmInboxRecord | null> {
  const existing = dmInboxById.get(id);
  if (!existing) return null;

  const updated: InstagramDmInboxRecord = {
    ...existing,
    ...(updates.status !== undefined ? { status: updates.status } : {}),
    ...(updates.error_message !== undefined ? { error_message: updates.error_message } : {}),
    ...(updates.command_mode !== undefined ? { command_mode: updates.command_mode } : {}),
    ...(updates.blueprint_summary_json !== undefined
      ? { blueprint_summary_json: updates.blueprint_summary_json }
      : {}),
    ...(updates.tailored_concepts_json !== undefined
      ? { tailored_concepts_json: updates.tailored_concepts_json }
      : {}),
    ...(updates.extracted_hook_template_json !== undefined
      ? { extracted_hook_template_json: updates.extracted_hook_template_json }
      : {}),
    ...(updates.adapted_hooks_json !== undefined
      ? { adapted_hooks_json: updates.adapted_hooks_json }
      : {}),
    ...(updates.lighting_breakdown_json !== undefined
      ? { lighting_breakdown_json: updates.lighting_breakdown_json }
      : {}),
    ...(updates.auto_board_json !== undefined ? { auto_board_json: updates.auto_board_json } : {}),
    ...(updates.thumbnail_url !== undefined ? { thumbnail_url: updates.thumbnail_url } : {}),
    ...(updates.bot_reply_preview !== undefined
      ? { bot_reply_preview: updates.bot_reply_preview }
      : {}),
    ...(updates.source_url !== undefined ? { source_url: updates.source_url } : {}),
    ...(updates.sender_note !== undefined ? { sender_note: updates.sender_note } : {}),
  };

  dmInboxById.set(id, updated);

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        `UPDATE instagram_dm_inbox
         SET status = $1,
             error_message = $2,
             command_mode = $3,
             blueprint_summary_json = $4::jsonb,
             tailored_concepts_json = $5::jsonb,
             extracted_hook_template_json = $6::jsonb,
             adapted_hooks_json = $7::jsonb,
             lighting_breakdown_json = $8::jsonb,
             auto_board_json = $9::jsonb,
             thumbnail_url = $10,
             bot_reply_preview = $11,
             source_url = $12,
             sender_note = $13
         WHERE id = $14`,
        [
          updated.status,
          updated.error_message,
          updated.command_mode,
          updated.blueprint_summary_json ? JSON.stringify(updated.blueprint_summary_json) : null,
          JSON.stringify(updated.tailored_concepts_json),
          updated.extracted_hook_template_json
            ? JSON.stringify(updated.extracted_hook_template_json)
            : null,
          JSON.stringify(updated.adapted_hooks_json),
          updated.lighting_breakdown_json ? JSON.stringify(updated.lighting_breakdown_json) : null,
          updated.auto_board_json ? JSON.stringify(updated.auto_board_json) : null,
          updated.thumbnail_url,
          updated.bot_reply_preview,
          updated.source_url,
          updated.sender_note,
          id,
        ]
      );
    } catch (err) {
      console.warn('Could not update instagram_dm_inbox row in PostgreSQL:', err);
    }
  }

  await upsertDmInboxItemToSupabase(updated);

  return updated;
}

export async function listInstagramDmInboxItems(
  userId: string,
  options?: {
    filter?: 'all' | 'ready' | 'processing' | 'archived';
  }
): Promise<InstagramDmInboxRecord[]> {
  const cleanUserId = userId.trim();
  const filter = options?.filter || 'all';

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        'SELECT * FROM instagram_dm_inbox WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100',
        [cleanUserId]
      );
      for (const row of res.rows) {
        const id = String(row.id);
        if (!dmInboxById.has(id)) {
          const senderNote = row.sender_note ? String(row.sender_note) : null;
          dmInboxById.set(id, {
            id,
            user_id: String(row.user_id),
            igsid: String(row.igsid),
            mid: String(row.mid),
            media_type: (row.media_type as InstagramDmMediaType) || 'ig_reel',
            source_url: row.source_url ? String(row.source_url) : null,
            sender_note: senderNote,
            command_mode:
              (row.command_mode as InstagramDmCommandMode) ||
              parseInstagramDmCommand(senderNote).mode,
            status: (row.status as InstagramDmInboxStatus) || 'ready',
            error_message: row.error_message ? String(row.error_message) : null,
            blueprint_summary_json:
              row.blueprint_summary_json && typeof row.blueprint_summary_json === 'object'
                ? (row.blueprint_summary_json as InstagramDmVisualBreakdown)
                : null,
            tailored_concepts_json: Array.isArray(row.tailored_concepts_json)
              ? (row.tailored_concepts_json as InstagramDmTailoredConcept[])
              : [],
            extracted_hook_template_json:
              row.extracted_hook_template_json &&
              typeof row.extracted_hook_template_json === 'object'
                ? (row.extracted_hook_template_json as InstagramDmExtractedHookTemplate)
                : null,
            adapted_hooks_json: Array.isArray(row.adapted_hooks_json)
              ? (row.adapted_hooks_json as string[])
              : [],
            lighting_breakdown_json:
              row.lighting_breakdown_json && typeof row.lighting_breakdown_json === 'object'
                ? (row.lighting_breakdown_json as InstagramDmLightingBreakdown)
                : null,
            auto_board_json:
              row.auto_board_json && typeof row.auto_board_json === 'object'
                ? (row.auto_board_json as AiBoard)
                : null,
            thumbnail_url: row.thumbnail_url ? String(row.thumbnail_url) : null,
            bot_reply_preview: row.bot_reply_preview ? String(row.bot_reply_preview) : null,
            is_simulated: Boolean(row.is_simulated),
            archived: Boolean(row.archived),
            created_at: new Date(row.created_at).toISOString(),
          });
        }
      }
    } catch {
      // fall through to Supabase / in-memory map
    }
  }

  const sbItems = await listDmInboxItemsFromSupabase(cleanUserId);
  if (sbItems.found) {
    for (const item of sbItems.items) {
      if (!dmInboxById.has(item.id)) {
        dmInboxById.set(item.id, item);
      }
    }
  }

  const userItems = Array.from(dmInboxById.values())
    .filter((item) => item.user_id === cleanUserId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return userItems.filter((item) => {
    if (filter === 'archived') return item.archived;
    if (item.archived) return false;
    if (filter === 'ready') return item.status === 'ready';
    if (filter === 'processing') return item.status === 'processing';
    return true;
  });
}

export async function getInstagramDmInboxItemById(
  userId: string,
  id: string
): Promise<InstagramDmInboxRecord | null> {
  const item = dmInboxById.get(id);
  if (!item || item.user_id !== userId.trim()) return null;
  return item;
}

export async function getInstagramDmInboxItemByIdSystem(
  id: string
): Promise<InstagramDmInboxRecord | null> {
  return dmInboxById.get(id.trim()) || null;
}

export async function setInstagramDmInboxItemArchived(
  userId: string,
  id: string,
  archived: boolean
): Promise<InstagramDmInboxRecord | null> {
  const existing = await getInstagramDmInboxItemById(userId, id);
  if (!existing) return null;

  const updated: InstagramDmInboxRecord = {
    ...existing,
    archived: Boolean(archived),
  };
  dmInboxById.set(id, updated);

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        'UPDATE instagram_dm_inbox SET archived = $1 WHERE id = $2 AND user_id = $3',
        [updated.archived, id, userId.trim()]
      );
    } catch {
      // ignore
    }
  }
  await upsertDmInboxItemToSupabase(updated);

  return updated;
}

export async function deleteInstagramDmInboxItem(
  userId: string,
  id: string
): Promise<boolean> {
  const existing = await getInstagramDmInboxItemById(userId, id);
  if (!existing) return false;
  dmInboxById.delete(id);

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        'DELETE FROM instagram_dm_inbox WHERE id = $1 AND user_id = $2',
        [id, userId.trim()]
      );
    } catch {
      // ignore
    }
  }
  await deleteDmInboxItemInSupabase(userId.trim(), id);
  return true;
}

// ============================================================================
// Part 6 — Per-User Daily Quota, Silent `usage_ledger` & Meta Data Deletion
// ============================================================================

export function getInstagramDmDailyQuotaLimit(): number {
  const parsed = Number(process.env.INSTAGRAM_DM_DAILY_QUOTA);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.floor(parsed);
  }
  return DEFAULT_INSTAGRAM_DM_DAILY_QUOTA;
}

function getUtcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getInstagramDmDailyQuotaStatus(
  userId: string,
  options?: {
    isAdmin?: boolean;
    enforceForAdmin?: boolean;
    nowMs?: number;
    limitOverride?: number;
  }
): {
  allowed: boolean;
  usedToday: number;
  limit: number;
  bypassedForAdmin: boolean;
} {
  const cleanUserId = userId.trim();
  const dayKey = getUtcDayKey(options?.nowMs);
  const key = `${cleanUserId}:${dayKey}`;
  const usedToday = dailyQuotaUsageByUserAndDay.get(key) || 0;
  const limit =
    typeof options?.limitOverride === 'number' && options.limitOverride > 0
      ? Math.floor(options.limitOverride)
      : getInstagramDmDailyQuotaLimit();
  const bypassedForAdmin = Boolean(options?.isAdmin && !options?.enforceForAdmin);

  return {
    allowed: bypassedForAdmin || usedToday < limit,
    usedToday,
    limit,
    bypassedForAdmin,
  };
}

export function checkAndConsumeInstagramDmDailyQuota(
  userId: string,
  options?: {
    isAdmin?: boolean;
    enforceForAdmin?: boolean;
    nowMs?: number;
    limitOverride?: number;
  }
): {
  allowed: boolean;
  usedToday: number;
  limit: number;
  bypassedForAdmin: boolean;
} {
  const cleanUserId = userId.trim();
  const dayKey = getUtcDayKey(options?.nowMs);
  const key = `${cleanUserId}:${dayKey}`;
  const currentUsed = dailyQuotaUsageByUserAndDay.get(key) || 0;
  const limit =
    typeof options?.limitOverride === 'number' && options.limitOverride > 0
      ? Math.floor(options.limitOverride)
      : getInstagramDmDailyQuotaLimit();
  const bypassedForAdmin = Boolean(options?.isAdmin && !options?.enforceForAdmin);

  if (!bypassedForAdmin && currentUsed >= limit) {
    return {
      allowed: false,
      usedToday: currentUsed,
      limit,
      bypassedForAdmin: false,
    };
  }

  const nextUsed = currentUsed + 1;
  dailyQuotaUsageByUserAndDay.set(key, nextUsed);
  return {
    allowed: true,
    usedToday: nextUsed,
    limit,
    bypassedForAdmin,
  };
}

export function estimateAiUsageUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  const cleanModel = (modelId || '').toLowerCase();
  const inTok = Math.max(0, inputTokens);
  const outTok = Math.max(0, outputTokens);

  // Unit-economics rate table per 1M tokens (USD)
  let inRatePer1M = 0.3;
  let outRatePer1M = 2.5;
  if (cleanModel.includes('pro')) {
    inRatePer1M = 1.25;
    outRatePer1M = 10.0;
  } else if (cleanModel.includes('lite')) {
    inRatePer1M = 0.075;
    outRatePer1M = 0.3;
  }

  const usd = (inTok / 1_000_000) * inRatePer1M + (outTok / 1_000_000) * outRatePer1M;
  return Number(usd.toFixed(6));
}

export async function recordUsageLedgerEntry(input: {
  user_id: string;
  workflow_type: UsageLedgerWorkflowType;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  estimated_usd?: number;
  created_at?: string;
}): Promise<UsageLedgerRecord> {
  const inputTokens = Math.max(0, Math.round(input.input_tokens));
  const outputTokens = Math.max(0, Math.round(input.output_tokens));
  const estimatedUsd =
    typeof input.estimated_usd === 'number' && Number.isFinite(input.estimated_usd)
      ? Number(input.estimated_usd.toFixed(6))
      : estimateAiUsageUsd(input.model_id, inputTokens, outputTokens);

  const entry: UsageLedgerRecord = {
    id: `usage_${crypto.randomUUID()}`,
    user_id: input.user_id.trim(),
    workflow_type: input.workflow_type,
    model_id: input.model_id.trim() || 'gemini-3.8-flash',
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    estimated_usd: estimatedUsd,
    created_at: input.created_at || new Date().toISOString(),
  };

  usageLedgerRecords.unshift(entry);
  if (usageLedgerRecords.length > 500) {
    usageLedgerRecords.length = 500;
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        `INSERT INTO usage_ledger (
           id, user_id, workflow_type, model_id, input_tokens, output_tokens, estimated_usd, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          entry.id,
          entry.user_id,
          entry.workflow_type,
          entry.model_id,
          entry.input_tokens,
          entry.output_tokens,
          entry.estimated_usd,
          entry.created_at,
        ]
      );
    } catch {
      // keep in-memory ledger intact
    }
  }

  return entry;
}

export async function listUsageLedgerEntries(options?: {
  userId?: string;
  limit?: number;
}): Promise<UsageLedgerRecord[]> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const filterUserId = options?.userId?.trim();
  const filtered = filterUserId
    ? usageLedgerRecords.filter((r) => r.user_id === filterUserId)
    : usageLedgerRecords;
  return filtered.slice(0, limit);
}

export async function getUsageLedgerSummary(options?: {
  userId?: string;
}): Promise<{
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedUsd: number;
  byWorkflow: Record<
    string,
    {
      runs: number;
      inputTokens: number;
      outputTokens: number;
      estimatedUsd: number;
    }
  >;
}> {
  const entries = await listUsageLedgerEntries({
    userId: options?.userId,
    limit: 200,
  });

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedUsd = 0;
  const byWorkflow: Record<
    string,
    { runs: number; inputTokens: number; outputTokens: number; estimatedUsd: number }
  > = {};

  for (const row of entries) {
    totalInputTokens += row.input_tokens;
    totalOutputTokens += row.output_tokens;
    totalEstimatedUsd += row.estimated_usd;
    const bucket = byWorkflow[row.workflow_type] || {
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedUsd: 0,
    };
    bucket.runs += 1;
    bucket.inputTokens += row.input_tokens;
    bucket.outputTokens += row.output_tokens;
    bucket.estimatedUsd = Number((bucket.estimatedUsd + row.estimated_usd).toFixed(6));
    byWorkflow[row.workflow_type] = bucket;
  }

  return {
    totalRuns: entries.length,
    totalInputTokens,
    totalOutputTokens,
    totalEstimatedUsd: Number(totalEstimatedUsd.toFixed(6)),
    byWorkflow,
  };
}

// ============================================================================
// Part 2 — Analyzed DM Counter & Server-Side Creator Memory Snapshot (Taste DNA)
// ============================================================================

export function incrementUserAnalyzedDmCount(userId: string): number {
  const clean = userId.trim();
  const next = (analyzedDmCountByUserId.get(clean) || 0) + 1;
  analyzedDmCountByUserId.set(clean, next);
  return next;
}

export function getUserAnalyzedDmCount(userId: string): number {
  return analyzedDmCountByUserId.get(userId.trim()) || 0;
}

export function getUserCreatorMemorySnapshot(userId: string): CreatorMemoryStore {
  const clean = userId.trim();
  const existing = creatorMemoryByUserId.get(clean);
  if (existing) return existing;
  return createEmptyCreatorMemoryStore();
}

export function saveUserCreatorMemorySnapshot(
  userId: string,
  memory: CreatorMemoryStore
): CreatorMemoryStore {
  const clean = userId.trim();
  const sanitized = sanitizeCreatorMemoryStore(memory);
  creatorMemoryByUserId.set(clean, sanitized);
  return sanitized;
}

// ============================================================================
// Part 6 — Meta Data Deletion Callback Cleanup (`deleteAllInstagramDataForIgsid`)
// ============================================================================

export async function deleteAllInstagramDataForIgsid(igsid: string): Promise<{
  deletedLinks: number;
  deletedInboxItems: number;
  deletedPairingCodes: number;
  affectedUserIds: string[];
  confirmationCode: string;
}> {
  const cleanIgsid = igsid.trim();
  const affectedUserIds = new Set<string>();
  let deletedLinks = 0;
  let deletedInboxItems = 0;
  let deletedPairingCodes = 0;

  const existingLink = userLinksByIgsid.get(cleanIgsid);
  if (existingLink) {
    affectedUserIds.add(existingLink.user_id);
    userLinksByIgsid.delete(cleanIgsid);
    userLinksByUserId.delete(existingLink.user_id);
    deletedLinks += 1;
  }

  for (const [id, item] of dmInboxById.entries()) {
    if (item.igsid === cleanIgsid || affectedUserIds.has(item.user_id)) {
      affectedUserIds.add(item.user_id);
      dmInboxById.delete(id);
      deletedInboxItems += 1;
    }
  }

  for (const [code, record] of pairingCodesByCode.entries()) {
    if (affectedUserIds.has(record.user_id)) {
      pairingCodesByCode.delete(code);
      deletedPairingCodes += 1;
    }
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      const linkRes = await pool.query(
        'DELETE FROM instagram_user_links WHERE igsid = $1 RETURNING user_id',
        [cleanIgsid]
      );
      for (const r of linkRes.rows) {
        if (r.user_id) affectedUserIds.add(String(r.user_id));
      }
      await pool.query('DELETE FROM instagram_dm_inbox WHERE igsid = $1', [cleanIgsid]);
      for (const uid of affectedUserIds) {
        await pool.query('DELETE FROM instagram_pairing_codes WHERE user_id = $1', [uid]);
      }
    } catch {
      // ignore SQL fallback errors
    }
  }

  const confirmationCode = `del_${crypto.randomBytes(6).toString('hex')}`;
  const confirmationRecord: MetaDataDeletionConfirmationRecord = {
    confirmation_code: confirmationCode,
    igsid: cleanIgsid,
    deleted_links: deletedLinks,
    deleted_inbox_items: deletedInboxItems,
    deleted_pairing_codes: deletedPairingCodes,
    created_at: new Date().toISOString(),
  };
  dataDeletionConfirmations.set(confirmationCode, confirmationRecord);

  return {
    deletedLinks,
    deletedInboxItems,
    deletedPairingCodes,
    affectedUserIds: Array.from(affectedUserIds),
    confirmationCode,
  };
}

export function getMetaDataDeletionConfirmation(
  confirmationCode: string
): MetaDataDeletionConfirmationRecord | null {
  return dataDeletionConfirmations.get(confirmationCode.trim()) || null;
}

// ============================================================================
// Recent Webhook Activity Log (Last 10 POST /api/webhooks/instagram events)
// ============================================================================

export async function recordInstagramWebhookLog(input: {
  http_status: number;
  signature_valid: boolean;
  signature_detail?: string | null;
  sender_igsid?: string | null;
  matched_code?: string | null;
  matched_reel_url?: string | null;
  action_kind?: string | null;
  outbound_reply_status: InstagramWebhookOutboundReplyStatus;
  outbound_reply_error?: string | null;
  payload_format?: 'messaging' | 'changes' | 'mixed' | 'unknown';
  received_at?: string;
}): Promise<InstagramWebhookLogRecord> {
  const record: InstagramWebhookLogRecord = {
    id: `igwh_${crypto.randomUUID()}`,
    received_at: input.received_at || new Date().toISOString(),
    http_status: input.http_status,
    signature_valid: Boolean(input.signature_valid),
    signature_detail: input.signature_detail ? String(input.signature_detail).slice(0, 160) : null,
    sender_igsid: input.sender_igsid ? String(input.sender_igsid).slice(0, 120) : null,
    matched_code: input.matched_code ? String(input.matched_code).slice(0, 40) : null,
    matched_reel_url: input.matched_reel_url ? String(input.matched_reel_url).slice(0, 400) : null,
    action_kind: input.action_kind ? String(input.action_kind).slice(0, 60) : null,
    outbound_reply_status: input.outbound_reply_status,
    outbound_reply_error: input.outbound_reply_error
      ? String(input.outbound_reply_error).slice(0, 500)
      : null,
    payload_format: input.payload_format || 'unknown',
  };

  webhookActivityLogs.unshift(record);
  if (webhookActivityLogs.length > 50) {
    webhookActivityLogs.length = 50;
  }

  if (await ensureInstagramBotSqlTables()) {
    try {
      await pool.query(
        `INSERT INTO instagram_webhook_logs (
           id, received_at, http_status, signature_valid, signature_detail,
           sender_igsid, matched_code, matched_reel_url, action_kind,
           outbound_reply_status, outbound_reply_error, payload_format
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          record.id,
          record.received_at,
          record.http_status,
          record.signature_valid,
          record.signature_detail,
          record.sender_igsid,
          record.matched_code,
          record.matched_reel_url,
          record.action_kind,
          record.outbound_reply_status,
          record.outbound_reply_error,
          record.payload_format,
        ]
      );
      // Keep the persisted table tidy (retain newest 50 rows)
      await pool.query(
        `DELETE FROM instagram_webhook_logs
         WHERE id NOT IN (
           SELECT id FROM instagram_webhook_logs ORDER BY received_at DESC LIMIT 50
         )`
      );
    } catch {
      // Keep in-memory log intact
    }
  }

  return record;
}

export async function listInstagramWebhookLogs(limit = 10): Promise<InstagramWebhookLogRecord[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit || 10)));

  if (await ensureInstagramBotSqlTables()) {
    try {
      const res = await pool.query(
        `SELECT id, received_at, http_status, signature_valid, signature_detail,
                sender_igsid, matched_code, matched_reel_url, action_kind,
                outbound_reply_status, outbound_reply_error, payload_format
         FROM instagram_webhook_logs
         ORDER BY received_at DESC
         LIMIT $1`,
        [safeLimit]
      );
      return res.rows.map((row) => ({
        id: String(row.id),
        received_at: new Date(row.received_at).toISOString(),
        http_status: Number(row.http_status),
        signature_valid: Boolean(row.signature_valid),
        signature_detail: row.signature_detail ? String(row.signature_detail) : null,
        sender_igsid: row.sender_igsid ? String(row.sender_igsid) : null,
        matched_code: row.matched_code ? String(row.matched_code) : null,
        matched_reel_url: row.matched_reel_url ? String(row.matched_reel_url) : null,
        action_kind: row.action_kind ? String(row.action_kind) : null,
        outbound_reply_status:
          row.outbound_reply_status === 'sent' ||
          row.outbound_reply_status === 'failed' ||
          row.outbound_reply_status === 'simulated'
            ? row.outbound_reply_status
            : 'skipped',
        outbound_reply_error: row.outbound_reply_error ? String(row.outbound_reply_error) : null,
        payload_format:
          row.payload_format === 'messaging' ||
          row.payload_format === 'changes' ||
          row.payload_format === 'mixed'
            ? row.payload_format
            : 'unknown',
      }));
    } catch {
      // Fall back to in-memory log
    }
  }

  return webhookActivityLogs.slice(0, safeLimit);
}

export function resetInstagramBotStoreForTests(): void {
  bypassSqlForTests = true;
  setIgDmSupabasePersistenceDisabledForTests(true);
  clearWebhookReceiptsForTests();
  runtimeBotConfigOverride = null;
  lastBotConfigSqlLoadedAtMs = 0;
  pairingCodesByCode.clear();
  userLinksByIgsid.clear();
  userLinksByUserId.clear();
  webhookDedupeByMid.clear();
  webhookActivityLogs.length = 0;
  dmInboxById.clear();
  usageLedgerRecords.length = 0;
  dailyQuotaUsageByUserAndDay.clear();
  analyzedDmCountByUserId.clear();
  creatorMemoryByUserId.clear();
  dataDeletionConfirmations.clear();
}



