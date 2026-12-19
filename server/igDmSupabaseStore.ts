import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAuthAdminClient } from '../src/lib/supabaseAdmin.ts';
import type {
  InstagramBotConfigRecord,
  InstagramDmInboxRecord,
  InstagramPairingCodeRecord,
  InstagramUserLinkRecord,
} from '../src/db/index.ts';
import type {
  IgDmWebhookReceipt,
  IgWebhookActionOutcome,
  IgWebhookSignatureStatus,
} from './igDmWebhookLog.ts';

const TABLE_MISSING_COOLDOWN_MS = 30 * 1000;
const missingTableUntilMs = new Map<string, number>();
const lastTableErrorByName = new Map<string, string>();

let supabasePersistenceDisabledForTests = false;

export const INSTAGRAM_DM_SUPABASE_TABLES = [
  { name: 'instagram_pairing_codes', probeColumn: 'code' },
  { name: 'instagram_user_links', probeColumn: 'id' },
  { name: 'instagram_dm_inbox', probeColumn: 'id' },
  { name: 'instagram_webhook_dedupe', probeColumn: 'mid' },
  { name: 'instagram_bot_config', probeColumn: 'singleton_id' },
  { name: 'instagram_webhook_logs', probeColumn: 'id' },
] as const;

export interface SupabaseTableProbeEntry {
  name: string;
  exists: boolean;
  error?: string;
}

export interface SupabaseTableHealthCheckResult {
  ok: boolean;
  serviceRoleConfigured: boolean;
  tables: SupabaseTableProbeEntry[];
}

export function setIgDmSupabasePersistenceDisabledForTests(disabled: boolean): void {
  supabasePersistenceDisabledForTests = disabled;
  if (disabled) {
    missingTableUntilMs.clear();
    lastTableErrorByName.clear();
  }
}

function getClient(): SupabaseClient | null {
  if (supabasePersistenceDisabledForTests) return null;
  return getSupabaseAuthAdminClient();
}

export function isSupabaseServiceRoleConfigured(): boolean {
  return Boolean(getClient());
}

function isTableTemporarilyUnavailable(table: string): boolean {
  const until = missingTableUntilMs.get(table);
  if (!until) return false;
  if (Date.now() >= until) {
    missingTableUntilMs.delete(table);
    return false;
  }
  return true;
}

function formatSupabaseError(error: unknown): string {
  const errObj = error as { code?: string; message?: string; details?: string } | null;
  const code = String(errObj?.code || '').trim();
  const msg = String(errObj?.message || '').trim();
  if (code && msg) return `${code}: ${msg}`;
  return msg || code || (error instanceof Error ? error.message : String(error || 'unknown error'));
}

function handleSupabaseTableError(table: string, error: unknown): void {
  const formatted = formatSupabaseError(error);
  lastTableErrorByName.set(table, formatted);
  const errObj = error as { code?: string; message?: string } | null;
  const code = String(errObj?.code || '').trim();
  const msg = String(errObj?.message || '');
  // PGRST205 / 42P01 = relation/table not found in schema cache
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /could not find the table|relation .* does not exist/i.test(msg)
  ) {
    missingTableUntilMs.set(table, Date.now() + TABLE_MISSING_COOLDOWN_MS);
  }
  console.warn(`[IG DM Supabase Store] ${table} error:`, formatted);
}

export function getLastSupabaseErrorForTable(table: string): string | null {
  return lastTableErrorByName.get(table) || null;
}

export function getSupabaseIgTablesUnavailable(): string[] {
  const now = Date.now();
  const unavailable: string[] = [];
  for (const [table, until] of missingTableUntilMs.entries()) {
    if (now < until) {
      unavailable.push(table);
    }
  }
  return unavailable;
}

/**
 * Executes a lightweight live `SELECT <col> LIMIT 1` probe against every Instagram DM
 * Supabase table using the Service Role client. Never swallows missing-table or schema errors.
 */
export async function probeInstagramSupabaseTables(): Promise<SupabaseTableHealthCheckResult> {
  const client = getClient();
  if (!client) {
    return {
      ok: false,
      serviceRoleConfigured: false,
      tables: INSTAGRAM_DM_SUPABASE_TABLES.map((t) => ({
        name: t.name,
        exists: false,
        error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY not configured',
      })),
    };
  }

  const results = await Promise.all(
    INSTAGRAM_DM_SUPABASE_TABLES.map(async ({ name, probeColumn }): Promise<SupabaseTableProbeEntry> => {
      try {
        const { error } = await client.from(name).select(probeColumn).limit(1);
        if (error) {
          const formatted = formatSupabaseError(error);
          lastTableErrorByName.set(name, formatted);
          const code = String((error as { code?: string }).code || '').trim();
          const msg = String((error as { message?: string }).message || '');
          const missing =
            code === '42P01' ||
            code === 'PGRST205' ||
            /could not find the table|relation .* does not exist/i.test(msg);
          if (missing) {
            missingTableUntilMs.set(name, Date.now() + TABLE_MISSING_COOLDOWN_MS);
          }
          return {
            name,
            exists: !missing,
            error: formatted,
          };
        }
        missingTableUntilMs.delete(name);
        lastTableErrorByName.delete(name);
        return { name, exists: true };
      } catch (err) {
        const formatted = formatSupabaseError(err);
        lastTableErrorByName.set(name, formatted);
        return { name, exists: false, error: formatted };
      }
    })
  );

  return {
    ok: results.every((r) => r.exists && !r.error),
    serviceRoleConfigured: true,
    tables: results,
  };
}

// ============================================================================
// Bot Config
// ============================================================================

export async function loadBotConfigFromSupabase(): Promise<InstagramBotConfigRecord | null> {
  const table = 'instagram_bot_config';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return null;
  try {
    const { data, error } = await client
      .from(table)
      .select(
        'bot_handle, ig_account_id, login_config_id, access_token, app_secret, webhook_verify_token, updated_at, updated_by'
      )
      .eq('singleton_id', 1)
      .maybeSingle();

    if (error) {
      handleSupabaseTableError(table, error);
      return null;
    }
    if (!data) return null;

    return {
      bot_handle: String(data.bot_handle || '').trim(),
      ig_account_id: String(data.ig_account_id || '').trim(),
      login_config_id: String(data.login_config_id || '').trim(),
      access_token: String(data.access_token || '').trim(),
      app_secret: String(data.app_secret || '').trim(),
      webhook_verify_token: String(data.webhook_verify_token || '').trim(),
      updated_at: data.updated_at ? new Date(String(data.updated_at)).toISOString() : new Date().toISOString(),
      updated_by: String(data.updated_by || 'admin'),
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return null;
  }
}

export async function saveBotConfigToSupabase(
  record: InstagramBotConfigRecord
): Promise<boolean> {
  const table = 'instagram_bot_config';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return false;
  try {
    const { error } = await client.from(table).upsert(
      {
        singleton_id: 1,
        bot_handle: record.bot_handle,
        ig_account_id: record.ig_account_id,
        login_config_id: record.login_config_id,
        access_token: record.access_token,
        app_secret: record.app_secret,
        webhook_verify_token: record.webhook_verify_token,
        updated_at: record.updated_at,
        updated_by: record.updated_by,
      },
      { onConflict: 'singleton_id' }
    );
    if (error) {
      handleSupabaseTableError(table, error);
      return false;
    }
    return true;
  } catch (err) {
    handleSupabaseTableError(table, err);
    return false;
  }
}

// ============================================================================
// Pairing Codes (`instagram_pairing_codes`)
// ============================================================================

export async function deleteUnusedPairingCodesForUserInSupabase(userId: string): Promise<void> {
  const table = 'instagram_pairing_codes';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return;
  try {
    const { error } = await client
      .from(table)
      .delete()
      .eq('user_id', userId)
      .is('used_at', null);
    if (error) handleSupabaseTableError(table, error);
  } catch (err) {
    handleSupabaseTableError(table, err);
  }
}

export async function savePairingCodeToSupabase(
  record: InstagramPairingCodeRecord
): Promise<'saved' | 'collision' | 'unavailable'> {
  const table = 'instagram_pairing_codes';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return 'unavailable';
  try {
    // Check if an active, unexpired, unused code owned by another user already holds this 4-digit slot
    const { data: existing, error: lookupError } = await client
      .from(table)
      .select('code, user_id, expires_at, used_at')
      .eq('code', record.code)
      .maybeSingle();

    if (lookupError) {
      handleSupabaseTableError(table, lookupError);
      return 'unavailable';
    }

    const nowMs = Date.now();
    if (
      existing &&
      existing.used_at === null &&
      Number(existing.expires_at) > nowMs &&
      String(existing.user_id) !== record.user_id
    ) {
      return 'collision';
    }

    const { error } = await client.from(table).upsert(
      {
        code: record.code,
        user_id: record.user_id,
        expires_at: record.expires_at,
        used_at: record.used_at,
      },
      { onConflict: 'code' }
    );
    if (error) {
      handleSupabaseTableError(table, error);
      return 'unavailable';
    }
    lastTableErrorByName.delete(table);
    return 'saved';
  } catch (err) {
    handleSupabaseTableError(table, err);
    return 'unavailable';
  }
}

export async function getActivePairingCodeForUserFromSupabase(
  userId: string,
  nowMs: number
): Promise<{ found: true; record: InstagramPairingCodeRecord | null } | { found: false }> {
  const table = 'instagram_pairing_codes';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  try {
    const { data, error } = await client
      .from(table)
      .select('code, user_id, expires_at, used_at')
      .eq('user_id', userId)
      .is('used_at', null)
      .gt('expires_at', nowMs)
      .order('expires_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    if (!data) {
      return { found: true, record: null };
    }
    return {
      found: true,
      record: {
        code: String(data.code),
        user_id: String(data.user_id),
        expires_at: Number(data.expires_at),
        used_at: data.used_at !== null && data.used_at !== undefined ? Number(data.used_at) : null,
      },
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}

export async function lookupPairingCodeFromSupabase(
  code: string
): Promise<{ found: true; record: InstagramPairingCodeRecord | null } | { found: false }> {
  const table = 'instagram_pairing_codes';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  try {
    const { data, error } = await client
      .from(table)
      .select('code, user_id, expires_at, used_at')
      .eq('code', code)
      .maybeSingle();

    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    if (!data) {
      return { found: true, record: null };
    }
    return {
      found: true,
      record: {
        code: String(data.code),
        user_id: String(data.user_id),
        expires_at: Number(data.expires_at),
        used_at: data.used_at !== null && data.used_at !== undefined ? Number(data.used_at) : null,
      },
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}

export async function markPairingCodeUsedInSupabase(
  code: string,
  nowMs: number
): Promise<'marked' | 'already_used' | 'missing_row' | 'unavailable'> {
  const table = 'instagram_pairing_codes';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return 'unavailable';
  try {
    const { data, error } = await client
      .from(table)
      .update({ used_at: nowMs })
      .eq('code', code)
      .is('used_at', null)
      .select('code');

    if (error) {
      handleSupabaseTableError(table, error);
      return 'unavailable';
    }
    if (!Array.isArray(data) || data.length === 0) {
      // Distinguish a row that was already consumed by another request vs a row missing from Supabase
      const { data: existing, error: checkError } = await client
        .from(table)
        .select('used_at')
        .eq('code', code)
        .maybeSingle();
      if (checkError) {
        handleSupabaseTableError(table, checkError);
        return 'unavailable';
      }
      if (!existing) {
        return 'missing_row';
      }
      return 'already_used';
    }
    lastTableErrorByName.delete(table);
    return 'marked';
  } catch (err) {
    handleSupabaseTableError(table, err);
    return 'unavailable';
  }
}

// ============================================================================
// User Links (`instagram_user_links`)
// ============================================================================

export async function upsertUserLinkToSupabase(record: InstagramUserLinkRecord): Promise<boolean> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return false;
  try {
    // Clean any conflicting link for the same user_id or igsid before inserting
    const delUser = await client.from(table).delete().eq('user_id', record.user_id);
    if (delUser.error) {
      handleSupabaseTableError(table, delUser.error);
      return false;
    }
    const delIgsid = await client.from(table).delete().eq('igsid', record.igsid);
    if (delIgsid.error) {
      handleSupabaseTableError(table, delIgsid.error);
      return false;
    }
    const { error } = await client.from(table).insert({
      id: record.id,
      user_id: record.user_id,
      igsid: record.igsid,
      ig_username_hint: record.ig_username_hint,
      last_message_at: record.last_message_at,
      created_at: record.created_at,
    });
    if (error) {
      handleSupabaseTableError(table, error);
      return false;
    }
    lastTableErrorByName.delete(table);
    return true;
  } catch (err) {
    handleSupabaseTableError(table, err);
    return false;
  }
}

export async function getUserLinkByUserIdFromSupabase(
  userId: string
): Promise<{ found: true; link: InstagramUserLinkRecord | null } | { found: false }> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  try {
    const { data, error } = await client
      .from(table)
      .select('id, user_id, igsid, ig_username_hint, last_message_at, created_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    if (!data) return { found: true, link: null };
    return {
      found: true,
      link: {
        id: String(data.id),
        user_id: String(data.user_id),
        igsid: String(data.igsid),
        ig_username_hint: data.ig_username_hint ? String(data.ig_username_hint) : null,
        last_message_at: new Date(String(data.last_message_at)).toISOString(),
        created_at: new Date(String(data.created_at)).toISOString(),
      },
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}

export async function getUserLinkByIgsidFromSupabase(
  igsid: string
): Promise<{ found: true; link: InstagramUserLinkRecord | null } | { found: false }> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  try {
    const { data, error } = await client
      .from(table)
      .select('id, user_id, igsid, ig_username_hint, last_message_at, created_at')
      .eq('igsid', igsid)
      .maybeSingle();

    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    if (!data) return { found: true, link: null };
    return {
      found: true,
      link: {
        id: String(data.id),
        user_id: String(data.user_id),
        igsid: String(data.igsid),
        ig_username_hint: data.ig_username_hint ? String(data.ig_username_hint) : null,
        last_message_at: new Date(String(data.last_message_at)).toISOString(),
        created_at: new Date(String(data.created_at)).toISOString(),
      },
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}

export async function touchUserLinkLastMessageInSupabase(
  igsid: string,
  lastMessageAtIso: string
): Promise<void> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return;
  try {
    const { error } = await client
      .from(table)
      .update({ last_message_at: lastMessageAtIso })
      .eq('igsid', igsid);
    if (error) handleSupabaseTableError(table, error);
  } catch (err) {
    handleSupabaseTableError(table, err);
  }
}

export async function unlinkUserByUserIdInSupabase(userId: string): Promise<void> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return;
  try {
    const { error } = await client.from(table).delete().eq('user_id', userId);
    if (error) handleSupabaseTableError(table, error);
  } catch (err) {
    handleSupabaseTableError(table, err);
  }
}

export async function updateUserLinkUsernameHintInSupabase(
  igsid: string,
  igUsernameHint: string
): Promise<void> {
  const table = 'instagram_user_links';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return;
  try {
    const { error } = await client
      .from(table)
      .update({ ig_username_hint: igUsernameHint })
      .eq('igsid', igsid);
    if (error) handleSupabaseTableError(table, error);
  } catch (err) {
    handleSupabaseTableError(table, err);
  }
}

// ============================================================================
// Webhook Dedupe (`instagram_webhook_dedupe`)
// ============================================================================

export async function claimWebhookMidInSupabase(
  mid: string,
  receivedAtMs: number
): Promise<'claimed' | 'duplicate' | 'unavailable'> {
  const table = 'instagram_webhook_dedupe';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return 'unavailable';
  try {
    const { error } = await client.from(table).insert({
      mid,
      received_at: receivedAtMs,
    });
    if (error) {
      const code = String((error as { code?: string }).code || '');
      if (code === '23505') {
        return 'duplicate';
      }
      handleSupabaseTableError(table, error);
      return 'unavailable';
    }
    return 'claimed';
  } catch (err) {
    handleSupabaseTableError(table, err);
    return 'unavailable';
  }
}

// ============================================================================
// DM Inbox Items (`instagram_dm_inbox`)
// ============================================================================

function parseJsonColumn<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function mapSupabaseInboxRow(row: Record<string, unknown>): InstagramDmInboxRecord {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    igsid: String(row.igsid),
    mid: String(row.mid),
    media_type: String(row.media_type) as InstagramDmInboxRecord['media_type'],
    source_url: row.source_url ? String(row.source_url) : null,
    sender_note: row.sender_note ? String(row.sender_note) : null,
    command_mode: (row.command_mode ? String(row.command_mode) : 'default') as InstagramDmInboxRecord['command_mode'],
    status: String(row.status) as InstagramDmInboxRecord['status'],
    error_message: row.error_message ? String(row.error_message) : null,
    blueprint_summary_json: parseJsonColumn(row.blueprint_summary_json, null),
    tailored_concepts_json: parseJsonColumn(row.tailored_concepts_json, []),
    extracted_hook_template_json: parseJsonColumn(row.extracted_hook_template_json, null),
    adapted_hooks_json: parseJsonColumn(row.adapted_hooks_json, []),
    lighting_breakdown_json: parseJsonColumn(row.lighting_breakdown_json, null),
    auto_board_json: parseJsonColumn(row.auto_board_json, null),
    thumbnail_url: row.thumbnail_url ? String(row.thumbnail_url) : null,
    bot_reply_preview: row.bot_reply_preview ? String(row.bot_reply_preview) : null,
    is_simulated: Boolean(row.is_simulated),
    archived: Boolean(row.archived),
    created_at: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
  };
}

export async function upsertDmInboxItemToSupabase(
  record: InstagramDmInboxRecord
): Promise<boolean> {
  const table = 'instagram_dm_inbox';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return false;
  try {
    const { error } = await client.from(table).upsert(
      {
        id: record.id,
        user_id: record.user_id,
        igsid: record.igsid,
        mid: record.mid,
        media_type: record.media_type,
        source_url: record.source_url,
        sender_note: record.sender_note,
        command_mode: record.command_mode,
        status: record.status,
        error_message: record.error_message,
        blueprint_summary_json: record.blueprint_summary_json,
        tailored_concepts_json: record.tailored_concepts_json,
        extracted_hook_template_json: record.extracted_hook_template_json,
        adapted_hooks_json: record.adapted_hooks_json,
        lighting_breakdown_json: record.lighting_breakdown_json,
        auto_board_json: record.auto_board_json,
        thumbnail_url: record.thumbnail_url,
        bot_reply_preview: record.bot_reply_preview,
        is_simulated: record.is_simulated,
        archived: record.archived,
        created_at: record.created_at,
      },
      { onConflict: 'id' }
    );
    if (error) {
      handleSupabaseTableError(table, error);
      return false;
    }
    return true;
  } catch (err) {
    handleSupabaseTableError(table, err);
    return false;
  }
}

export async function listDmInboxItemsFromSupabase(
  userId: string
): Promise<{ found: true; items: InstagramDmInboxRecord[] } | { found: false }> {
  const table = 'instagram_dm_inbox';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  try {
    const { data, error } = await client
      .from(table)
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    const rows = Array.isArray(data) ? data : [];
    return {
      found: true,
      items: rows.map((r) => mapSupabaseInboxRow(r as Record<string, unknown>)),
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}

export async function deleteDmInboxItemInSupabase(userId: string, id: string): Promise<void> {
  const table = 'instagram_dm_inbox';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return;
  try {
    const { error } = await client
      .from(table)
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) handleSupabaseTableError(table, error);
  } catch (err) {
    handleSupabaseTableError(table, err);
  }
}

// ============================================================================
// Live Webhook Diagnostic Receipts (`public.instagram_webhook_logs`)
// ============================================================================

const VALID_SIGNATURE_STATUSES = new Set<IgWebhookSignatureStatus>([
  'valid',
  'invalid',
  'missing',
  'unconfigured',
  'not_applicable',
]);

const VALID_ACTION_OUTCOMES = new Set<IgWebhookActionOutcome>([
  'VERIFIED_CHALLENGE',
  'PAIRED_SUCCESS',
  'CODE_NOT_FOUND_OR_EXPIRED',
  'REEL_INGESTED',
  'IGNORED_ECHO',
  'SIGNATURE_FAILED',
  'UNPAIRED_SENDER',
  'NO_ACTIONABLE_EVENT',
]);

function mapSupabaseWebhookReceiptRow(row: Record<string, unknown>): IgDmWebhookReceipt {
  const rawMethod = String(row.method || '').trim().toUpperCase();
  const method: 'GET' | 'POST' = rawMethod === 'GET' ? 'GET' : 'POST';

  const rawSigStatus = String(row.signature_status || '').trim().toLowerCase() as IgWebhookSignatureStatus;
  let signatureStatus: IgWebhookSignatureStatus = VALID_SIGNATURE_STATUSES.has(rawSigStatus)
    ? rawSigStatus
    : typeof row.signature_valid === 'boolean'
      ? row.signature_valid
        ? 'valid'
        : 'invalid'
      : 'not_applicable';
  if (method === 'GET' && !VALID_SIGNATURE_STATUSES.has(rawSigStatus)) {
    signatureStatus = 'not_applicable';
  }

  const rawOutcome = String(row.action_outcome || '').trim().toUpperCase() as IgWebhookActionOutcome;
  let actionOutcome: IgWebhookActionOutcome = VALID_ACTION_OUTCOMES.has(rawOutcome)
    ? rawOutcome
    : 'NO_ACTIONABLE_EVENT';
  if (!VALID_ACTION_OUTCOMES.has(rawOutcome) && typeof row.action_kind === 'string') {
    const ak = row.action_kind.toLowerCase();
    if (ak.includes('signature')) actionOutcome = 'SIGNATURE_FAILED';
    else if (ak.includes('pairing')) actionOutcome = 'PAIRED_SUCCESS';
    else if (ak.includes('queued_media')) actionOutcome = 'REEL_INGESTED';
    else if (ak.includes('echo')) actionOutcome = 'IGNORED_ECHO';
  }

  const rawSender =
    typeof row.sender_id_masked === 'string' && row.sender_id_masked.trim()
      ? row.sender_id_masked.trim()
      : typeof row.sender_igsid === 'string' && row.sender_igsid.trim()
        ? row.sender_igsid.trim().length <= 4
          ? '••••'
          : `••••${row.sender_igsid.trim().slice(-4)}`
        : null;

  const rawCode =
    typeof row.extracted_code === 'string' && row.extracted_code.trim()
      ? row.extracted_code.trim()
      : typeof row.matched_code === 'string' && row.matched_code.trim()
        ? row.matched_code.trim()
        : null;

  return {
    id: String(row.id || ''),
    receivedAt: row.received_at
      ? new Date(String(row.received_at)).toISOString()
      : new Date().toISOString(),
    method,
    path:
      typeof row.path === 'string' && row.path.trim()
        ? row.path.trim()
        : '/api/webhooks/instagram',
    signatureStatus,
    matchedSecretEnv:
      typeof row.matched_secret_env === 'string' && row.matched_secret_env.trim()
        ? row.matched_secret_env.trim()
        : null,
    object: typeof row.object === 'string' && row.object.trim() ? row.object.trim() : null,
    eventCount:
      typeof row.event_count === 'number' && Number.isFinite(row.event_count)
        ? Math.max(0, Math.floor(row.event_count))
        : 0,
    senderIdMasked: rawSender,
    extractedCode: rawCode,
    actionOutcome,
    dbWriteStatus:
      typeof row.db_write_status === 'string' && row.db_write_status.trim()
        ? row.db_write_status.trim()
        : null,
    replyStatus:
      typeof row.reply_status === 'string' && row.reply_status.trim()
        ? row.reply_status.trim()
        : typeof row.outbound_reply_status === 'string' && row.outbound_reply_status.trim()
          ? row.outbound_reply_status.trim()
          : 'skipped',
    detail:
      typeof row.detail === 'string' && row.detail.trim()
        ? row.detail.trim()
        : typeof row.outbound_reply_error === 'string' && row.outbound_reply_error.trim()
          ? row.outbound_reply_error.trim()
          : typeof row.signature_detail === 'string' && row.signature_detail.trim()
            ? row.signature_detail.trim()
            : null,
  };
}

export async function upsertWebhookReceiptToSupabase(
  receipt: IgDmWebhookReceipt
): Promise<boolean> {
  const table = 'instagram_webhook_logs';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return false;
  const canonicalPayload = {
    id: receipt.id,
    received_at: receipt.receivedAt,
    method: receipt.method,
    path: receipt.path,
    signature_status: receipt.signatureStatus,
    matched_secret_env: receipt.matchedSecretEnv,
    object: receipt.object,
    event_count: receipt.eventCount,
    sender_id_masked: receipt.senderIdMasked,
    extracted_code: receipt.extractedCode,
    action_outcome: receipt.actionOutcome,
    db_write_status: receipt.dbWriteStatus,
    reply_status: receipt.replyStatus,
    detail: receipt.detail,
  };
  try {
    const { error } = await client
      .from(table)
      .upsert(canonicalPayload, { onConflict: 'id' });
    if (!error) return true;

    const code = String((error as { code?: string }).code || '').trim();
    // If table also carries legacy NOT NULL columns (http_status, signature_valid, etc.), retry once with them populated
    if (code === '23502') {
      const httpStatus = receipt.replyStatus.startsWith('401')
        ? 401
        : receipt.replyStatus.startsWith('403')
          ? 403
          : receipt.replyStatus.startsWith('400')
            ? 400
            : 200;
      const { error: retryErr } = await client.from(table).upsert(
        {
          ...canonicalPayload,
          http_status: httpStatus,
          signature_valid:
            receipt.signatureStatus === 'valid' || receipt.signatureStatus === 'not_applicable',
          signature_detail: receipt.matchedSecretEnv || receipt.detail,
          sender_igsid: receipt.senderIdMasked,
          matched_code: receipt.extractedCode,
          action_kind: receipt.actionOutcome,
          outbound_reply_status: receipt.replyStatus,
        },
        { onConflict: 'id' }
      );
      if (!retryErr) return true;
      handleSupabaseTableError(table, retryErr);
      return false;
    }

    handleSupabaseTableError(table, error);
    return false;
  } catch (err) {
    handleSupabaseTableError(table, err);
    return false;
  }
}

export async function listWebhookReceiptsFromSupabase(
  limit = 20
): Promise<{ found: true; receipts: IgDmWebhookReceipt[] } | { found: false }> {
  const table = 'instagram_webhook_logs';
  const client = getClient();
  if (!client || isTableTemporarilyUnavailable(table)) return { found: false };
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
  try {
    const { data, error } = await client
      .from(table)
      .select('*')
      .order('received_at', { ascending: false })
      .limit(safeLimit);
    if (error) {
      handleSupabaseTableError(table, error);
      return { found: false };
    }
    const rows = Array.isArray(data) ? data : [];
    return {
      found: true,
      receipts: rows.map((r) => mapSupabaseWebhookReceiptRow(r as Record<string, unknown>)),
    };
  } catch (err) {
    handleSupabaseTableError(table, err);
    return { found: false };
  }
}
