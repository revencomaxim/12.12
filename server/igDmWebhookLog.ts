import crypto from 'node:crypto';
import {
  listWebhookReceiptsFromSupabase,
  upsertWebhookReceiptToSupabase,
} from './igDmSupabaseStore.ts';

export type IgWebhookSignatureStatus =
  | 'valid'
  | 'invalid'
  | 'missing'
  | 'unconfigured'
  | 'not_applicable';

export type IgWebhookActionOutcome =
  | 'VERIFIED_CHALLENGE'
  | 'PAIRED_SUCCESS'
  | 'CODE_NOT_FOUND_OR_EXPIRED'
  | 'REEL_INGESTED'
  | 'IGNORED_ECHO'
  | 'SIGNATURE_FAILED'
  | 'UNPAIRED_SENDER'
  | 'NO_ACTIONABLE_EVENT';

export interface IgDmWebhookReceipt {
  id: string;
  receivedAt: string;
  method: 'GET' | 'POST';
  path: string;
  signatureStatus: IgWebhookSignatureStatus;
  matchedSecretEnv: string | null;
  object: string | null;
  eventCount: number;
  senderIdMasked: string | null;
  extractedCode: string | null;
  actionOutcome: IgWebhookActionOutcome;
  dbWriteStatus: string | null;
  replyStatus: string;
  detail: string | null;
}

export interface RecordIgDmWebhookReceiptInput {
  method: 'GET' | 'POST';
  path?: string;
  signatureStatus: IgWebhookSignatureStatus;
  matchedSecretEnv?: string | null;
  object?: string | null;
  eventCount?: number;
  senderId?: string | null;
  senderIdMasked?: string | null;
  extractedCode?: string | null;
  actionOutcome: IgWebhookActionOutcome;
  dbWriteStatus?: string | null;
  replyStatus?: string | null;
  detail?: string | null;
}

export const MAX_IG_DM_WEBHOOK_RECEIPTS = 20;

const webhookReceiptRingBuffer: IgDmWebhookReceipt[] = [];
const pendingReceiptWrites = new Set<Promise<unknown>>();

function enqueueSupabaseReceiptWrite(receipt: IgDmWebhookReceipt): void {
  const snapshot: IgDmWebhookReceipt = { ...receipt };
  const writePromise = upsertWebhookReceiptToSupabase(snapshot)
    .catch(() => false)
    .finally(() => {
      pendingReceiptWrites.delete(writePromise);
    });
  pendingReceiptWrites.add(writePromise);
}

/**
 * Awaits in-flight Supabase webhook receipt writes (bounded to 2500ms) so Cloud Run
 * does not throttle CPU before `public.instagram_webhook_logs` persistence completes.
 */
export async function flushWebhookReceiptWrites(timeoutMs = 2500): Promise<void> {
  if (pendingReceiptWrites.size === 0) return;
  const inflight = Array.from(pendingReceiptWrites);
  await Promise.race([
    Promise.allSettled(inflight),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/**
 * Masks an Instagram Scoped ID (IGSID) for safe admin diagnostics display.
 * Never logs secrets, tokens, or raw DM message text.
 */
export function maskSenderId(senderId: string | null | undefined): string | null {
  const trimmed = typeof senderId === 'string' ? senderId.trim() : '';
  if (!trimmed) return null;
  if (trimmed.startsWith('••••')) return trimmed;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

/**
 * Extracts 4-digit pairing codes flexibly from DM text.
 * Matches:
 * - `"4821"`, `"  4821  "`, `"code: 4821"`, `"code 4821"`, `"code-4821"` (direct code message)
 * - Fallback word-boundary 4-digit numbers inside text (e.g. `"my code is 4821"`).
 */
export function extractFourDigitPairingCode(text: string | null | undefined): {
  code: string | null;
  isDirectCodeMessage: boolean;
  allCandidates: string[];
} {
  // Strip invisible zero-width characters (common on iOS/Android copy-paste) and normalize full-width digits
  const cleaned = String(text || '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFF10 + 0x30))
    .trim();
  if (!cleaned) {
    return { code: null, isDirectCodeMessage: false, allCandidates: [] };
  }

  const directMatch = cleaned.match(
    /^\s*(?:(?:code|link|pair|pin)\s*[:=\s#-]*|#)?(\d{4})[.!?\s]*$/i
  );
  if (directMatch && directMatch[1]) {
    return {
      code: directMatch[1],
      isDirectCodeMessage: true,
      allCandidates: [directMatch[1]],
    };
  }

  const candidates = Array.from(
    new Set(Array.from(cleaned.matchAll(/\b(\d{4})\b/g), (m) => m[1]))
  );
  return {
    code: candidates[0] ?? null,
    isDirectCodeMessage: false,
    allCandidates: candidates,
  };
}

function sanitizeSafeDetail(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Redact any accidental Bearer / Meta token fragments before storing in ring buffer
  const redacted = trimmed
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:EAA|IGAA)[A-Za-z0-9_-]{12,}/g, '[REDACTED_TOKEN]')
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, '[REDACTED_KEY]');
  return redacted.slice(0, 220);
}

export function recordWebhookReceipt(
  input: RecordIgDmWebhookReceiptInput
): IgDmWebhookReceipt {
  const receipt: IgDmWebhookReceipt = {
    id: `igwhr_${crypto.randomUUID()}`,
    receivedAt: new Date().toISOString(),
    method: input.method,
    path: (input.path || '/api/webhooks/instagram').split('?')[0] || '/api/webhooks/instagram',
    signatureStatus: input.signatureStatus,
    matchedSecretEnv:
      typeof input.matchedSecretEnv === 'string' && input.matchedSecretEnv.trim()
        ? input.matchedSecretEnv.trim().slice(0, 48)
        : null,
    object:
      typeof input.object === 'string' && input.object.trim()
        ? input.object.trim().slice(0, 48)
        : null,
    eventCount:
      typeof input.eventCount === 'number' && Number.isFinite(input.eventCount)
        ? Math.max(0, Math.floor(input.eventCount))
        : 0,
    senderIdMasked: input.senderIdMasked ?? maskSenderId(input.senderId),
    extractedCode:
      typeof input.extractedCode === 'string' && /^\d{4}$/.test(input.extractedCode.trim())
        ? input.extractedCode.trim()
        : null,
    actionOutcome: input.actionOutcome,
    dbWriteStatus: sanitizeSafeDetail(input.dbWriteStatus),
    replyStatus: (input.replyStatus || 'skipped').trim().slice(0, 48),
    detail: sanitizeSafeDetail(input.detail),
  };

  webhookReceiptRingBuffer.unshift(receipt);
  if (webhookReceiptRingBuffer.length > MAX_IG_DM_WEBHOOK_RECEIPTS) {
    webhookReceiptRingBuffer.length = MAX_IG_DM_WEBHOOK_RECEIPTS;
  }
  enqueueSupabaseReceiptWrite(receipt);
  return receipt;
}

export function updateWebhookReceipt(
  id: string,
  patch: Partial<
    Pick<IgDmWebhookReceipt, 'replyStatus' | 'detail' | 'actionOutcome' | 'dbWriteStatus'>
  >
): IgDmWebhookReceipt | null {
  const found = webhookReceiptRingBuffer.find((item) => item.id === id);
  if (!found) return null;
  if (typeof patch.replyStatus === 'string' && patch.replyStatus.trim()) {
    found.replyStatus = patch.replyStatus.trim().slice(0, 48);
  }
  if (patch.detail !== undefined) {
    found.detail = sanitizeSafeDetail(patch.detail);
  }
  if (patch.dbWriteStatus !== undefined) {
    found.dbWriteStatus = sanitizeSafeDetail(patch.dbWriteStatus);
  }
  if (patch.actionOutcome) {
    found.actionOutcome = patch.actionOutcome;
  }
  enqueueSupabaseReceiptWrite(found);
  return found;
}

export function listWebhookReceipts(limit = MAX_IG_DM_WEBHOOK_RECEIPTS): IgDmWebhookReceipt[] {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), MAX_IG_DM_WEBHOOK_RECEIPTS);
  return webhookReceiptRingBuffer.slice(0, safeLimit).map((item) => ({ ...item }));
}

/**
 * Reads the latest `limit` webhook receipts from `public.instagram_webhook_logs`
 * ordered by `received_at DESC` so deliveries across ANY Cloud Run instance appear
 * immediately in Studio Settings. Falls back to RAM ring buffer only if DB query fails.
 */
export async function listWebhookReceiptsPersisted(
  limit = MAX_IG_DM_WEBHOOK_RECEIPTS
): Promise<{ receipts: IgDmWebhookReceipt[]; source: 'supabase' | 'ram_fallback' }> {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), MAX_IG_DM_WEBHOOK_RECEIPTS);
  const dbRes = await listWebhookReceiptsFromSupabase(safeLimit);
  if (dbRes.found) {
    // Merge any brand-new local RAM receipts not yet reflected in the DB snapshot
    const mergedById = new Map<string, IgDmWebhookReceipt>();
    for (const row of dbRes.receipts) {
      mergedById.set(row.id, row);
    }
    for (const local of webhookReceiptRingBuffer) {
      if (!mergedById.has(local.id)) {
        mergedById.set(local.id, { ...local });
      }
    }
    const sorted = Array.from(mergedById.values())
      .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))
      .slice(0, safeLimit);
    return { receipts: sorted, source: 'supabase' };
  }
  return {
    receipts: listWebhookReceipts(safeLimit),
    source: 'ram_fallback',
  };
}

export function clearWebhookReceiptsForTests(): void {
  webhookReceiptRingBuffer.length = 0;
}
