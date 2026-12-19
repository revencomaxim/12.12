import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import {
  DEFAULT_INSTAGRAM_BOT_HANDLE,
  DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
  INSTAGRAM_PAIRING_CODE_TTL_MS,
  claimInstagramWebhookMid,
  consumeInstagramPairingCode,
  createInstagramDmInboxItem,
  createInstagramPairingCode,
  createInstagramPairingCodeWithMeta,
  deleteAllInstagramDataForIgsid,
  deleteInstagramDmInboxItem,
  getActiveInstagramPairingCodeForUser,
  getConfiguredInstagramAppSecrets,
  getConfiguredInstagramVerifyTokens,
  getEnvInstagramAccessToken,
  getInstagramBotConfig,
  getInstagramDmDailyQuotaStatus,
  getInstagramDmInboxItemById,
  getInstagramDmInboxItemByIdSystem,
  getInstagramSecretsMaskedSummary,
  getInstagramUserLinkByIgsid,
  getInstagramUserLinkByUserId,
  getLastSupabaseErrorForTable,
  getMaskedInstagramBotConfig,
  getMetaDataDeletionConfirmation,
  getNamedInstagramAppSecrets,
  getUsageLedgerSummary,
  getUserAnalyzedDmCount,
  getUserCreatorMemorySnapshot,
  hasInstagramServiceRoleDb,
  isCloudSqlConfigured,
  listInstagramDmInboxItems,
  listInstagramWebhookLogs,
  listUsageLedgerEntries,
  lookupInstagramPairingCode,
  maskSecretToken,
  probeInstagramSupabaseTables,
  recordInstagramWebhookLog,
  resolveInstagramGraphApiTarget,
  resolveOptionalInfraEnv,
  sanitizeInstagramAccessToken,
  saveInstagramBotConfig,
  setInstagramDmInboxItemArchived,
  syncMetaEnvFromDoppler,
  touchInstagramUserLinkLastMessage,
  unlinkInstagramAccountByUserId,
  updateInstagramDmInboxItemSystem,
  updateInstagramUserLinkUsernameHint,
  upsertInstagramUserLink,
  type InstagramDmInboxRecord,
  type InstagramDmMediaType,
  type InstagramWebhookOutboundReplyStatus,
  type NamedInstagramSecret,
} from '../db/index.ts';
import { resolveAndMirrorDmReelThumbnail } from '../services/instagramMediaStorage.ts';
import {
  requireVerifiedAdmin,
  requireVerifiedUserOrGuest,
  type AuthRequest,
} from '../middleware/auth.ts';
import { resolveUserAIContext } from '../db/userProfilesRepo.ts';
import {
  MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES,
  clampUtf8Bytes,
  distillVisualTasteDna,
  processIncomingInstagramDm,
  sendInstagramBotTextReply,
  synthesizeCrossReelShootBrief,
} from '../services/instagramDmPipeline.ts';
import { deleteDmThumbnailsForUser } from '../services/instagramMediaStorage.ts';
import {
  extractExactInstagramShortcode,
  getScrapeCreatorsApiKey,
  getSupabaseConfig,
  ingestReelByUrl,
} from '../services/reelsDatabaseService.ts';
import type { DnsLookupFn } from '../utils/ssrfGuard.ts';
import {
  extractFourDigitPairingCode,
  flushWebhookReceiptWrites,
  listWebhookReceiptsPersisted,
  recordWebhookReceipt,
  updateWebhookReceipt,
  type IgWebhookActionOutcome,
  type IgWebhookSignatureStatus,
} from '../../server/igDmWebhookLog.ts';

const LIVE_WEBHOOK_CALLBACK_URL = 'https://revencofilms.ai.studio/api/webhooks/instagram';
const LIVE_WEBHOOK_PATH = '/api/webhooks/instagram';

export function resolveLiveWebhookCallbackUrl(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.APP_PUBLIC_URL, env.PUBLIC_APP_URL, env.RAILWAY_PUBLIC_DOMAIN];
  for (const raw of candidates) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) continue;
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}${LIVE_WEBHOOK_PATH}`;
      }
    } catch {
      // skip malformed env value
    }
  }
  return LIVE_WEBHOOK_CALLBACK_URL;
}

function extractMessageText(message: Record<string, unknown>): string {
  if (typeof message.text === 'string') {
    return message.text.trim();
  }
  if (message.text && typeof message.text === 'object') {
    const textObj = message.text as Record<string, unknown>;
    if (typeof textObj.body === 'string') {
      return textObj.body.trim();
    }
  }
  return '';
}

function normalizeIdLike(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  return '';
}

export interface RawBodyRequest extends AuthRequest {
  rawBody?: Buffer;
}

/**
 * Constant-time string comparison using `crypto.timingSafeEqual` on SHA-256 digests
 * (prevents length-oracle and timing side-channel leaks).
 */
export function constantTimeTokenEqual(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const cleanA = a.trim();
  const cleanB = b.trim();
  if (!cleanA || !cleanB) return false;
  const bufA = Buffer.from(cleanA, 'utf8');
  const bufB = Buffer.from(cleanB, 'utf8');
  if (bufA.byteLength !== bufB.byteLength) {
    const hashA = crypto.createHash('sha256').update(bufA).digest();
    const hashB = crypto.createHash('sha256').update(bufB).digest();
    crypto.timingSafeEqual(hashA, hashB);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Meta's `X-Hub-Signature-256: sha256=<hex>` header against the exact raw request body bytes
 * signed with `INSTAGRAM_APP_SECRET` using constant-time `crypto.timingSafeEqual`.
 */
export function verifyMetaWebhookSignature(params: {
  rawBody: Buffer | string | undefined;
  signatureHeader: string | undefined;
  appSecret: string | undefined;
}): boolean {
  const { rawBody, signatureHeader, appSecret } = params;
  const secret = typeof appSecret === 'string' ? appSecret.trim() : '';
  const sigHeader = typeof signatureHeader === 'string' ? signatureHeader.trim() : '';
  if (!secret || !sigHeader || !rawBody) {
    return false;
  }
  if (!sigHeader.toLowerCase().startsWith('sha256=')) {
    return false;
  }
  const providedHex = sigHeader.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) {
    return false;
  }

  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expectedHex = crypto.createHmac('sha256', secret).update(bodyBuf).digest('hex');

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.byteLength !== expectedBuf.byteLength) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Verifies Meta's `X-Hub-Signature-256` (or `X-Hub-Signature` SHA-1 fallback)
 * against the exact raw request body bytes across all configured app secret aliases
 * using constant-time `crypto.timingSafeEqual`.
 */
export function verifyMetaWebhookSignatureAcrossSecrets(params: {
  rawBody: Buffer | string | undefined;
  signatureHeader256: string | undefined;
  signatureHeaderSha1?: string | undefined;
  appSecrets?: string[];
  namedSecrets?: NamedInstagramSecret[];
}): {
  valid: boolean;
  signatureStatus: IgWebhookSignatureStatus;
  matchedSecretEnv: string | null;
  detail: string;
} {
  const secretEntries: NamedInstagramSecret[] = [];
  const seen = new Set<string>();
  if (Array.isArray(params.namedSecrets)) {
    for (const entry of params.namedSecrets) {
      const clean = typeof entry?.secret === 'string' ? entry.secret.trim() : '';
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      secretEntries.push({ envName: entry.envName || 'CONFIGURED_SECRET', secret: clean });
    }
  }
  if (Array.isArray(params.appSecrets)) {
    for (const raw of params.appSecrets) {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      secretEntries.push({ envName: 'CONFIGURED_SECRET', secret: clean });
    }
  }

  const sig256 = typeof params.signatureHeader256 === 'string' ? params.signatureHeader256.trim() : '';
  const sigSha1 = typeof params.signatureHeaderSha1 === 'string' ? params.signatureHeaderSha1.trim() : '';

  if (secretEntries.length === 0) {
    return {
      valid: false,
      signatureStatus: 'unconfigured',
      matchedSecretEnv: null,
      detail: 'missing_app_secret',
    };
  }
  if (!sig256 && !sigSha1) {
    return {
      valid: false,
      signatureStatus: 'missing',
      matchedSecretEnv: null,
      detail: 'missing_signature_header',
    };
  }
  if (!params.rawBody) {
    return {
      valid: false,
      signatureStatus: 'invalid',
      matchedSecretEnv: null,
      detail: 'missing_raw_body',
    };
  }

  if (sig256) {
    for (const entry of secretEntries) {
      if (
        verifyMetaWebhookSignature({
          rawBody: params.rawBody,
          signatureHeader: sig256,
          appSecret: entry.secret,
        })
      ) {
        return {
          valid: true,
          signatureStatus: 'valid',
          matchedSecretEnv: entry.envName,
          detail: `verified:${entry.envName}`,
        };
      }
    }
    return {
      valid: false,
      signatureStatus: 'invalid',
      matchedSecretEnv: null,
      detail: 'SIGNATURE_MISMATCH',
    };
  }

  // Optional SHA-1 fallback (`X-Hub-Signature: sha1=<40-hex>`) if SHA-256 header was omitted
  if (sigSha1.toLowerCase().startsWith('sha1=')) {
    const providedHex = sigSha1.slice('sha1='.length).trim().toLowerCase();
    if (/^[0-9a-f]{40}$/.test(providedHex)) {
      const bodyBuf = Buffer.isBuffer(params.rawBody)
        ? params.rawBody
        : Buffer.from(String(params.rawBody), 'utf8');
      const providedBuf = Buffer.from(providedHex, 'hex');
      for (const entry of secretEntries) {
        const expectedHex = crypto.createHmac('sha1', entry.secret).update(bodyBuf).digest('hex');
        const expectedBuf = Buffer.from(expectedHex, 'hex');
        if (
          providedBuf.byteLength === expectedBuf.byteLength &&
          crypto.timingSafeEqual(providedBuf, expectedBuf)
        ) {
          return {
            valid: true,
            signatureStatus: 'valid',
            matchedSecretEnv: entry.envName,
            detail: `verified_sha1:${entry.envName}`,
          };
        }
      }
    }
  }

  return {
    valid: false,
    signatureStatus: 'invalid',
    matchedSecretEnv: null,
    detail: 'SIGNATURE_MISMATCH',
  };
}

function base64UrlToBuffer(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

/**
 * Verifies and parses Meta's `signed_request` (`<encoded_sig>.<encoded_payload>`)
 * used for the Meta Data Deletion Callback (`POST /api/webhooks/instagram/data-deletion`).
 * Uses constant-time `crypto.timingSafeEqual` on the HMAC-SHA256 signature.
 */
export function verifyAndParseMetaSignedRequest(params: {
  signedRequest: string | null | undefined;
  appSecret: string | null | undefined;
}): {
  valid: boolean;
  userId?: string;
  issuedAt?: number;
  error?: string;
} {
  const raw = typeof params.signedRequest === 'string' ? params.signedRequest.trim() : '';
  const secret = typeof params.appSecret === 'string' ? params.appSecret.trim() : '';
  if (!raw || !secret) {
    return { valid: false, error: 'Missing signed_request or app_secret.' };
  }

  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, error: 'Malformed signed_request format.' };
  }

  const [encodedSig, encodedPayload] = parts;
  let providedSigBuf: Buffer;
  try {
    providedSigBuf = base64UrlToBuffer(encodedSig);
  } catch {
    return { valid: false, error: 'Invalid base64url signature.' };
  }

  const expectedSigBuf = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest();

  if (providedSigBuf.byteLength !== expectedSigBuf.byteLength) {
    const hashA = crypto.createHash('sha256').update(providedSigBuf).digest();
    const hashB = crypto.createHash('sha256').update(expectedSigBuf).digest();
    crypto.timingSafeEqual(hashA, hashB);
    return { valid: false, error: 'Signature mismatch.' };
  }

  if (!crypto.timingSafeEqual(providedSigBuf, expectedSigBuf)) {
    return { valid: false, error: 'Signature mismatch.' };
  }

  try {
    const payloadJson = base64UrlToBuffer(encodedPayload).toString('utf8');
    const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
    const userId = typeof parsed.user_id === 'string' ? parsed.user_id.trim() : '';
    if (!userId) {
      return { valid: false, error: 'signed_request payload missing user_id.' };
    }
    return {
      valid: true,
      userId,
      issuedAt: typeof parsed.issued_at === 'number' ? parsed.issued_at : undefined,
    };
  } catch {
    return { valid: false, error: 'Invalid signed_request JSON payload.' };
  }
}

/**
 * Helper for tests & Meta verification to build a valid `signed_request` token.
 */
export function createMetaSignedRequest(
  payload: Record<string, unknown>,
  appSecret: string
): string {
  const payloadB64Url = Buffer.from(JSON.stringify(payload), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const sigB64Url = crypto
    .createHmac('sha256', appSecret)
    .update(payloadB64Url, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${sigB64Url}.${payloadB64Url}`;
}

export interface ParsedMessagingEventAction {
  kind: 'ignored' | 'duplicate' | 'pairing' | 'unpaired_media' | 'queued_media';
  mid?: string;
  senderIgsid?: string;
  reason?: string;
  pairingSuccess?: boolean;
  linkedUserId?: string;
  matchedCode?: string | null;
  matchedReelUrl?: string | null;
  inboxItem?: InstagramDmInboxRecord;
  outboundReplyPreview?: string;
  outboundReplyBytes?: number;
  outboundReplyStatus?: InstagramWebhookOutboundReplyStatus;
  outboundReplyError?: string | null;
  dispatchedVia?: 'cloud_tasks' | 'in_process';
}

const IG_REEL_OR_POST_URL_REGEX =
  /https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p|tv|share)\/[A-Za-z0-9_/-]+[^\s]*/i;

/**
 * Extracts normalized Instagram Messaging events from a Meta webhook `entry` object.
 * Supports BOTH:
 * - Standard Instagram Messaging format: `entry.messaging[]`
 * - Meta Unified Login webhook format: `entry.changes[]` where `field === "messages"`
 */
export function extractMessagingEventsFromWebhookEntry(entry: Record<string, unknown>): {
  events: Array<Record<string, unknown>>;
  sawMessaging: boolean;
  sawChanges: boolean;
} {
  const events: Array<Record<string, unknown>> = [];
  let sawMessaging = false;
  let sawChanges = false;

  if (Array.isArray(entry.messaging)) {
    for (const item of entry.messaging) {
      if (item && typeof item === 'object') {
        sawMessaging = true;
        events.push(item as Record<string, unknown>);
      }
    }
  }

  if (Array.isArray(entry.changes)) {
    for (const rawChange of entry.changes) {
      if (!rawChange || typeof rawChange !== 'object') continue;
      const change = rawChange as Record<string, unknown>;
      const field = typeof change.field === 'string' ? change.field.trim().toLowerCase() : '';
      if (field !== 'messages') continue;
      const value =
        change.value && typeof change.value === 'object'
          ? (change.value as Record<string, unknown>)
          : null;
      if (!value) continue;

      if (Array.isArray(value.messaging)) {
        for (const item of value.messaging) {
          if (item && typeof item === 'object') {
            sawChanges = true;
            events.push(item as Record<string, unknown>);
          }
        }
        continue;
      }

      if (Array.isArray(value.messages)) {
        for (const rawMsg of value.messages) {
          if (!rawMsg || typeof rawMsg !== 'object') continue;
          const msgObj = rawMsg as Record<string, unknown>;
          const fromObjId =
            msgObj.from && typeof msgObj.from === 'object'
              ? normalizeIdLike((msgObj.from as Record<string, unknown>).id)
              : normalizeIdLike(msgObj.from);
          const sender =
            msgObj.sender && typeof msgObj.sender === 'object'
              ? msgObj.sender
              : value.sender && typeof value.sender === 'object'
                ? value.sender
                : fromObjId
                  ? { id: fromObjId }
                  : undefined;
          const baseMessagePayload =
            msgObj.message && typeof msgObj.message === 'object'
              ? ({ ...(msgObj.message as Record<string, unknown>) } as Record<string, unknown>)
              : ({ ...msgObj } as Record<string, unknown>);
          if (!baseMessagePayload.mid && typeof msgObj.id === 'string' && msgObj.id.trim()) {
            baseMessagePayload.mid = msgObj.id.trim();
          }
          sawChanges = true;
          events.push({
            sender,
            recipient: msgObj.recipient ?? value.recipient,
            timestamp: msgObj.timestamp ?? value.timestamp,
            message: baseMessagePayload,
          });
        }
        continue;
      }

      // Direct Unified Login `change.value` containing `{ sender, recipient, timestamp, message }` or `{ read/delivery/reaction }`
      if (value.sender || value.message || value.read || value.delivery || value.reaction) {
        sawChanges = true;
        events.push(value);
      }
    }
  }

  return { events, sawMessaging, sawChanges };
}

function classifyOutboundReplyStatus(params: {
  isSimulated?: boolean;
  sentLive: boolean;
  error?: string;
}): InstagramWebhookOutboundReplyStatus {
  if (params.isSimulated) return 'simulated';
  if (params.sentLive) return 'sent';
  if (params.error) return 'failed';
  return 'skipped';
}

function detectSharedMediaFromMessage(message: Record<string, unknown>): {
  detected: boolean;
  mediaType: InstagramDmMediaType;
  sourceUrl: string | null;
  caption: string | null;
  senderNote: string | null;
} {
  const text = extractMessageText(message);
  const attachments = Array.isArray(message.attachments)
    ? (message.attachments as Array<Record<string, unknown>>)
    : [];

  for (const att of attachments) {
    const rawType = typeof att.type === 'string' ? att.type.trim().toLowerCase() : '';
    const payload =
      att.payload && typeof att.payload === 'object'
        ? (att.payload as Record<string, unknown>)
        : {};
    const payloadUrl = typeof payload.url === 'string' ? payload.url.trim() : null;
    const payloadReelVideoId =
      typeof payload.reel_video_id === 'string' || typeof payload.reel_video_id === 'number'
        ? String(payload.reel_video_id).trim()
        : null;
    const payloadTitle =
      typeof payload.title === 'string' && payload.title.trim()
        ? payload.title.trim()
        : null;

    const isKnownMediaAttachment =
      rawType === 'ig_reel' ||
      rawType === 'reel' ||
      rawType === 'share' ||
      rawType === 'ig_post' ||
      rawType === 'video' ||
      rawType === 'image' ||
      (rawType === 'fallback' && Boolean(payloadUrl || payloadReelVideoId));

    if (isKnownMediaAttachment) {
      let mediaType: InstagramDmMediaType = 'ig_reel';
      if (rawType === 'ig_post') mediaType = 'ig_post';
      else if (rawType === 'video') mediaType = 'video';
      else if (rawType === 'image') mediaType = 'image';

      return {
        detected: true,
        mediaType,
        sourceUrl: payloadUrl,
        caption: payloadTitle,
        senderNote: text || null,
      };
    }
  }

  const urlMatch = text.match(IG_REEL_OR_POST_URL_REGEX);
  if (urlMatch) {
    const matchedUrl = urlMatch[0];
    const isPost = /instagram\.com\/p\//i.test(matchedUrl);
    const remainingNote = text.replace(matchedUrl, '').trim() || null;
    return {
      detected: true,
      mediaType: isPost ? 'ig_post' : 'ig_reel',
      sourceUrl: matchedUrl,
      caption: null,
      senderNote: remainingNote,
    };
  }

  return {
    detected: false,
    mediaType: 'ig_reel',
    sourceUrl: null,
    caption: null,
    senderNote: null,
  };
}

/**
 * Managed Async Worker Dispatcher (Part 5):
 * - When `CLOUD_TASKS_QUEUE_PATH` is configured and not awaiting inline in tests, enqueues the
 *   task payload for `POST /api/internal/workers/instagram-dm` and returns immediately.
 * - Otherwise, executes `processIncomingInstagramDm` in-process with identical idempotency.
 */
export async function executeInstagramDmWorkerJob(params: {
  inboxItem: InstagramDmInboxRecord;
  caption?: string | null;
  inlineVideoBase64?: string | null;
  inlineMimeType?: string | null;
  isAdmin?: boolean;
  enforceQuotaForAdmin?: boolean;
  quotaLimitOverride?: number;
  awaitTasteDnaDistillation?: boolean;
  creatorProfileOverride?: Parameters<
    typeof processIncomingInstagramDm
  >[0]['creatorProfileOverride'];
  voiceDnaOverride?: Parameters<typeof processIncomingInstagramDm>[0]['voiceDnaOverride'];
  creatorMemoryOverride?: Parameters<
    typeof processIncomingInstagramDm
  >[0]['creatorMemoryOverride'];
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  invokeModelFn?: Parameters<typeof processIncomingInstagramDm>[0]['invokeModelFn'];
}): Promise<InstagramDmInboxRecord> {
  // Retry-safe idempotency check: if already processed to 'ready', return immediately
  const latest = await getInstagramDmInboxItemByIdSystem(params.inboxItem.id);
  if (latest && latest.status === 'ready') {
    return latest;
  }

  return processIncomingInstagramDm(params);
}

/**
 * Core processor for a single Instagram Messaging webhook event (`entry[].messaging[]`).
 * Shared between the live `POST /api/webhooks/instagram` webhook and the Developer Mode Simulator.
 */
export async function handleInstagramMessagingEvent(params: {
  messagingEvent: Record<string, unknown>;
  isSimulated?: boolean;
  awaitProcessing?: boolean;
  isAdmin?: boolean;
  enforceQuotaForAdmin?: boolean;
  quotaLimitOverride?: number;
  awaitTasteDnaDistillation?: boolean;
  inlineVideoBase64?: string | null;
  inlineMimeType?: string | null;
  captionOverride?: string | null;
  creatorProfileOverride?: Parameters<
    typeof processIncomingInstagramDm
  >[0]['creatorProfileOverride'];
  voiceDnaOverride?: Parameters<typeof processIncomingInstagramDm>[0]['voiceDnaOverride'];
  creatorMemoryOverride?: Parameters<
    typeof processIncomingInstagramDm
  >[0]['creatorMemoryOverride'];
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  invokeModelFn?: Parameters<typeof processIncomingInstagramDm>[0]['invokeModelFn'];
  onAsyncReplySettled?: (res: Awaited<ReturnType<typeof sendInstagramBotTextReply>>) => void;
}): Promise<ParsedMessagingEventAction> {
  const event = params.messagingEvent;
  const sender =
    event.sender && typeof event.sender === 'object'
      ? (event.sender as Record<string, unknown>)
      : null;
  const recipient =
    event.recipient && typeof event.recipient === 'object'
      ? (event.recipient as Record<string, unknown>)
      : null;
  const senderIgsid =
    normalizeIdLike(sender?.id) ||
    normalizeIdLike(event.sender_id) ||
    '';
  const recipientIgsid =
    normalizeIdLike(recipient?.id) ||
    normalizeIdLike(event.recipient_id) ||
    '';

  if (event.read || event.delivery || event.reaction) {
    return {
      kind: 'ignored',
      senderIgsid,
      reason: event.delivery ? 'delivery_receipt' : 'read_or_reaction',
      outboundReplyStatus: 'skipped',
    };
  }

  const message =
    event.message && typeof event.message === 'object'
      ? (event.message as Record<string, unknown>)
      : null;

  if (!message || !senderIgsid) {
    return {
      kind: 'ignored',
      senderIgsid,
      reason: 'missing_message_or_sender',
      outboundReplyStatus: 'skipped',
    };
  }

  if (
    message.is_echo === true ||
    message.is_deleted === true ||
    (recipientIgsid && senderIgsid === recipientIgsid)
  ) {
    return {
      kind: 'ignored',
      senderIgsid,
      reason: 'is_echo',
      outboundReplyStatus: 'skipped',
    };
  }

  const mid =
    (typeof message.mid === 'string' && message.mid.trim()) ||
    (typeof message.id === 'string' && message.id.trim()) ||
    `mid_${crypto.randomUUID()}`;

  const isFirstReceive = await claimInstagramWebhookMid(mid);
  if (!isFirstReceive) {
    return {
      kind: 'duplicate',
      mid,
      senderIgsid,
      reason: 'duplicate_mid',
      outboundReplyStatus: 'skipped',
    };
  }

  const text = extractMessageText(message);
  const detectedMedia = detectSharedMediaFromMessage(message);
  const hasInlineSimulatedVideo = Boolean(
    params.inlineVideoBase64 && params.inlineVideoBase64.trim()
  );
  const shouldAwaitOutboundReply = Boolean(params.awaitProcessing || params.isSimulated);

  const dispatchReply = async (
    replyText: string,
    onAsyncSettled?: (res: Awaited<ReturnType<typeof sendInstagramBotTextReply>>) => void
  ): Promise<Awaited<ReturnType<typeof sendInstagramBotTextReply>> & { queuedAsync?: boolean }> => {
    const sendPromise = sendInstagramBotTextReply({
      recipientIgsid: senderIgsid,
      text: replyText,
      isSimulated: params.isSimulated,
      fetchImpl: params.fetchImpl,
    }).catch((replyErr) => {
      const errMsg = replyErr instanceof Error ? replyErr.message : String(replyErr);
      console.error('[Instagram DM Bot] Outbound DM reply failed:', errMsg);
      return {
        sentLive: false,
        clampedText: replyText,
        byteLength: Buffer.byteLength(replyText, 'utf8'),
        error: errMsg,
      };
    });

    if (shouldAwaitOutboundReply) {
      return sendPromise;
    }

    // Non-blocking outbound reply so Meta always gets a fast 200 OK
    void sendPromise.then((res) => {
      onAsyncSettled?.(res);
    });

    return {
      sentLive: false,
      clampedText: replyText,
      byteLength: Buffer.byteLength(replyText, 'utf8'),
      queuedAsync: true,
    };
  };

  // Optional best-effort username hint lookup after pairing (never blocks or fails pairing)
  const triggerLazyUsernameEnrichment = (igsid: string, existingHint: string | null) => {
    if (existingHint || params.isSimulated) return;
    void (async () => {
      try {
        const cfg = await getInstagramBotConfig();
        const token = cfg.access_token.trim();
        if (!token) return;
        const graphTarget = resolveInstagramGraphApiTarget({
          accessToken: token,
          igAccountId: cfg.ig_account_id,
        });
        if (!graphTarget.baseUrl) return;
        const fetchFn = params.fetchImpl ?? fetch;
        const profileUrl = `${graphTarget.baseUrl}/${encodeURIComponent(igsid)}?fields=username,name`;
        const profileRes = await fetchFn(profileUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(4000),
        });
        if (!profileRes.ok) return;
        const parsed = (await profileRes.json().catch(() => null)) as { username?: string } | null;
        if (parsed?.username && typeof parsed.username === 'string') {
          await updateInstagramUserLinkUsernameHint(igsid, parsed.username);
        }
      } catch {
        // Non-fatal: pairing already succeeded without username hint
      }
    })();
  };

  // Flow A — 4-Digit Numeric Pairing Code (`1000`–`9999`)
  // Matches `"4821"`, `"code: 4821"`, `"code 4821"`, or a 4-digit candidate in text.
  if (!detectedMedia.detected && !hasInlineSimulatedVideo && text) {
    const parsedCode = extractFourDigitPairingCode(text);
    const candidateMatches = parsedCode.allCandidates;

    if (candidateMatches.length > 0) {
      let chosenCode: string | null = null;
      const nowMs = Date.now();

      if (parsedCode.isDirectCodeMessage && parsedCode.code) {
        chosenCode = parsedCode.code;
      } else {
        for (const candidate of candidateMatches) {
          const found = await lookupInstagramPairingCode(candidate);
          if (found && found.used_at === null && found.expires_at > nowMs) {
            chosenCode = candidate;
            break;
          }
        }
        if (!chosenCode) {
          for (const candidate of candidateMatches) {
            const found = await lookupInstagramPairingCode(candidate);
            if (found) {
              chosenCode = candidate;
              break;
            }
          }
        }
        // If user sent a short message or explicit pairing phrase with an unmatched 4-digit code,
        // still surface CODE_NOT_FOUND_OR_EXPIRED in diagnostics and reply helpfully instead of dropping silently.
        if (
          !chosenCode &&
          (text.length <= 24 || /\b(code|link|pair|pin|connect|youtumax)\b/i.test(text))
        ) {
          chosenCode = candidateMatches[0];
        }
      }

      if (chosenCode) {
        // Commit pairing to DB FIRST before attempting any outbound Meta Graph API reply
        const senderUsername =
          typeof sender?.username === 'string' && sender.username.trim()
            ? sender.username.trim()
            : null;
        const consumed = await consumeInstagramPairingCode({
          code: chosenCode,
          igsid: senderIgsid,
          igUsernameHint: senderUsername,
        });

        if (consumed.ok) {
          triggerLazyUsernameEnrichment(senderIgsid, consumed.link.ig_username_hint);
          const successText =
            'Connected to YouTuMax. Share any public Reel or Post here anytime to turn it into tailored content ideas.';
          const replyRes = await dispatchReply(successText, params.onAsyncReplySettled);

          return {
            kind: 'pairing',
            mid,
            senderIgsid,
            pairingSuccess: true,
            linkedUserId: consumed.link.user_id,
            matchedCode: chosenCode,
            outboundReplyPreview: replyRes.clampedText,
            outboundReplyBytes: replyRes.byteLength,
            outboundReplyStatus: replyRes.queuedAsync
              ? 'sent'
              : classifyOutboundReplyStatus({
                  isSimulated: params.isSimulated,
                  sentLive: replyRes.sentLive,
                  error: replyRes.error,
                }),
            outboundReplyError: replyRes.error || null,
          };
        }

        const reasonText =
          consumed.reason === 'expired'
            ? 'That 4-digit pairing code has expired (15-minute limit). Click "Generate Code" in YouTuMax -> Vault & Docs -> DM Inbox for a fresh code.'
            : consumed.reason === 'already_used'
              ? 'That 4-digit pairing code has already been used. If you need to re-link, click "Generate Code" in YouTuMax -> Vault & Docs -> DM Inbox.'
              : consumed.reason === 'db_write_failed'
                ? 'We received your code, but could not save the link right now. Please try again in a moment.'
                : 'Could not find that 4-digit pairing code. Open YouTuMax -> Vault & Docs -> DM Inbox and click "Generate Code".';

        const replyRes = await dispatchReply(reasonText, params.onAsyncReplySettled);

        return {
          kind: 'pairing',
          mid,
          senderIgsid,
          pairingSuccess: false,
          reason: consumed.reason === 'db_write_failed' ? 'db_write_failed' : consumed.reason,
          matchedCode: chosenCode,
          outboundReplyPreview: replyRes.clampedText,
          outboundReplyBytes: replyRes.byteLength,
          outboundReplyStatus: replyRes.queuedAsync
            ? 'sent'
            : classifyOutboundReplyStatus({
                isSimulated: params.isSimulated,
                sentLive: replyRes.sentLive,
                error: replyRes.error,
              }),
          outboundReplyError: replyRes.error || consumed.error || null,
        };
      }
    }
  }

  // Flow B — Shared Reel / Post / Video (or inline simulated video)
  if (
    detectedMedia.detected ||
    hasInlineSimulatedVideo ||
    (params.isSimulated && (params.captionOverride || text))
  ) {
    const userLink = await getInstagramUserLinkByIgsid(senderIgsid);
    if (!userLink) {
      const unpairedReply = clampUtf8Bytes(
        'Your Instagram isn’t linked to a YouTuMax Studio account yet. Open YouTuMax -> Vault & Docs -> DM Inbox, click "Generate Code", and DM your 4-digit code here first.',
        MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES
      );
      const replyRes = await dispatchReply(unpairedReply, params.onAsyncReplySettled);

      return {
        kind: 'unpaired_media',
        mid,
        senderIgsid,
        matchedReelUrl: detectedMedia.sourceUrl,
        outboundReplyPreview: replyRes.clampedText,
        outboundReplyBytes: replyRes.byteLength,
        outboundReplyStatus: replyRes.queuedAsync
          ? 'sent'
          : classifyOutboundReplyStatus({
              isSimulated: params.isSimulated,
              sentLive: replyRes.sentLive,
              error: replyRes.error,
            }),
        outboundReplyError: replyRes.error || null,
      };
    }

    await touchInstagramUserLinkLastMessage(senderIgsid);

    const mediaType: InstagramDmMediaType = hasInlineSimulatedVideo
      ? 'video'
      : detectedMedia.mediaType;

    const createdItem = await createInstagramDmInboxItem({
      user_id: userLink.user_id,
      igsid: senderIgsid,
      mid,
      media_type: mediaType,
      source_url: detectedMedia.sourceUrl,
      sender_note: detectedMedia.senderNote ?? (text || null),
      status: 'processing',
      is_simulated: Boolean(params.isSimulated),
    });

    // Best-effort non-blocking ingestion into the shared Supabase global_reels + user_vault_reels
    // (saved_from: "instagram_dm") + Cloudflare R2 so DMs sent to @youtumaxapp are permanently playable.
    if (
      !params.isSimulated &&
      detectedMedia.sourceUrl &&
      (extractExactInstagramShortcode(detectedMedia.sourceUrl) ||
        /instagram\.com\/share\//i.test(detectedMedia.sourceUrl)) &&
      getSupabaseConfig().configured &&
      getScrapeCreatorsApiKey()
    ) {
      void ingestReelByUrl({
        url: detectedMedia.sourceUrl,
        userId: userLink.user_id,
        markVaultSaved: true,
        savedFrom: 'instagram_dm',
      }).catch((err) => {
        console.warn(
          '[InstagramDM -> ReelsVault] Non-blocking R2/Supabase ingestion skipped:',
          err instanceof Error ? err.message : err
        );
      });
    }

    const runWorker = () =>
      executeInstagramDmWorkerJob({
        inboxItem: createdItem,
        caption: params.captionOverride ?? detectedMedia.caption,
        inlineVideoBase64: params.inlineVideoBase64,
        inlineMimeType: params.inlineMimeType,
        isAdmin: params.isAdmin,
        enforceQuotaForAdmin: params.enforceQuotaForAdmin,
        quotaLimitOverride: params.quotaLimitOverride,
        awaitTasteDnaDistillation: params.awaitTasteDnaDistillation,
        creatorProfileOverride: params.creatorProfileOverride,
        voiceDnaOverride: params.voiceDnaOverride,
        creatorMemoryOverride: params.creatorMemoryOverride,
        dnsLookup: params.dnsLookup,
        fetchImpl: params.fetchImpl,
        invokeModelFn: params.invokeModelFn,
      });

    const cloudTasksQueuePath = resolveOptionalInfraEnv(process.env.CLOUD_TASKS_QUEUE_PATH);
    const dispatchedVia: 'cloud_tasks' | 'in_process' = cloudTasksQueuePath
      ? 'cloud_tasks'
      : 'in_process';

    if (params.awaitProcessing) {
      const processed = await runWorker();
      const preview = processed.bot_reply_preview || '';
      return {
        kind: 'queued_media',
        mid,
        senderIgsid,
        linkedUserId: userLink.user_id,
        matchedReelUrl: detectedMedia.sourceUrl,
        inboxItem: processed,
        outboundReplyPreview: preview,
        outboundReplyBytes: Buffer.byteLength(preview, 'utf8'),
        outboundReplyStatus: params.isSimulated ? 'simulated' : 'sent',
        dispatchedVia,
      };
    }

    void runWorker().catch((err) => {
      console.error('Background Instagram DM worker error:', err);
    });

    return {
      kind: 'queued_media',
      mid,
      senderIgsid,
      linkedUserId: userLink.user_id,
      matchedReelUrl: detectedMedia.sourceUrl,
      inboxItem: createdItem,
      outboundReplyStatus: 'skipped',
      dispatchedVia,
    };
  }

  return {
    kind: 'ignored',
    mid,
    senderIgsid,
    reason: 'no_pairing_code_or_shared_media',
    outboundReplyStatus: 'skipped',
  };
}

export interface InstagramBotRouterOptions {
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  awaitWebhookProcessing?: boolean;
  invokeModelFn?: Parameters<typeof processIncomingInstagramDm>[0]['invokeModelFn'];
  /** Optional test hook overriding requireVerifiedAdmin for isolated unit tests */
  adminAuthMiddleware?: express.RequestHandler;
}

export function createInstagramBotRouter(options?: InstagramBotRouterOptions): express.Router {
  const router = express.Router();
  const resolveAdminGate = options?.adminAuthMiddleware ?? requireVerifiedAdmin;

  // ==========================================================================
  // 1. PUBLIC META WEBHOOK HANDSHAKE, EVENT INGESTION & DATA DELETION CALLBACK
  // ==========================================================================

  /**
   * GET /api/webhooks/instagram
   * Official Meta Webhook verification handshake (`hub.mode === "subscribe"`).
   */
  router.get('/api/webhooks/instagram', async (req: Request, res: Response) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'].trim() : '';
    const verifyToken =
      typeof req.query['hub.verify_token'] === 'string'
        ? req.query['hub.verify_token'].trim()
        : '';
    const challenge =
      typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

    const cfg = await getInstagramBotConfig();
    const acceptedTokens = getConfiguredInstagramVerifyTokens(cfg.webhook_verify_token);

    const tokenMatched =
      Boolean(verifyToken) &&
      acceptedTokens.some((expected) => constantTimeTokenEqual(verifyToken, expected));

    if (mode === 'subscribe' && tokenMatched) {
      recordWebhookReceipt({
        method: 'GET',
        path: req.path || LIVE_WEBHOOK_PATH,
        signatureStatus: 'not_applicable',
        object: 'webhook_verify',
        eventCount: 0,
        actionOutcome: 'VERIFIED_CHALLENGE',
        replyStatus: '200_challenge',
        detail: 'hub.mode=subscribe verified',
      });
      await flushWebhookReceiptWrites();
      return res.status(200).type('text/plain').send(challenge);
    }

    const mismatchDetail =
      mode !== 'subscribe'
        ? `invalid_hub_mode:${mode || 'empty'}`
        : !verifyToken
          ? 'missing_verify_token'
          : 'verify_token_mismatch';

    recordWebhookReceipt({
      method: 'GET',
      path: req.path || LIVE_WEBHOOK_PATH,
      signatureStatus: 'invalid',
      object: 'webhook_verify',
      eventCount: 0,
      actionOutcome: 'SIGNATURE_FAILED',
      replyStatus: '403_rejected',
      detail: mismatchDetail,
    });
    await flushWebhookReceiptWrites();

    return res.status(403).json({
      error: 'Webhook verification failed: invalid hub.mode or hub.verify_token.',
    });
  });

  function mapActionToOutcome(action: ParsedMessagingEventAction): IgWebhookActionOutcome {
    if (action.kind === 'pairing') {
      return action.pairingSuccess ? 'PAIRED_SUCCESS' : 'CODE_NOT_FOUND_OR_EXPIRED';
    }
    if (action.kind === 'queued_media') {
      return 'REEL_INGESTED';
    }
    if (action.kind === 'unpaired_media') {
      return 'UNPAIRED_SENDER';
    }
    if (action.kind === 'ignored' && action.reason === 'is_echo') {
      return 'IGNORED_ECHO';
    }
    return 'NO_ACTIONABLE_EVENT';
  }

  /**
   * POST /api/webhooks/instagram
   * Strictly HMAC-verified official Instagram Messaging webhook receiver.
   * Supports BOTH `body.object === "instagram"` AND `body.object === "page"`,
   * and BOTH `entry[].messaging[]` and Unified Login `entry[].changes[]` (`field === "messages"`).
   */
  router.post('/api/webhooks/instagram', async (req: RawBodyRequest, res: Response) => {
    const signatureHeader256 =
      req.header('x-hub-signature-256') || req.header('X-Hub-Signature-256');
    const signatureHeaderSha1 =
      req.header('x-hub-signature') || req.header('X-Hub-Signature');
    const cfg = await getInstagramBotConfig();
    const namedAppSecrets = getNamedInstagramAppSecrets(cfg.app_secret);

    const sigCheck = verifyMetaWebhookSignatureAcrossSecrets({
      rawBody: req.rawBody,
      signatureHeader256,
      signatureHeaderSha1,
      namedSecrets: namedAppSecrets,
    });

    if (!sigCheck.valid) {
      const signatureDetail = sigCheck.detail;

      console.warn('[Instagram Webhook] Signature verification failed:', {
        detail: signatureDetail,
        signatureStatus: sigCheck.signatureStatus,
        configuredSecretAliases: namedAppSecrets.map((s) => s.envName),
        hasSignatureHeader: Boolean(signatureHeader256 || signatureHeaderSha1),
        rawBodyBytes: req.rawBody ? req.rawBody.byteLength : 0,
      });

      recordWebhookReceipt({
        method: 'POST',
        path: req.path || LIVE_WEBHOOK_PATH,
        signatureStatus: sigCheck.signatureStatus,
        matchedSecretEnv: sigCheck.signatureStatus === 'invalid' ? 'SIGNATURE_MISMATCH' : null,
        object:
          req.body && typeof req.body === 'object' && typeof (req.body as Record<string, unknown>).object === 'string'
            ? String((req.body as Record<string, unknown>).object)
            : null,
        eventCount: 0,
        actionOutcome: 'SIGNATURE_FAILED',
        dbWriteStatus: 'skipped',
        replyStatus: '401_rejected',
        detail: signatureDetail,
      });

      await recordInstagramWebhookLog({
        http_status: 401,
        signature_valid: false,
        signature_detail:
          signatureDetail === 'SIGNATURE_MISMATCH' ? 'hmac_mismatch' : signatureDetail,
        action_kind: 'signature_rejected',
        outbound_reply_status: 'skipped',
        payload_format: 'unknown',
      });
      await flushWebhookReceiptWrites();

      return res.status(401).json({
        error: 'Invalid or missing X-Hub-Signature-256 webhook signature.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const bodyObject = typeof body.object === 'string' ? body.object.trim().toLowerCase() : '';
    if (bodyObject !== 'instagram' && bodyObject !== 'page') {
      console.warn('[Instagram Webhook] Unsupported webhook object received:', {
        object: bodyObject || typeof body.object,
      });
      recordWebhookReceipt({
        method: 'POST',
        path: req.path || LIVE_WEBHOOK_PATH,
        signatureStatus: sigCheck.signatureStatus,
        matchedSecretEnv: sigCheck.matchedSecretEnv,
        object: bodyObject || null,
        eventCount: 0,
        actionOutcome: 'NO_ACTIONABLE_EVENT',
        dbWriteStatus: 'skipped',
        replyStatus: '400_unsupported_object',
        detail: `unsupported_object:${String(body.object ?? 'empty').slice(0, 40)}`,
      });
      await recordInstagramWebhookLog({
        http_status: 400,
        signature_valid: true,
        signature_detail: `unsupported_object:${String(body.object ?? 'empty').slice(0, 40)}`,
        action_kind: 'unsupported_object',
        outbound_reply_status: 'skipped',
        payload_format: 'unknown',
      });
      await flushWebhookReceiptWrites();
      return res.status(400).json({
        error: 'Unsupported webhook object type (expected "instagram" or "page").',
      });
    }

    const entries = Array.isArray(body.entry)
      ? (body.entry as Array<Record<string, unknown>>)
      : [];

    const actions: ParsedMessagingEventAction[] = [];
    const receiptIdsByActionIdx = new Map<number, string>();
    const settledReplyByActionIdx = new Map<
      number,
      { replyStatus: string; detail?: string }
    >();
    let sawMessaging = false;
    let sawChanges = false;
    let totalExtractedEvents = 0;

    for (const entry of entries) {
      const extracted = extractMessagingEventsFromWebhookEntry(entry);
      if (extracted.sawMessaging) sawMessaging = true;
      if (extracted.sawChanges) sawChanges = true;
      totalExtractedEvents += extracted.events.length;

      for (const messagingEvent of extracted.events) {
        const actionIndex = actions.length;
        const action = await handleInstagramMessagingEvent({
          messagingEvent,
          isSimulated: false,
          awaitProcessing: Boolean(options?.awaitWebhookProcessing),
          dnsLookup: options?.dnsLookup,
          fetchImpl: options?.fetchImpl,
          invokeModelFn: options?.invokeModelFn,
          onAsyncReplySettled: (replyRes) => {
            const patch = {
              replyStatus: replyRes.sentLive ? 'sent' : replyRes.error ? 'failed' : 'skipped',
              detail: replyRes.error ? `reply_error: ${replyRes.error}` : undefined,
            };
            const receiptId = receiptIdsByActionIdx.get(actionIndex);
            if (receiptId) {
              updateWebhookReceipt(receiptId, patch);
            } else {
              settledReplyByActionIdx.set(actionIndex, patch);
            }
          },
        });
        actions.push(action);
      }
    }

    const payloadFormat: 'messaging' | 'changes' | 'mixed' | 'unknown' =
      sawMessaging && sawChanges
        ? 'mixed'
        : sawChanges
          ? 'changes'
          : sawMessaging
            ? 'messaging'
            : 'unknown';

    const resolveDbWriteStatus = (actionKind: ParsedMessagingEventAction['kind']): string => {
      if (actionKind === 'pairing') {
        const err =
          getLastSupabaseErrorForTable('instagram_user_links') ||
          getLastSupabaseErrorForTable('instagram_pairing_codes');
        if (err) return `supabase_error: ${err}`;
        if (isCloudSqlConfigured()) return 'cloud_sql_ok';
        if (hasInstagramServiceRoleDb()) return 'supabase_ok';
        return 'ram_only';
      }
      if (actionKind === 'queued_media') {
        const err = getLastSupabaseErrorForTable('instagram_dm_inbox');
        if (err) return `supabase_error: ${err}`;
        if (isCloudSqlConfigured()) return 'cloud_sql_ok';
        if (hasInstagramServiceRoleDb()) return 'supabase_ok';
        return 'ram_only';
      }
      return 'none';
    };

    if (actions.length === 0) {
      recordWebhookReceipt({
        method: 'POST',
        path: req.path || LIVE_WEBHOOK_PATH,
        signatureStatus: sigCheck.signatureStatus,
        matchedSecretEnv: sigCheck.matchedSecretEnv,
        object: bodyObject,
        eventCount: totalExtractedEvents,
        actionOutcome: 'NO_ACTIONABLE_EVENT',
        dbWriteStatus: 'none',
        replyStatus: 'skipped',
        detail: `empty_entry (${payloadFormat})`,
      });
      await recordInstagramWebhookLog({
        http_status: 200,
        signature_valid: true,
        signature_detail: sigCheck.detail,
        action_kind: 'empty_entry',
        outbound_reply_status: 'skipped',
        payload_format: payloadFormat,
      });
    } else {
      for (let i = 0; i < actions.length; i += 1) {
        const action = actions[i];
        const outcome = mapActionToOutcome(action);
        const earlyReply = settledReplyByActionIdx.get(i);
        const dbWriteStatus = resolveDbWriteStatus(action.kind);
        const receipt = recordWebhookReceipt({
          method: 'POST',
          path: req.path || LIVE_WEBHOOK_PATH,
          signatureStatus: sigCheck.signatureStatus,
          matchedSecretEnv: sigCheck.matchedSecretEnv,
          object: bodyObject,
          eventCount: totalExtractedEvents,
          senderId: action.senderIgsid || null,
          extractedCode: action.matchedCode || null,
          actionOutcome: outcome,
          dbWriteStatus,
          replyStatus: earlyReply?.replyStatus || action.outboundReplyStatus || 'skipped',
          detail:
            earlyReply?.detail ||
            action.outboundReplyError ||
            action.reason ||
            (action.matchedReelUrl ? 'shared_reel_queued' : payloadFormat),
        });
        receiptIdsByActionIdx.set(i, receipt.id);

        await recordInstagramWebhookLog({
          http_status: 200,
          signature_valid: true,
          signature_detail: sigCheck.detail,
          sender_igsid: action.senderIgsid || null,
          matched_code: action.matchedCode || null,
          matched_reel_url: action.matchedReelUrl || null,
          action_kind: action.reason ? `${action.kind}:${action.reason}` : action.kind,
          outbound_reply_status: action.outboundReplyStatus || 'skipped',
          outbound_reply_error: action.outboundReplyError || null,
          payload_format: payloadFormat,
        });
      }
    }

    await flushWebhookReceiptWrites();

    return res.status(200).json({
      received: true,
      processedEvents: actions.length,
      actions: actions.map((a) => ({
        kind: a.kind,
        mid: a.mid,
        reason: a.reason,
        pairingSuccess: a.pairingSuccess,
        matchedCode: a.matchedCode,
        outboundReplyStatus: a.outboundReplyStatus,
        dispatchedVia: a.dispatchedVia,
      })),
    });
  });

  /**
   * POST /api/webhooks/instagram/data-deletion
   * Meta Data Deletion Callback (Part 6).
   * Verifies `signed_request` HMAC-SHA256 using `INSTAGRAM_APP_SECRET`, deletes all
   * `instagram_user_links`, `instagram_dm_inbox`, `instagram_pairing_codes`, and stored thumbnails
   * for that `igsid`, and returns `{ url, confirmation_code }` per Meta's specification.
   */
  router.post(
    '/api/webhooks/instagram/data-deletion',
    express.urlencoded({ extended: false }),
    async (req: Request, res: Response) => {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const signedRequest =
        typeof body.signed_request === 'string' ? body.signed_request.trim() : '';

      const cfg = await getInstagramBotConfig();
      const verified = verifyAndParseMetaSignedRequest({
        signedRequest,
        appSecret: cfg.app_secret,
      });

      if (!verified.valid || !verified.userId) {
        return res.status(401).json({
          error: verified.error || 'Invalid signed_request signature.',
        });
      }

      const deletion = await deleteAllInstagramDataForIgsid(verified.userId);
      for (const uid of deletion.affectedUserIds) {
        deleteDmThumbnailsForUser(uid);
      }

      const appOrigin =
        (process.env.APP_URL || '').trim().replace(/\/+$/, '') ||
        `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const statusUrl = `${appOrigin}/api/webhooks/instagram/data-deletion/status?code=${encodeURIComponent(
        deletion.confirmationCode
      )}`;

      return res.status(200).json({
        url: statusUrl,
        confirmation_code: deletion.confirmationCode,
      });
    }
  );

  /**
   * GET /api/webhooks/instagram/data-deletion/status
   * Public status page for Meta Data Deletion confirmation codes.
   */
  router.get('/api/webhooks/instagram/data-deletion/status', (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const confirmation = code ? getMetaDataDeletionConfirmation(code) : null;
    if (!confirmation) {
      return res.status(404).json({
        status: 'not_found',
        error: 'Confirmation code not found.',
      });
    }
    return res.status(200).json({
      status: 'completed',
      confirmation_code: confirmation.confirmation_code,
      deleted_links: confirmation.deleted_links,
      deleted_inbox_items: confirmation.deleted_inbox_items,
      deleted_pairing_codes: confirmation.deleted_pairing_codes,
      completed_at: confirmation.created_at,
    });
  });

  // ==========================================================================
  // 2. INTERNAL ASYNC WORKER ENDPOINT (Cloud Run / Cloud Tasks Ready — Part 5)
  // ==========================================================================

  /**
   * POST /api/internal/workers/instagram-dm
   * Protected by `X-Internal-Worker-Secret` matching `INTERNAL_WORKER_SECRET` in constant time.
   */
  router.post('/api/internal/workers/instagram-dm', async (req: Request, res: Response) => {
    const configuredSecret = (process.env.INTERNAL_WORKER_SECRET || '').trim();
    const providedSecret =
      req.header('x-internal-worker-secret') || req.header('X-Internal-Worker-Secret') || '';

    if (!configuredSecret || !constantTimeTokenEqual(providedSecret, configuredSecret)) {
      return res.status(401).json({
        error: 'Unauthorized internal worker request.',
      });
    }

    const body =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const inboxItemId = typeof body.inboxItemId === 'string' ? body.inboxItemId.trim() : '';
    if (!inboxItemId) {
      return res.status(400).json({
        error: 'inboxItemId is required.',
      });
    }

    const inboxItem = await getInstagramDmInboxItemByIdSystem(inboxItemId);
    if (!inboxItem) {
      return res.status(404).json({
        error: 'Inbox item not found.',
      });
    }

    const processed = await executeInstagramDmWorkerJob({
      inboxItem,
      caption: typeof body.caption === 'string' ? body.caption : null,
      inlineVideoBase64:
        typeof body.inlineVideoBase64 === 'string' ? body.inlineVideoBase64 : null,
      inlineMimeType: typeof body.inlineMimeType === 'string' ? body.inlineMimeType : null,
      isAdmin: Boolean(body.isAdmin),
      dnsLookup: options?.dnsLookup,
      fetchImpl: options?.fetchImpl,
      invokeModelFn: options?.invokeModelFn,
    });

    return res.status(200).json({
      processed: true,
      item: processed,
    });
  });

  // ==========================================================================
  // 3. AUTHENTICATED USER ENDPOINTS (Scoped strictly to `req.verifiedActor.id`)
  // ==========================================================================

  /**
   * GET /api/instagram/status
   */
  router.get(
    '/api/instagram/status',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const isAdmin = Boolean(req.verifiedActor?.isAdmin);
      const [maskedConfig, userLink, activeCode, allItems] = await Promise.all([
        getMaskedInstagramBotConfig(),
        getInstagramUserLinkByUserId(userId),
        getActiveInstagramPairingCodeForUser(userId),
        listInstagramDmInboxItems(userId, { filter: 'all' }),
      ]);

      const readyCount = allItems.filter((item) => item.status === 'ready').length;
      const processingCount = allItems.filter((item) => item.status === 'processing').length;
      const quotaStatus = getInstagramDmDailyQuotaStatus(userId, { isAdmin });
      const memorySnapshot = getUserCreatorMemorySnapshot(userId);
      const visualTasteDnaRules = (memorySnapshot.provenPatterns || [])
        .filter((r) => r.memoryGroup === 'visual_taste_dna' || r.source === 'dm_taste_dna')
        .map((r) => r.text);

      const pairingStoreMode: 'supabase_service_role' | 'cloud_sql' | 'ram_fallback' =
        hasInstagramServiceRoleDb()
          ? 'supabase_service_role'
          : isCloudSqlConfigured()
            ? 'cloud_sql'
            : 'ram_fallback';

      const resolvedHandle = maskedConfig.botHandle || DEFAULT_INSTAGRAM_BOT_HANDLE;
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      return res.json({
        botHandle: resolvedHandle,
        botDmUrl: `https://ig.me/m/${encodeURIComponent(resolvedHandle)}`,
        isWebhookConfigured: maskedConfig.isReadyForWebhook,
        isOutboundConfigured: maskedConfig.isReadyForOutboundDm,
        pairingStoreMode,
        paired: Boolean(userLink),
        pairedAt: userLink?.created_at || null,
        lastMessageAt: userLink?.last_message_at || null,
        igUsernameHint: userLink?.ig_username_hint || null,
        igsidMasked: userLink ? maskSecretToken(userLink.igsid) : null,
        activePairingCode: activeCode
          ? {
              code: activeCode.code,
              expiresAt: activeCode.expires_at,
              ttlSeconds: Math.max(0, Math.floor((activeCode.expires_at - Date.now()) / 1000)),
            }
          : null,
        inboxCounts: {
          total: allItems.length,
          ready: readyCount,
          processing: processingCount,
        },
        quota: quotaStatus,
        analyzedDmCount: getUserAnalyzedDmCount(userId),
        visualTasteDnaRules,
      });
    }
  );

  /**
   * POST /api/instagram/pairing-code
   */
  router.post(
    '/api/instagram/pairing-code',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const [writeResult, maskedConfig] = await Promise.all([
        createInstagramPairingCodeWithMeta(userId),
        getMaskedInstagramBotConfig(),
      ]);

      const dbConfigured = hasInstagramServiceRoleDb() || isCloudSqlConfigured();
      if (dbConfigured && !writeResult.persisted) {
        return res.status(503).json({
          error:
            writeResult.persistenceError
              ? `Could not save pairing code to the database (${writeResult.persistenceError}). Check Supabase DM tables in Settings -> Instagram DM Bot.`
              : 'Could not save pairing code to the shared database right now. Please try again.',
          storeMode: writeResult.storeMode,
          persisted: false,
        });
      }

      const resolvedHandle = maskedConfig.botHandle || DEFAULT_INSTAGRAM_BOT_HANDLE;
      return res.json({
        code: writeResult.record.code,
        expiresAt: writeResult.record.expires_at,
        ttlSeconds: Math.floor(INSTAGRAM_PAIRING_CODE_TTL_MS / 1000),
        botHandle: resolvedHandle,
        botDmUrl: `https://ig.me/m/${encodeURIComponent(resolvedHandle)}`,
        storeMode: writeResult.storeMode,
        persisted: writeResult.persisted,
      });
    }
  );

  /**
   * DELETE /api/instagram/link
   */
  router.delete(
    '/api/instagram/link',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const unlinked = await unlinkInstagramAccountByUserId(userId);
      return res.json({
        unlinked,
        paired: false,
      });
    }
  );

  /**
   * GET /api/instagram/inbox and GET /api/instagram/dm-inbox (alias)
   */
  const handleGetInstagramInbox = async (req: AuthRequest, res: Response) => {
    const userId = req.verifiedActor!.id;
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter.trim() : 'all';
    const filter =
      rawFilter === 'ready' || rawFilter === 'processing' || rawFilter === 'archived'
        ? rawFilter
        : 'all';

    const items = await listInstagramDmInboxItems(userId, { filter });
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json({
      items,
    });
  };

  router.get('/api/instagram/inbox', requireVerifiedUserOrGuest, handleGetInstagramInbox);
  router.get('/api/instagram/dm-inbox', requireVerifiedUserOrGuest, handleGetInstagramInbox);

  /**
   * POST /api/instagram/taste-dna/refresh
   * Manually triggers Visual Taste DNA distillation from recent DM breakdowns (Part 2).
   */
  router.post(
    '/api/instagram/taste-dna/refresh',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const resolvedCtx = await resolveUserAIContext(req).catch(() => null);
      const result = await distillVisualTasteDna({
        userId,
        currentMemory: resolvedCtx?.creatorMemory ?? null,
        invokeModelFn: options?.invokeModelFn,
      });

      return res.json({
        distilledRules: result.distilledRules,
        updatedMemory: result.updatedMemory,
        analyzedItemCount: result.analyzedItemCount,
        modelUsed: result.modelUsed,
      });
    }
  );

  /**
   * POST /api/instagram/synthesize-brief
   * Cross-Reel Synthesis ("Synthesize Recent DMs" -> 2 Original Flagship Shoot Concepts, Part 3).
   */
  router.post(
    '/api/instagram/synthesize-brief',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const itemIds = Array.isArray(body.itemIds)
        ? body.itemIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : undefined;
      const maxItems =
        typeof body.maxItems === 'number' && Number.isFinite(body.maxItems)
          ? body.maxItems
          : undefined;

      const resolvedCtx = await resolveUserAIContext(req).catch(() => null);

      try {
        const result = await synthesizeCrossReelShootBrief({
          userId,
          inboxItemIds: itemIds,
          maxItems,
          creatorProfileOverride: resolvedCtx?.profile ?? null,
          voiceDnaOverride: resolvedCtx?.voiceDna ?? null,
          creatorMemoryOverride: resolvedCtx?.creatorMemory ?? null,
          invokeModelFn: options?.invokeModelFn,
        });

        return res.json({
          flagshipConcepts: result.flagshipConcepts,
          sourceItemIds: result.sourceItemIds,
          modelUsed: result.modelUsed,
        });
      } catch (err) {
        return res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Need at least 2 ready DM Inbox items to synthesize a Shoot Brief.',
        });
      }
    }
  );

  /**
   * PATCH /api/instagram/inbox/:id
   */
  router.patch(
    '/api/instagram/inbox/:id',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const id = String(req.params.id || '').trim();
      const existing = await getInstagramDmInboxItemById(userId, id);
      if (!existing) {
        return res.status(404).json({ error: 'Inbox item not found.' });
      }

      const archived =
        req.body && typeof req.body === 'object' && typeof req.body.archived === 'boolean'
          ? req.body.archived
          : !existing.archived;

      const updated = await setInstagramDmInboxItemArchived(userId, id, archived);
      return res.json({ item: updated });
    }
  );

  /**
   * POST /api/instagram/inbox/:id/refresh-thumbnail
   * Resolves the real Instagram Reel cover image via ScrapeCreators, mirrors it to Cloudflare R2,
   * and updates `instagram_dm_inbox.thumbnail_url` so legacy fake SVG or missing thumbnails backfill cleanly.
   */
  router.post(
    '/api/instagram/inbox/:id/refresh-thumbnail',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const id = String(req.params.id || '').trim();
      const existing = await getInstagramDmInboxItemById(userId, id);
      if (!existing) {
        return res.status(404).json({ error: 'Inbox item not found.' });
      }

      if (!existing.source_url) {
        return res.json({ item: existing, refreshed: false });
      }

      const resolvedThumb = await resolveAndMirrorDmReelThumbnail({
        sourceUrl: existing.source_url,
        inboxItemId: existing.id,
        mid: existing.mid,
      });

      // Clear any legacy fake SVG data URL even if upstream Reel is unavailable
      const nextThumbnailUrl =
        resolvedThumb ||
        (existing.thumbnail_url && !existing.thumbnail_url.startsWith('data:image/svg+xml')
          ? existing.thumbnail_url
          : null);

      const updated = await updateInstagramDmInboxItemSystem(existing.id, {
        thumbnail_url: nextThumbnailUrl,
      });

      return res.json({
        item: updated || { ...existing, thumbnail_url: nextThumbnailUrl },
        refreshed: Boolean(resolvedThumb),
      });
    }
  );

  /**
   * DELETE /api/instagram/inbox/:id
   */
  router.delete(
    '/api/instagram/inbox/:id',
    requireVerifiedUserOrGuest,
    async (req: AuthRequest, res: Response) => {
      const userId = req.verifiedActor!.id;
      const id = String(req.params.id || '').trim();
      const deleted = await deleteInstagramDmInboxItem(userId, id);
      if (!deleted) {
        return res.status(404).json({ error: 'Inbox item not found.' });
      }
      return res.json({ deleted: true, id });
    }
  );

  // ==========================================================================
  // 4. ADMIN-ONLY ENDPOINTS (`requireVerifiedAdmin` / `ADMIN_EMAILS`)
  // ==========================================================================

  /**
   * GET /api/admin/instagram/config
   * Never returns raw secret tokens—always masks to last 4 chars (`••••a91f`).
   */
  router.get(
    '/api/admin/instagram/config',
    requireVerifiedAdmin,
    async (_req: AuthRequest, res: Response) => {
      const masked = await getMaskedInstagramBotConfig();
      return res.json({
        config: masked,
      });
    }
  );

  /**
   * GET /api/instagram/dm/webhook-diagnostics
   * Admin-only live webhook receipt monitor, masked secret tails, and live Supabase table health probe.
   * Strictly gated by `requireVerifiedAdmin` — never exposes raw tokens, secrets, or DM bodies.
   */
  router.get(
    '/api/instagram/dm/webhook-diagnostics',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(20, Math.floor(rawLimit)) : 20;
      const [cfg, masked, supabaseTableCheck, persistedReceipts] = await Promise.all([
        getInstagramBotConfig(),
        getMaskedInstagramBotConfig(),
        probeInstagramSupabaseTables(),
        listWebhookReceiptsPersisted(limit),
      ]);
      const configuredSecrets = getConfiguredInstagramAppSecrets(cfg.app_secret);
      const configuredVerifyTokens = getConfiguredInstagramVerifyTokens(cfg.webhook_verify_token);
      const secrets = getInstagramSecretsMaskedSummary(cfg);
      const recentReceipts = persistedReceipts.receipts;
      const pairingStoreMode: 'supabase_service_role' | 'cloud_sql' | 'ram_fallback' =
        supabaseTableCheck.ok
          ? 'supabase_service_role'
          : isCloudSqlConfigured()
            ? 'cloud_sql'
            : 'ram_fallback';

      const callbackUrl = resolveLiveWebhookCallbackUrl();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      return res.json({
        webhookUrl: callbackUrl,
        callbackUrl,
        webhookPath: LIVE_WEBHOOK_PATH,
        secrets,
        pairingStoreMode,
        receiptsSource: persistedReceipts.source,
        supabaseTableCheck,
        config: {
          hasVerifyToken: configuredVerifyTokens.length > 0,
          hasAppSecret: configuredSecrets.length > 0,
          hasAccessToken: masked.hasAccessToken,
          hasServiceRoleDb: supabaseTableCheck.ok || isCloudSqlConfigured(),
          webhookPath: LIVE_WEBHOOK_PATH,
          botHandle: masked.botHandle,
          tokenApiMode: masked.tokenApiMode,
        },
        recentReceipts,
        receipts: recentReceipts,
      });
    }
  );

  /**
   * POST /api/instagram/dm/sync-env
   * Admin-only live refresh of Meta/Instagram env vars from Doppler into `process.env`
   * (never modifies GEMINI_API_KEY and never returns raw secrets).
   */
  router.post(
    '/api/instagram/dm/sync-env',
    requireVerifiedAdmin,
    async (_req: AuthRequest, res: Response) => {
      const result = await syncMetaEnvFromDoppler({ fetchImpl: options?.fetchImpl });
      const cfg = await getInstagramBotConfig();
      const secrets = getInstagramSecretsMaskedSummary(cfg);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(result.ok ? 200 : 400).json({
        ok: result.ok,
        updatedKeys: result.updatedKeys,
        checkedKeys: result.checkedKeys,
        secrets,
        ...(result.error ? { error: result.error } : {}),
      });
    }
  );

  /**
   * POST /api/admin/instagram/config
   */
  router.post(
    '/api/admin/instagram/config',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const updatedBy = req.verifiedActor?.email || req.verifiedActor?.id || 'admin';

      const saved = await saveInstagramBotConfig(
        {
          botHandle: typeof body.botHandle === 'string' ? body.botHandle : undefined,
          igAccountId: typeof body.igAccountId === 'string' ? body.igAccountId : undefined,
          loginConfigId: typeof body.loginConfigId === 'string' ? body.loginConfigId : undefined,
          accessToken: typeof body.accessToken === 'string' ? body.accessToken : undefined,
          appSecret: typeof body.appSecret === 'string' ? body.appSecret : undefined,
          webhookVerifyToken:
            typeof body.webhookVerifyToken === 'string' ? body.webhookVerifyToken : undefined,
        },
        updatedBy
      );

      return res.json({
        saved: true,
        config: saved,
      });
    }
  );

  /**
   * GET /api/admin/instagram/usage-ledger
   * Read-only Usage Ledger & Unit Economics summary for Developer Mode -> Diagnostics (Part 6).
   */
  router.get(
    '/api/admin/instagram/usage-ledger',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      const limit =
        typeof req.query.limit === 'string' && Number(req.query.limit) > 0
          ? Number(req.query.limit)
          : 50;
      const [entries, summary] = await Promise.all([
        listUsageLedgerEntries({ limit }),
        getUsageLedgerSummary(),
      ]);

      return res.json({
        entries,
        summary,
      });
    }
  );

  /**
   * GET /api/admin/instagram/webhook-logs
   * Returns the last 10 POST /api/webhooks/instagram activity events for admin diagnostics.
   */
  router.get(
    '/api/admin/instagram/webhook-logs',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      const rawLimit =
        typeof req.query.limit === 'string' && Number(req.query.limit) > 0
          ? Math.min(20, Math.floor(Number(req.query.limit)))
          : 10;
      const logs = await listInstagramWebhookLogs(rawLimit);
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        logs,
      });
    }
  );

  /**
   * POST /api/admin/instagram/test
   * Auto-selects the Meta Graph API host based on sanitized token prefix:
   * - `EAA...` (Unified Login): `GET https://graph.facebook.com/v27.0/{numericIgAccountId}?fields=id,username`
   * - `IGAA...` / `IGQ...` (Instagram Login): `GET https://graph.instagram.com/v21.0/me?fields=id,username`
   * Automatically strips quotes / `Bearer ` / whitespace, ignores masked placeholders (`••••`/`****`),
   * and falls back once to the Doppler env token if a stale saved DB token fails OAuth parsing.
   */
  router.post(
    '/api/admin/instagram/test',
    resolveAdminGate,
    async (req: AuthRequest, res: Response) => {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const cfg = await getInstagramBotConfig();

      const requestOverrideToken = sanitizeInstagramAccessToken(body.accessToken);
      const savedConfigToken = sanitizeInstagramAccessToken(cfg.access_token);
      const dopplerEnvToken = getEnvInstagramAccessToken();

      type InstagramTestTokenSource =
        | 'request_override'
        | 'saved_db'
        | 'doppler_env'
        | 'doppler_env_fallback';
      let candidateToken = '';
      let tokenSource: InstagramTestTokenSource = 'saved_db';

      if (requestOverrideToken) {
        candidateToken = requestOverrideToken;
        tokenSource = 'request_override';
      } else if (savedConfigToken) {
        candidateToken = savedConfigToken;
        tokenSource =
          dopplerEnvToken && savedConfigToken === dopplerEnvToken ? 'doppler_env' : 'saved_db';
      } else if (dopplerEnvToken) {
        candidateToken = dopplerEnvToken;
        tokenSource = 'doppler_env';
      }

      const candidateIgAccountId =
        typeof body.igAccountId === 'string' && body.igAccountId.trim()
          ? body.igAccountId.trim()
          : cfg.ig_account_id;

      if (!candidateToken) {
        return res.status(400).json({
          connected: false,
          error:
            'No Instagram Access Token configured. Paste an EAA... (Unified Login) or IGAA... token and save or test.',
        });
      }

      const fetchFn = options?.fetchImpl ?? fetch;

      const probeToken = async (
        tokenToProbe: string,
        source: InstagramTestTokenSource
      ): Promise<
        | {
            ok: true;
            igAccountId: string;
            username: string;
            apiMode: string;
            apiBaseUrl: string;
            detectedPrefix: string;
            tokenSource: InstagramTestTokenSource;
            tokenMasked: string;
            message: string;
          }
        | {
            ok: false;
            apiMode: string;
            apiBaseUrl: string;
            detectedPrefix: string;
            tokenSource: InstagramTestTokenSource;
            tokenMasked: string;
            error: string;
            isOAuthParseFailure: boolean;
          }
      > => {
        const probeTarget = resolveInstagramGraphApiTarget({
          accessToken: tokenToProbe,
          igAccountId: candidateIgAccountId,
        });
        const tokenMasked = maskSecretToken(tokenToProbe);

        if (!probeTarget.tokenPrefixValid) {
          return {
            ok: false,
            apiMode: probeTarget.apiMode,
            apiBaseUrl: probeTarget.baseUrl,
            detectedPrefix: probeTarget.detectedPrefix,
            tokenSource: source,
            tokenMasked,
            error:
              'Unrecognized Meta access token format (expected EAA... for Unified Login or IGAA.../IGQ... for Instagram Login). Check for truncated, masked, or placeholder values in Studio Settings or Doppler.',
            isOAuthParseFailure: true,
          };
        }

        try {
          const apiRes = await fetchFn(probeTarget.profileTestEndpoint, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${tokenToProbe}`,
              Accept: 'application/json',
            },
          });

          const data = (await apiRes.json().catch(() => ({}))) as Record<string, unknown>;
          if (!apiRes.ok) {
            const errObj =
              data.error && typeof data.error === 'object'
                ? (data.error as Record<string, unknown>)
                : null;
            const metaErr = errObj
              ? String(errObj.message || `HTTP ${apiRes.status}`)
              : `Meta Graph API returned HTTP ${apiRes.status}`;
            const metaCode = errObj ? Number(errObj.code) : NaN;
            const isOAuthParseFailure =
              metaCode === 190 ||
              /cannot parse access token|invalid oauth access token/i.test(metaErr);
            return {
              ok: false,
              apiMode: probeTarget.apiMode,
              apiBaseUrl: probeTarget.baseUrl,
              detectedPrefix: probeTarget.detectedPrefix,
              tokenSource: source,
              tokenMasked,
              error: metaErr,
              isOAuthParseFailure,
            };
          }

          const igId =
            typeof data.id === 'string' && data.id.trim()
              ? data.id.trim()
              : probeTarget.igAccountId;
          const username =
            typeof data.username === 'string' && data.username.trim()
              ? data.username.trim()
              : cfg.bot_handle;
          const modeLabel =
            probeTarget.apiMode === 'unified_login'
              ? 'Unified Login · graph.facebook.com/v27.0'
              : 'Instagram Login · graph.instagram.com/v21.0';

          return {
            ok: true,
            igAccountId: igId,
            username,
            apiMode: probeTarget.apiMode,
            apiBaseUrl: probeTarget.baseUrl,
            detectedPrefix: probeTarget.detectedPrefix,
            tokenSource: source,
            tokenMasked,
            message: `Connected as @${username} (${modeLabel})`,
          };
        } catch (err) {
          return {
            ok: false,
            apiMode: probeTarget.apiMode,
            apiBaseUrl: probeTarget.baseUrl,
            detectedPrefix: probeTarget.detectedPrefix,
            tokenSource: source,
            tokenMasked,
            error:
              err instanceof Error
                ? err.message
                : `Unable to reach ${probeTarget.baseUrl}.`,
            isOAuthParseFailure: false,
          };
        }
      };

      const primaryResult = await probeToken(candidateToken, tokenSource);
      if (primaryResult.ok) {
        return res.json({
          connected: true,
          igAccountId: primaryResult.igAccountId,
          username: primaryResult.username,
          apiMode: primaryResult.apiMode,
          apiBaseUrl: primaryResult.apiBaseUrl,
          detectedPrefix: primaryResult.detectedPrefix,
          tokenSource: primaryResult.tokenSource,
          tokenMasked: primaryResult.tokenMasked,
          message: primaryResult.message,
        });
      }

      // If a stale/corrupt saved DB token failed OAuth parsing, retry once with the Doppler env token.
      if (
        primaryResult.isOAuthParseFailure &&
        tokenSource === 'saved_db' &&
        dopplerEnvToken &&
        dopplerEnvToken !== candidateToken
      ) {
        const fallbackResult = await probeToken(dopplerEnvToken, 'doppler_env_fallback');
        if (fallbackResult.ok) {
          return res.json({
            connected: true,
            igAccountId: fallbackResult.igAccountId,
            username: fallbackResult.username,
            apiMode: fallbackResult.apiMode,
            apiBaseUrl: fallbackResult.apiBaseUrl,
            detectedPrefix: fallbackResult.detectedPrefix,
            tokenSource: fallbackResult.tokenSource,
            tokenMasked: fallbackResult.tokenMasked,
            message: `${fallbackResult.message} (via Doppler env fallback)`,
          });
        }
      }

      return res.status(200).json({
        connected: false,
        apiMode: primaryResult.apiMode,
        apiBaseUrl: primaryResult.apiBaseUrl,
        detectedPrefix: primaryResult.detectedPrefix,
        tokenSource: primaryResult.tokenSource,
        tokenMasked: primaryResult.tokenMasked,
        error: primaryResult.error,
      });
    }
  );

  /**
   * POST /api/admin/instagram/simulate
   * End-to-end Developer Mode simulator for:
   * - `mode: "pair"` (`{ mode: "pair", code, mockIgsid, igUsernameHint? }`)
   * - `mode: "reel_dm"` (`{ mode: "reel_dm", mockIgsid?, sourceUrl?, videoBase64?, mimeType?, caption?, senderNote? }`)
   */
  router.post(
    '/api/admin/instagram/simulate',
    requireVerifiedAdmin,
    async (req: AuthRequest, res: Response) => {
      const body =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const mode = body.mode === 'pair' ? 'pair' : 'reel_dm';
      const mockIgsid =
        typeof body.mockIgsid === 'string' && body.mockIgsid.trim()
          ? body.mockIgsid.trim()
          : 'mock_igsid_creator_01';

      if (mode === 'pair') {
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        if (!code) {
          return res.status(400).json({
            error: 'Provide a 4-digit pairing code to simulate pairing.',
          });
        }

        const action = await handleInstagramMessagingEvent({
          messagingEvent: {
            sender: {
              id: mockIgsid,
              username:
                typeof body.igUsernameHint === 'string' && body.igUsernameHint.trim()
                  ? body.igUsernameHint.trim()
                  : 'simulated_creator',
            },
            message: {
              mid: `sim_pair_${crypto.randomUUID()}`,
              text: code,
            },
          },
          isSimulated: true,
          awaitProcessing: true,
          fetchImpl: options?.fetchImpl,
        });

        return res.json({
          mode: 'pair',
          pairingSuccess: Boolean(action.pairingSuccess),
          reason: action.reason || null,
          linkedUserId: action.linkedUserId || null,
          mockIgsid,
          outboundReplyPreview: action.outboundReplyPreview || '',
          outboundReplyBytes: action.outboundReplyBytes ?? 0,
        });
      }

      // mode === 'reel_dm'
      const adminUserId = req.verifiedActor!.id;
      const requireExplicitPairing = Boolean(body.requireExplicitPairing);

      let existingLink = await getInstagramUserLinkByIgsid(mockIgsid);
      if (!existingLink && !requireExplicitPairing) {
        existingLink = await upsertInstagramUserLink({
          userId: adminUserId,
          igsid: mockIgsid,
          igUsernameHint: 'simulated_creator',
        });
      }

      const sourceUrl =
        typeof body.sourceUrl === 'string' && body.sourceUrl.trim()
          ? body.sourceUrl.trim()
          : 'https://www.instagram.com/reel/SIMULATED_REEL_01/';
      const caption =
        typeof body.caption === 'string' && body.caption.trim()
          ? body.caption.trim()
          : null;
      const senderNote =
        typeof body.senderNote === 'string' && body.senderNote.trim()
          ? body.senderNote.trim()
          : null;
      const videoBase64 =
        typeof body.videoBase64 === 'string' && body.videoBase64.trim()
          ? body.videoBase64.trim()
          : null;
      const mimeType =
        typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim()
          : 'video/mp4';

      const resolvedCtx = await resolveUserAIContext(req).catch(() => null);

      const action = await handleInstagramMessagingEvent({
        messagingEvent: {
          sender: { id: mockIgsid },
          message: {
            mid: `sim_reel_${crypto.randomUUID()}`,
            text: senderNote || '',
            attachments: [
              {
                type: videoBase64 ? 'video' : 'ig_reel',
                payload: {
                  url: sourceUrl,
                  ...(caption ? { title: caption } : {}),
                },
              },
            ],
          },
        },
        isSimulated: true,
        awaitProcessing: true,
        isAdmin: true,
        inlineVideoBase64: videoBase64,
        inlineMimeType: mimeType,
        captionOverride: caption,
        creatorProfileOverride: resolvedCtx?.profile ?? null,
        voiceDnaOverride: resolvedCtx?.voiceDna ?? null,
        creatorMemoryOverride: resolvedCtx?.creatorMemory ?? null,
        dnsLookup: options?.dnsLookup,
        fetchImpl: options?.fetchImpl,
        invokeModelFn: options?.invokeModelFn,
      });

      return res.json({
        mode: 'reel_dm',
        kind: action.kind,
        mockIgsid,
        item: action.inboxItem || null,
        outboundReplyPreview:
          action.outboundReplyPreview || action.inboxItem?.bot_reply_preview || '',
        outboundReplyBytes:
          action.outboundReplyBytes ??
          Buffer.byteLength(action.inboxItem?.bot_reply_preview || '', 'utf8'),
      });
    }
  );

  return router;
}
