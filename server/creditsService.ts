import crypto from 'node:crypto';
import type { Response } from 'express';
import { Pool } from 'pg';
import { createPool, isCloudSqlConfigured } from '../src/db/index.ts';
import { getSupabaseAuthAdminClient } from '../src/lib/supabaseAdmin.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  FREE_STARTER_LIFETIME_CREDITS,
  PLAN_CATALOG,
  getBrainMaxToolSteps,
  getCreditWeightForAction,
  resolveEffectivePlanEntitlement,
  type BillingInterval,
  type CreditActionKey,
  type PlanTier,
  type SubscriptionStatus,
} from './planCatalog.ts';
import {
  accumulatorToCreditTelemetry,
  checkFreeUxFairUseRateLimit,
  recordZeroCreditTelemetry,
  runWithCostAccumulator,
  runWithCostAccumulatorCapture,
  type ImageCostTier,
} from './costTelemetry.ts';
import {
  RefundAbuseLimitError,
  assertWithinRefundAbuseLimit,
  isRefundAbuseLimitError,
  recordRefundedFailure,
  resetRefundAbuseGuardForTests,
} from './refundAbuseGuard.ts';
import {
  EmailVerificationRequiredError,
  evaluateAndRecordFreeStarterGrantForIp,
  isEmailVerificationRequiredError,
  isUserEmailVerifiedForCredits,
  type EmailVerificationCheckUser,
} from './signupAbuseGuard.ts';
import { getRequestUiLanguage, localizeServerError } from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';

export interface CreditWalletSnapshot {
  userId: string;
  planTier: PlanTier;
  billingInterval: BillingInterval;
  subscriptionStatus: SubscriptionStatus;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  monthlyCredits: number;
  monthlyCreditCap: number;
  topupCredits: number;
  totalCredits: number;
  currentPeriodEnd: string | null;
  nextCreditResetAt: string | null;
  isUnlimitedOwner: boolean;
  brainMaxToolSteps: number;
  effectivePlanTier?: PlanTier;
  isReverseTrial?: boolean;
  trialEndsAt?: string | null;
  trialDaysRemaining?: number;
  updatedAt: string;
}

export type CreditLedgerStatus = 'reserved' | 'settled' | 'refunded' | 'grant';

export interface CreditLedgerEventRecord {
  id: string;
  userId: string;
  actionKey: string;
  status: CreditLedgerStatus;
  creditsDelta: number;
  monthlyDelta: number;
  topupDelta: number;
  idempotencyKey: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  scrapecreatorsCalls: number;
  estimatedUsdCost: number;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface CreditUsageTelemetry {
  modelId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  scrapecreatorsCalls?: number;
  estimatedUsdCost?: number;
  metadata?: Record<string, unknown>;
}

export interface InsufficientCreditsPayload {
  code: 'INSUFFICIENT_CREDITS';
  actionKey: string;
  requiredCredits: number;
  remainingCredits: number;
  planTier: PlanTier;
  nextResetAt: string | null;
}

export class InsufficientCreditsError extends Error {
  public readonly httpStatus = 402 as const;
  public readonly payload: InsufficientCreditsPayload;

  constructor(payload: InsufficientCreditsPayload) {
    super(
      `Insufficient credits for ${payload.actionKey}: required ${payload.requiredCredits}, remaining ${payload.remainingCredits}`
    );
    this.name = 'InsufficientCreditsError';
    this.payload = payload;
  }

  toResponseBody(): InsufficientCreditsPayload {
    return this.payload;
  }
}

export function isInsufficientCreditsError(err: unknown): err is InsufficientCreditsError {
  return err instanceof InsufficientCreditsError;
}

export function sendInsufficientCreditsIfApplicable(
  res: Response,
  err: unknown,
  uiLanguage?: UiLanguage | string
): boolean {
  if (!isInsufficientCreditsError(err)) return false;
  const body = err.toResponseBody();
  const lang = uiLanguage ?? getRequestUiLanguage(res.req);
  const localized = localizeServerError(
    'INSUFFICIENT_CREDITS',
    lang,
    `Insufficient credits (${body.remainingCredits} remaining, ${body.requiredCredits} required). Upgrade or add a credit pack to continue.`,
    {
      required: body.requiredCredits,
      remaining: body.remainingCredits,
      actionKey: body.actionKey,
    }
  );
  res.status(402).json({
    ...body,
    ...localized,
  });
  return true;
}

export interface PlanUpgradeRequiredPayload {
  code: 'PLAN_UPGRADE_REQUIRED';
  feature: string;
  requiredPlan: 'starter' | 'pro' | 'studio';
  message: string;
}

export class PlanUpgradeRequiredError extends Error {
  public readonly httpStatus = 403 as const;
  public readonly payload: PlanUpgradeRequiredPayload;

  constructor(payload: PlanUpgradeRequiredPayload) {
    super(payload.message);
    this.name = 'PlanUpgradeRequiredError';
    this.payload = payload;
  }

  toResponseBody(): PlanUpgradeRequiredPayload {
    return this.payload;
  }
}

export function isPlanUpgradeRequiredError(err: unknown): err is PlanUpgradeRequiredError {
  return err instanceof PlanUpgradeRequiredError;
}

export class MeteredExecutionError extends Error {
  public readonly httpStatus: number;
  public readonly code: string;
  public readonly publicMessage: string;
  public readonly violations?: string[];

  constructor(params: {
    message: string;
    httpStatus?: number;
    code?: string;
    violations?: string[];
  }) {
    super(params.message);
    this.name = 'MeteredExecutionError';
    this.httpStatus = params.httpStatus ?? 502;
    this.code = params.code ?? 'GENERATION_FAILED';
    this.publicMessage = params.message;
    this.violations = params.violations;
  }
}

export function isMeteredExecutionError(err: unknown): err is MeteredExecutionError {
  return err instanceof MeteredExecutionError;
}

export {
  RefundAbuseLimitError,
  isRefundAbuseLimitError,
  resetRefundAbuseGuardForTests,
  EmailVerificationRequiredError,
  isEmailVerificationRequiredError,
};

export function sendBillingGuardError(
  res: Response,
  err: unknown,
  uiLanguage?: UiLanguage | string
): boolean {
  const lang = uiLanguage ?? getRequestUiLanguage(res.req);

  if (isInsufficientCreditsError(err)) {
    const body = err.toResponseBody();
    const localized = localizeServerError(
      'INSUFFICIENT_CREDITS',
      lang,
      `Insufficient credits (${body.remainingCredits} remaining, ${body.requiredCredits} required). Upgrade or add a credit pack to continue.`,
      {
        required: body.requiredCredits,
        remaining: body.remainingCredits,
        actionKey: body.actionKey,
      }
    );
    res.status(402).json({
      ...body,
      ...localized,
    });
    return true;
  }
  if (isEmailVerificationRequiredError(err)) {
    const body = err.toResponseBody();
    const localized = localizeServerError(
      'EMAIL_VERIFICATION_REQUIRED',
      lang,
      body.message || 'Please verify your email address before using free credits.'
    );
    res.status(403).json({
      ...body,
      ...localized,
      message: localized.error,
    });
    return true;
  }
  if (isPlanUpgradeRequiredError(err)) {
    const body = err.toResponseBody();
    const planLabel = body.requiredPlan.charAt(0).toUpperCase() + body.requiredPlan.slice(1);
    const localized = localizeServerError(
      'PLAN_UPGRADE_REQUIRED',
      lang,
      body.message || `Upgrade to ${planLabel} to use this feature.`,
      { requiredPlan: planLabel, feature: body.feature }
    );
    const finalMessage = lang === 'en' && body.message ? body.message : localized.error;
    res.status(403).json({
      ...body,
      ...localized,
      error: finalMessage,
      message: finalMessage,
    });
    return true;
  }
  if (isRefundAbuseLimitError(err)) {
    const body = err.toResponseBody();
    const waitSec = body.retryAfterSec;
    const waitLabel =
      waitSec >= 3600
        ? `${Math.ceil(waitSec / 3600)}h`
        : waitSec >= 60
          ? `${Math.ceil(waitSec / 60)}m`
          : `${waitSec}s`;
    const localized = localizeServerError(
      'TOO_MANY_FAILED_ATTEMPTS',
      lang,
      `Too many failed attempts in a short window. Please wait ${waitLabel} before trying again.`,
      { wait: waitLabel, retryAfterSec: waitSec }
    );
    res.setHeader('Retry-After', String(body.retryAfterSec));
    res.status(429).json({
      ...body,
      ...localized,
    });
    return true;
  }
  if (isMeteredExecutionError(err)) {
    const refundNotice = localizeServerError(
      'NO_CREDITS_CHARGED',
      lang,
      'No credits were charged.'
    ).error;
    res.status(err.httpStatus).json({
      ok: false,
      code: err.code,
      error: err.publicMessage,
      ...(err.violations && err.violations.length > 0 ? { violations: err.violations } : {}),
      refunded: true,
      refundNotice,
    });
    return true;
  }
  return false;
}

export interface ZeroCreditLedgerInput {
  userId: string;
  actionKey: string;
  modelId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  scrapecreatorsCalls?: number;
  estimatedUsdCost?: number;
  metadata?: Record<string, unknown>;
  now?: Date;
}

export interface ReserveCreditsResult {
  ok: true;
  duplicate: boolean;
  ledgerId: string;
  monthlyDelta: number;
  topupDelta: number;
  creditsDelta: number;
  ownerBypass: boolean;
  wallet: CreditWalletSnapshot;
}

export interface ApplySubscriptionStateInput {
  userId: string;
  planTier: PlanTier;
  billingInterval: BillingInterval;
  subscriptionStatus: SubscriptionStatus;
  monthlyCreditCap: number;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: Date | string | null;
  nextCreditResetAt?: Date | string | null;
  resetMonthlyCredits?: boolean;
  zeroMonthlyCredits?: boolean;
  idempotencyKey?: string | null;
  actionKey?: string;
  metadata?: Record<string, unknown>;
  now?: Date;
}

export interface GrantTopupCreditsInput {
  userId: string;
  credits: number;
  idempotencyKey: string;
  stripeCustomerId?: string | null;
  metadata?: Record<string, unknown>;
  now?: Date;
}

export interface CreditStore {
  getOrCreateWallet(params: {
    userId: string;
    ownerUnlimited?: boolean;
    now?: Date;
    resolveInitialStarterCredits?: () => number;
  }): Promise<CreditWalletSnapshot>;
  listRecentLedgerEvents(userId: string, limit?: number): Promise<CreditLedgerEventRecord[]>;
  reserveCredits(params: {
    userId: string;
    actionKey: string;
    requiredCredits: number;
    idempotencyKey?: string | null;
    ownerUnlimited?: boolean;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<ReserveCreditsResult>;
  settleCredits(params: {
    ledgerId: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<CreditLedgerEventRecord | null>;
  refundCredits(params: {
    ledgerId: string;
    reason?: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }>;
  claimStripeWebhookEvent(params: {
    eventId: string;
    eventType: string;
    status?: string;
  }): Promise<boolean>;
  markStripeWebhookEventStatus(eventId: string, status: string): Promise<void>;
  releaseStripeWebhookEventClaim(eventId: string): Promise<void>;
  grantTopupCredits(params: GrantTopupCreditsInput): Promise<{
    duplicate: boolean;
    wallet: CreditWalletSnapshot;
  }>;
  applySubscriptionState(params: ApplySubscriptionStateInput): Promise<CreditWalletSnapshot>;
  linkStripeCustomer(userId: string, stripeCustomerId: string): Promise<CreditWalletSnapshot>;
  findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null>;
  findUserIdByStripeSubscriptionId(stripeSubscriptionId: string): Promise<string | null>;
  recordZeroCreditLedgerEvent(params: ZeroCreditLedgerInput): Promise<CreditLedgerEventRecord>;
  listAllWallets(): Promise<CreditWalletSnapshot[]>;
  listLedgerEventsSince(sinceIso: string): Promise<CreditLedgerEventRecord[]>;
  hasRecentPaidBreakdownForReel(params: HasRecentPaidBreakdownInput): Promise<boolean>;
}

export const BREAKDOWN_CREDIT_OFFSET_AMOUNT = 2;
export const BREAKDOWN_CREDIT_WINDOW_DAYS = 7;

export interface HasRecentPaidBreakdownInput {
  userId: string;
  shortcode: string;
  windowDays?: number;
}

function ledgerEventMatchesBreakdownShortcode(
  metadata: Record<string, unknown> | null | undefined,
  normalizedShortcode: string
): boolean {
  if (!metadata || !normalizedShortcode) return false;
  const candidates = [
    metadata.shortcode,
    metadata.reelShortcode,
    metadata.reelId,
    metadata.referenceReelId,
  ];
  return candidates.some(
    (c) => typeof c === 'string' && c.trim().toLowerCase() === normalizedShortcode
  );
}

/**
 * Adds 1 calendar month in UTC while clamping end-of-month days cleanly (e.g. Jan 31 -> Feb 28/29).
 */
export function addOneCalendarMonthUtc(baseDate: Date): Date {
  const year = baseDate.getUTCFullYear();
  const month = baseDate.getUTCMonth();
  const day = baseDate.getUTCDate();
  const hours = baseDate.getUTCHours();
  const minutes = baseDate.getUTCMinutes();
  const seconds = baseDate.getUTCSeconds();
  const ms = baseDate.getUTCMilliseconds();

  const targetMonthIndex = month + 1;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return new Date(Date.UTC(targetYear, normalizedMonth, clampedDay, hours, minutes, seconds, ms));
}

export function computeNextMonthlyResetDate(
  fromDate: Date,
  currentPeriodEnd: Date | null
): Date {
  const plusOneMonth = addOneCalendarMonthUtc(fromDate);
  if (currentPeriodEnd && plusOneMonth.getTime() > currentPeriodEnd.getTime()) {
    return new Date(currentPeriodEnd.getTime());
  }
  return plusOneMonth;
}

export function parseOwnerUnlimitedEmails(
  env: Record<string, string | undefined> = process.env
): Set<string> {
  const raw = String(env.OWNER_UNLIMITED_EMAILS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isOwnerUnlimitedEmail(
  email: string | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  const clean = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!clean) return false;
  return parseOwnerUnlimitedEmails(env).has(clean);
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  if (typeof val === 'string') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function toDateOrNull(val: Date | string | null | undefined): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizePlanTier(raw: unknown): PlanTier {
  if (raw === 'starter' || raw === 'pro' || raw === 'studio' || raw === 'free') return raw;
  return 'free';
}

function normalizeBillingInterval(raw: unknown): BillingInterval {
  if (raw === 'monthly' || raw === 'yearly' || raw === 'none') return raw;
  return 'none';
}

function normalizeSubscriptionStatus(raw: unknown): SubscriptionStatus {
  if (
    raw === 'active' ||
    raw === 'trialing' ||
    raw === 'past_due' ||
    raw === 'canceled' ||
    raw === 'none'
  ) {
    return raw;
  }
  return 'none';
}

function mapWalletRow(row: Record<string, unknown>): CreditWalletSnapshot {
  const planTier = normalizePlanTier(row.plan_tier);
  const monthlyCredits = Math.max(0, Number(row.monthly_credits ?? 0) || 0);
  const topupCredits = Math.max(0, Number(row.topup_credits ?? 0) || 0);
  return {
    userId: String(row.user_id || ''),
    planTier,
    billingInterval: normalizeBillingInterval(row.billing_interval),
    subscriptionStatus: normalizeSubscriptionStatus(row.subscription_status),
    stripeCustomerId: typeof row.stripe_customer_id === 'string' && row.stripe_customer_id ? row.stripe_customer_id : null,
    stripeSubscriptionId:
      typeof row.stripe_subscription_id === 'string' && row.stripe_subscription_id
        ? row.stripe_subscription_id
        : null,
    monthlyCredits,
    monthlyCreditCap: Math.max(0, Number(row.monthly_credit_cap ?? 0) || 0),
    topupCredits,
    totalCredits: monthlyCredits + topupCredits,
    currentPeriodEnd: toIsoOrNull(row.current_period_end),
    nextCreditResetAt: toIsoOrNull(row.next_credit_reset_at),
    isUnlimitedOwner: Boolean(row.is_unlimited_owner),
    brainMaxToolSteps: getBrainMaxToolSteps(planTier),
    updatedAt: toIsoOrNull(row.updated_at) || new Date().toISOString(),
  };
}

function mapLedgerRow(row: Record<string, unknown>): CreditLedgerEventRecord {
  const rawStatus = String(row.status || 'settled');
  const status: CreditLedgerStatus =
    rawStatus === 'reserved' || rawStatus === 'settled' || rawStatus === 'refunded' || rawStatus === 'grant'
      ? rawStatus
      : 'settled';
  return {
    id: String(row.id || ''),
    userId: String(row.user_id || ''),
    actionKey: String(row.action_key || ''),
    status,
    creditsDelta: Number(row.credits_delta ?? 0) || 0,
    monthlyDelta: Number(row.monthly_delta ?? 0) || 0,
    topupDelta: Number(row.topup_delta ?? 0) || 0,
    idempotencyKey: typeof row.idempotency_key === 'string' ? row.idempotency_key : null,
    modelId: typeof row.model_id === 'string' ? row.model_id : null,
    inputTokens: Number(row.input_tokens ?? 0) || 0,
    outputTokens: Number(row.output_tokens ?? 0) || 0,
    cachedTokens: Number(row.cached_tokens ?? 0) || 0,
    scrapecreatorsCalls: Number(row.scrapecreators_calls ?? 0) || 0,
    estimatedUsdCost: Number(row.estimated_usd_cost ?? 0) || 0,
    metadataJson:
      row.metadata_json && typeof row.metadata_json === 'object'
        ? (row.metadata_json as Record<string, unknown>)
        : {},
    createdAt: toIsoOrNull(row.created_at) || new Date().toISOString(),
  };
}

// ============================================================================
// 1. In-Memory Atomic CreditStore (Per-User Serialized Lock — Unit Tests & Dev)
// ============================================================================

export class InMemoryCreditStore implements CreditStore {
  private readonly wallets = new Map<string, CreditWalletSnapshot>();
  private readonly ledgerById = new Map<string, CreditLedgerEventRecord>();
  private readonly ledgerByIdempotencyKey = new Map<string, string>();
  private readonly webhookEvents = new Map<string, { eventType: string; status: string; processedAt: string }>();
  private readonly userLocks = new Map<string, Promise<unknown>>();

  private withUserLock<T>(userId: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.userLocks.get(userId) || Promise.resolve();
    const next = prev.then(() => fn(), () => fn());
    const cleanup = next.then(
      () => {
        if (this.userLocks.get(userId) === cleanup) this.userLocks.delete(userId);
      },
      () => {
        if (this.userLocks.get(userId) === cleanup) this.userLocks.delete(userId);
      }
    );
    this.userLocks.set(userId, cleanup);
    return next;
  }

  private ensureAndMaybeLazyResetLocked(
    userId: string,
    ownerUnlimited: boolean,
    now: Date,
    resolveInitialStarterCredits?: () => number
  ): CreditWalletSnapshot {
    let wallet = this.wallets.get(userId);
    if (!wallet) {
      const initialStarterCredits = resolveInitialStarterCredits
        ? Math.max(0, Math.floor(resolveInitialStarterCredits()))
        : FREE_STARTER_LIFETIME_CREDITS;
      wallet = {
        userId,
        planTier: 'free',
        billingInterval: 'none',
        subscriptionStatus: 'none',
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        monthlyCredits: 0,
        monthlyCreditCap: 0,
        topupCredits: initialStarterCredits,
        totalCredits: initialStarterCredits,
        currentPeriodEnd: null,
        nextCreditResetAt: null,
        isUnlimitedOwner: ownerUnlimited,
        brainMaxToolSteps: getBrainMaxToolSteps('free'),
        updatedAt: now.toISOString(),
      };
      this.wallets.set(userId, wallet);
    } else if (ownerUnlimited && !wallet.isUnlimitedOwner) {
      wallet = {
        ...wallet,
        isUnlimitedOwner: true,
        updatedAt: now.toISOString(),
      };
      this.wallets.set(userId, wallet);
    }

    // Lazy monthly reset for active subscriptions (especially yearly plans)
    const nextResetDate = toDateOrNull(wallet.nextCreditResetAt);
    const periodEndDate = toDateOrNull(wallet.currentPeriodEnd);
    if (
      wallet.subscriptionStatus === 'active' &&
      wallet.monthlyCreditCap > 0 &&
      nextResetDate &&
      nextResetDate.getTime() <= now.getTime() &&
      (!periodEndDate || now.getTime() < periodEndDate.getTime())
    ) {
      let advancedReset = new Date(nextResetDate.getTime());
      while (advancedReset.getTime() <= now.getTime()) {
        advancedReset = addOneCalendarMonthUtc(advancedReset);
        if (periodEndDate && advancedReset.getTime() >= periodEndDate.getTime()) {
          advancedReset = new Date(periodEndDate.getTime());
          break;
        }
      }

      const prevMonthly = wallet.monthlyCredits;
      const resetDelta = Math.max(wallet.monthlyCreditCap - prevMonthly, 0);
      const resetKey = `lazy_monthly_reset:${userId}:${advancedReset.toISOString()}`;

      wallet = {
        ...wallet,
        monthlyCredits: wallet.monthlyCreditCap,
        totalCredits: wallet.monthlyCreditCap + wallet.topupCredits,
        nextCreditResetAt: advancedReset.toISOString(),
        updatedAt: now.toISOString(),
      };
      this.wallets.set(userId, wallet);

      if (!this.ledgerByIdempotencyKey.has(resetKey)) {
        const id = crypto.randomUUID();
        const event: CreditLedgerEventRecord = {
          id,
          userId,
          actionKey: 'monthly_credit_reset',
          status: 'grant',
          creditsDelta: resetDelta,
          monthlyDelta: resetDelta,
          topupDelta: 0,
          idempotencyKey: resetKey,
          modelId: null,
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          scrapecreatorsCalls: 0,
          estimatedUsdCost: 0,
          metadataJson: {
            reason: 'lazy_monthly_reset',
            previousMonthlyCredits: prevMonthly,
            monthlyCreditCap: wallet.monthlyCreditCap,
            nextCreditResetAt: wallet.nextCreditResetAt,
          },
          createdAt: now.toISOString(),
        };
        this.ledgerById.set(id, event);
        this.ledgerByIdempotencyKey.set(resetKey, id);
      }
    }

    return { ...wallet };
  }

  async getOrCreateWallet(params: {
    userId: string;
    ownerUnlimited?: boolean;
    now?: Date;
    resolveInitialStarterCredits?: () => number;
  }): Promise<CreditWalletSnapshot> {
    return this.withUserLock(params.userId, () =>
      this.ensureAndMaybeLazyResetLocked(
        params.userId,
        Boolean(params.ownerUnlimited),
        params.now ?? new Date(),
        params.resolveInitialStarterCredits
      )
    );
  }

  async listRecentLedgerEvents(userId: string, limit = 25): Promise<CreditLedgerEventRecord[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    return Array.from(this.ledgerById.values())
      .filter((entry) => entry.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, safeLimit)
      .map((entry) => ({ ...entry, metadataJson: { ...entry.metadataJson } }));
  }

  async reserveCredits(params: {
    userId: string;
    actionKey: string;
    requiredCredits: number;
    idempotencyKey?: string | null;
    ownerUnlimited?: boolean;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<ReserveCreditsResult> {
    const now = params.now ?? new Date();
    const required = Math.max(0, Math.floor(params.requiredCredits));

    return this.withUserLock(params.userId, () => {
      const wallet = this.ensureAndMaybeLazyResetLocked(
        params.userId,
        Boolean(params.ownerUnlimited),
        now
      );

      const cleanIdem = params.idempotencyKey?.trim() || null;
      if (cleanIdem && this.ledgerByIdempotencyKey.has(cleanIdem)) {
        const existingId = this.ledgerByIdempotencyKey.get(cleanIdem)!;
        const existing = this.ledgerById.get(existingId)!;
        return {
          ok: true as const,
          duplicate: true,
          ledgerId: existing.id,
          monthlyDelta: existing.monthlyDelta,
          topupDelta: existing.topupDelta,
          creditsDelta: existing.creditsDelta,
          ownerBypass: Boolean(wallet.isUnlimitedOwner || params.ownerUnlimited),
          wallet,
        };
      }

      const ownerBypass = Boolean(wallet.isUnlimitedOwner || params.ownerUnlimited);
      if (ownerBypass) {
        const id = crypto.randomUUID();
        const entry: CreditLedgerEventRecord = {
          id,
          userId: params.userId,
          actionKey: params.actionKey,
          status: 'reserved',
          creditsDelta: 0,
          monthlyDelta: 0,
          topupDelta: 0,
          idempotencyKey: cleanIdem,
          modelId: null,
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          scrapecreatorsCalls: 0,
          estimatedUsdCost: 0,
          metadataJson: {
            ...(params.metadata || {}),
            ownerBypass: true,
            nominalCredits: required,
          },
          createdAt: now.toISOString(),
        };
        this.ledgerById.set(id, entry);
        if (cleanIdem) this.ledgerByIdempotencyKey.set(cleanIdem, id);

        return {
          ok: true as const,
          duplicate: false,
          ledgerId: id,
          monthlyDelta: 0,
          topupDelta: 0,
          creditsDelta: 0,
          ownerBypass: true,
          wallet,
        };
      }

      const totalAvailable = wallet.monthlyCredits + wallet.topupCredits;
      if (totalAvailable < required) {
        throw new InsufficientCreditsError({
          code: 'INSUFFICIENT_CREDITS',
          actionKey: params.actionKey,
          requiredCredits: required,
          remainingCredits: totalAvailable,
          planTier: wallet.planTier,
          nextResetAt: wallet.nextCreditResetAt,
        });
      }

      // Two-bucket drain order: monthly_credits FIRST, topup_credits SECOND
      const monthlyDrain = Math.min(wallet.monthlyCredits, required);
      const topupDrain = required - monthlyDrain;

      const updatedWallet: CreditWalletSnapshot = {
        ...wallet,
        monthlyCredits: wallet.monthlyCredits - monthlyDrain,
        topupCredits: wallet.topupCredits - topupDrain,
        totalCredits: wallet.monthlyCredits - monthlyDrain + (wallet.topupCredits - topupDrain),
        updatedAt: now.toISOString(),
      };
      this.wallets.set(params.userId, updatedWallet);

      const id = crypto.randomUUID();
      const entry: CreditLedgerEventRecord = {
        id,
        userId: params.userId,
        actionKey: params.actionKey,
        status: 'reserved',
        creditsDelta: -required,
        monthlyDelta: -monthlyDrain,
        topupDelta: -topupDrain,
        idempotencyKey: cleanIdem,
        modelId: null,
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        scrapecreatorsCalls: 0,
        estimatedUsdCost: 0,
        metadataJson: { ...(params.metadata || {}) },
        createdAt: now.toISOString(),
      };
      this.ledgerById.set(id, entry);
      if (cleanIdem) this.ledgerByIdempotencyKey.set(cleanIdem, id);

      return {
        ok: true as const,
        duplicate: false,
        ledgerId: id,
        monthlyDelta: entry.monthlyDelta,
        topupDelta: entry.topupDelta,
        creditsDelta: entry.creditsDelta,
        ownerBypass: false,
        wallet: { ...updatedWallet },
      };
    });
  }

  async settleCredits(params: {
    ledgerId: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<CreditLedgerEventRecord | null> {
    const existing = this.ledgerById.get(params.ledgerId);
    if (!existing) return null;
    if (existing.status === 'refunded') return { ...existing };

    const t = params.telemetry || {};
    const updated: CreditLedgerEventRecord = {
      ...existing,
      status: 'settled',
      modelId: t.modelId !== undefined ? t.modelId : existing.modelId,
      inputTokens: t.inputTokens !== undefined ? Math.max(0, Math.floor(t.inputTokens)) : existing.inputTokens,
      outputTokens: t.outputTokens !== undefined ? Math.max(0, Math.floor(t.outputTokens)) : existing.outputTokens,
      cachedTokens: t.cachedTokens !== undefined ? Math.max(0, Math.floor(t.cachedTokens)) : existing.cachedTokens,
      scrapecreatorsCalls:
        t.scrapecreatorsCalls !== undefined
          ? Math.max(0, Math.floor(t.scrapecreatorsCalls))
          : existing.scrapecreatorsCalls,
      estimatedUsdCost:
        t.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
          ? Math.max(0, t.estimatedUsdCost)
          : existing.estimatedUsdCost,
      metadataJson: t.metadata ? { ...existing.metadataJson, ...t.metadata } : existing.metadataJson,
    };
    this.ledgerById.set(params.ledgerId, updated);
    return { ...updated };
  }

  async refundCredits(params: {
    ledgerId: string;
    reason?: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }> {
    const existing = this.ledgerById.get(params.ledgerId);
    if (!existing) {
      return { ok: false, alreadyRefunded: false, wallet: null };
    }

    return this.withUserLock(existing.userId, () => {
      const latest = this.ledgerById.get(params.ledgerId);
      if (!latest) return { ok: false, alreadyRefunded: false, wallet: null };

      const wallet = this.wallets.get(latest.userId) || null;
      if (latest.status === 'refunded') {
        return { ok: true, alreadyRefunded: true, wallet: wallet ? { ...wallet } : null };
      }

      const monthlyRefund = Math.abs(Math.min(latest.monthlyDelta, 0));
      const topupRefund = Math.abs(Math.min(latest.topupDelta, 0));

      let updatedWallet = wallet;
      if (updatedWallet) {
        const nextMonthly = updatedWallet.monthlyCredits + monthlyRefund;
        const nextTopup = updatedWallet.topupCredits + topupRefund;
        updatedWallet = {
          ...updatedWallet,
          monthlyCredits: nextMonthly,
          topupCredits: nextTopup,
          totalCredits: nextMonthly + nextTopup,
          updatedAt: new Date().toISOString(),
        };
        this.wallets.set(latest.userId, updatedWallet);
      }

      const t = params.telemetry || {};
      const updatedLedger: CreditLedgerEventRecord = {
        ...latest,
        status: 'refunded',
        modelId: t.modelId !== undefined ? t.modelId : latest.modelId,
        inputTokens:
          t.inputTokens !== undefined ? Math.max(0, Math.floor(t.inputTokens)) : latest.inputTokens,
        outputTokens:
          t.outputTokens !== undefined ? Math.max(0, Math.floor(t.outputTokens)) : latest.outputTokens,
        cachedTokens:
          t.cachedTokens !== undefined ? Math.max(0, Math.floor(t.cachedTokens)) : latest.cachedTokens,
        scrapecreatorsCalls:
          t.scrapecreatorsCalls !== undefined
            ? Math.max(0, Math.floor(t.scrapecreatorsCalls))
            : latest.scrapecreatorsCalls,
        estimatedUsdCost:
          t.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
            ? Math.max(0, t.estimatedUsdCost)
            : latest.estimatedUsdCost,
        metadataJson: {
          ...latest.metadataJson,
          ...(t.metadata || {}),
          refundReason: params.reason || 'executor_error',
        },
      };
      this.ledgerById.set(params.ledgerId, updatedLedger);

      return {
        ok: true,
        alreadyRefunded: false,
        wallet: updatedWallet ? { ...updatedWallet } : null,
      };
    });
  }

  async claimStripeWebhookEvent(params: {
    eventId: string;
    eventType: string;
    status?: string;
  }): Promise<boolean> {
    if (this.webhookEvents.has(params.eventId)) {
      return false;
    }
    this.webhookEvents.set(params.eventId, {
      eventType: params.eventType,
      status: params.status || 'processing',
      processedAt: new Date().toISOString(),
    });
    return true;
  }

  async markStripeWebhookEventStatus(eventId: string, status: string): Promise<void> {
    const existing = this.webhookEvents.get(eventId);
    if (existing) {
      this.webhookEvents.set(eventId, {
        ...existing,
        status,
        processedAt: new Date().toISOString(),
      });
    }
  }

  async releaseStripeWebhookEventClaim(eventId: string): Promise<void> {
    this.webhookEvents.delete(eventId);
  }

  async grantTopupCredits(params: GrantTopupCreditsInput): Promise<{
    duplicate: boolean;
    wallet: CreditWalletSnapshot;
  }> {
    const now = params.now ?? new Date();
    const credits = Math.max(0, Math.floor(params.credits));
    const cleanIdem = params.idempotencyKey.trim();

    return this.withUserLock(params.userId, () => {
      const wallet = this.ensureAndMaybeLazyResetLocked(params.userId, false, now);

      if (cleanIdem && this.ledgerByIdempotencyKey.has(cleanIdem)) {
        return { duplicate: true, wallet };
      }

      const nextTopup = wallet.topupCredits + credits;
      const updatedWallet: CreditWalletSnapshot = {
        ...wallet,
        topupCredits: nextTopup,
        totalCredits: wallet.monthlyCredits + nextTopup,
        stripeCustomerId: params.stripeCustomerId ?? wallet.stripeCustomerId,
        updatedAt: now.toISOString(),
      };
      this.wallets.set(params.userId, updatedWallet);

      const id = crypto.randomUUID();
      const entry: CreditLedgerEventRecord = {
        id,
        userId: params.userId,
        actionKey: 'stripe_topup_grant',
        status: 'grant',
        creditsDelta: credits,
        monthlyDelta: 0,
        topupDelta: credits,
        idempotencyKey: cleanIdem || null,
        modelId: null,
        inputTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        scrapecreatorsCalls: 0,
        estimatedUsdCost: 0,
        metadataJson: { ...(params.metadata || {}) },
        createdAt: now.toISOString(),
      };
      this.ledgerById.set(id, entry);
      if (cleanIdem) this.ledgerByIdempotencyKey.set(cleanIdem, id);

      return { duplicate: false, wallet: { ...updatedWallet } };
    });
  }

  async applySubscriptionState(params: ApplySubscriptionStateInput): Promise<CreditWalletSnapshot> {
    const now = params.now ?? new Date();
    return this.withUserLock(params.userId, () => {
      const wallet = this.ensureAndMaybeLazyResetLocked(params.userId, false, now);
      const cleanIdem = params.idempotencyKey?.trim() || null;
      if (cleanIdem && this.ledgerByIdempotencyKey.has(cleanIdem)) {
        return { ...wallet };
      }

      const nextCap = Math.max(0, Math.floor(params.monthlyCreditCap));

      let nextMonthly: number;
      if (params.zeroMonthlyCredits) {
        nextMonthly = 0;
      } else if (params.resetMonthlyCredits) {
        nextMonthly = nextCap;
      } else if (nextCap > wallet.monthlyCreditCap && params.subscriptionStatus === 'active') {
        nextMonthly = wallet.monthlyCredits + (nextCap - wallet.monthlyCreditCap);
      } else {
        nextMonthly = Math.min(wallet.monthlyCredits, nextCap);
      }

      const delta = nextMonthly - wallet.monthlyCredits;
      const nextPeriodEnd = toIsoOrNull(params.currentPeriodEnd);
      const nextReset = toIsoOrNull(params.nextCreditResetAt);

      const updatedWallet: CreditWalletSnapshot = {
        ...wallet,
        planTier: params.planTier,
        billingInterval: params.billingInterval,
        subscriptionStatus: params.subscriptionStatus,
        monthlyCreditCap: nextCap,
        monthlyCredits: Math.max(0, nextMonthly),
        totalCredits: Math.max(0, nextMonthly) + wallet.topupCredits,
        stripeCustomerId: params.stripeCustomerId ?? wallet.stripeCustomerId,
        stripeSubscriptionId:
          params.subscriptionStatus === 'canceled' && params.planTier === 'free'
            ? null
            : (params.stripeSubscriptionId ?? wallet.stripeSubscriptionId),
        currentPeriodEnd: nextPeriodEnd,
        nextCreditResetAt: nextReset,
        brainMaxToolSteps: getBrainMaxToolSteps(params.planTier),
        updatedAt: now.toISOString(),
      };
      this.wallets.set(params.userId, updatedWallet);

      if (cleanIdem && !this.ledgerByIdempotencyKey.has(cleanIdem)) {
        const id = crypto.randomUUID();
        const entry: CreditLedgerEventRecord = {
          id,
          userId: params.userId,
          actionKey: params.actionKey || 'subscription_sync',
          status: 'grant',
          creditsDelta: delta,
          monthlyDelta: delta,
          topupDelta: 0,
          idempotencyKey: cleanIdem,
          modelId: null,
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          scrapecreatorsCalls: 0,
          estimatedUsdCost: 0,
          metadataJson: { ...(params.metadata || {}) },
          createdAt: now.toISOString(),
        };
        this.ledgerById.set(id, entry);
        this.ledgerByIdempotencyKey.set(cleanIdem, id);
      }

      return { ...updatedWallet };
    });
  }

  async linkStripeCustomer(userId: string, stripeCustomerId: string): Promise<CreditWalletSnapshot> {
    return this.withUserLock(userId, () => {
      const wallet = this.ensureAndMaybeLazyResetLocked(userId, false, new Date());
      const updated: CreditWalletSnapshot = {
        ...wallet,
        stripeCustomerId,
        updatedAt: new Date().toISOString(),
      };
      this.wallets.set(userId, updated);
      return { ...updated };
    });
  }

  async findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null> {
    for (const wallet of this.wallets.values()) {
      if (wallet.stripeCustomerId === stripeCustomerId) return wallet.userId;
    }
    return null;
  }

  async findUserIdByStripeSubscriptionId(stripeSubscriptionId: string): Promise<string | null> {
    for (const wallet of this.wallets.values()) {
      if (wallet.stripeSubscriptionId === stripeSubscriptionId) return wallet.userId;
    }
    return null;
  }

  async recordZeroCreditLedgerEvent(params: ZeroCreditLedgerInput): Promise<CreditLedgerEventRecord> {
    const now = params.now ?? new Date();
    const id = crypto.randomUUID();
    const entry: CreditLedgerEventRecord = {
      id,
      userId: params.userId,
      actionKey: params.actionKey,
      status: 'settled',
      creditsDelta: 0,
      monthlyDelta: 0,
      topupDelta: 0,
      idempotencyKey: null,
      modelId: params.modelId ?? null,
      inputTokens: Math.max(0, Math.floor(params.inputTokens ?? 0)),
      outputTokens: Math.max(0, Math.floor(params.outputTokens ?? 0)),
      cachedTokens: Math.max(0, Math.floor(params.cachedTokens ?? 0)),
      scrapecreatorsCalls: Math.max(0, Math.floor(params.scrapecreatorsCalls ?? 0)),
      estimatedUsdCost:
        params.estimatedUsdCost !== undefined && Number.isFinite(params.estimatedUsdCost)
          ? Math.max(0, params.estimatedUsdCost)
          : 0,
      metadataJson: { ...(params.metadata || {}) },
      createdAt: now.toISOString(),
    };
    this.ledgerById.set(id, entry);
    return { ...entry };
  }

  async listAllWallets(): Promise<CreditWalletSnapshot[]> {
    return Array.from(this.wallets.values()).map((w) => ({ ...w }));
  }

  async listLedgerEventsSince(sinceIso: string): Promise<CreditLedgerEventRecord[]> {
    const cutoffMs = new Date(sinceIso).getTime();
    return Array.from(this.ledgerById.values())
      .filter((e) => new Date(e.createdAt).getTime() >= cutoffMs)
      .map((e) => ({ ...e, metadataJson: { ...e.metadataJson } }));
  }

  async hasRecentPaidBreakdownForReel(params: HasRecentPaidBreakdownInput): Promise<boolean> {
    const normalizedShortcode = String(params.shortcode || '').trim().toLowerCase();
    if (!params.userId || !normalizedShortcode) return false;
    const windowDays = Math.max(1, params.windowDays ?? BREAKDOWN_CREDIT_WINDOW_DAYS);
    const cutoffMs = Date.now() - windowDays * 24 * 60 * 60 * 1000;
    for (const entry of this.ledgerById.values()) {
      if (entry.userId !== params.userId) continue;
      if (entry.actionKey !== 'reel_deep_analyze') continue;
      if (entry.status !== 'settled') continue;
      if (entry.creditsDelta >= 0) continue;
      if (new Date(entry.createdAt).getTime() < cutoffMs) continue;
      if (ledgerEventMatchesBreakdownShortcode(entry.metadataJson, normalizedShortcode)) {
        return true;
      }
    }
    return false;
  }
}

// ============================================================================
// 2. Direct PostgreSQL Pool CreditStore (`FOR UPDATE` SQL Transactions)
// ============================================================================

class PostgresPoolCreditStore implements CreditStore {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  private async runInTx<T>(fn: (client: { query: Pool['query'] }) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client as unknown as { query: Pool['query'] });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  private async lockAndMaybeLazyReset(
    client: { query: Pool['query'] },
    userId: string,
    ownerUnlimited: boolean,
    now: Date,
    resolveInitialStarterCredits?: () => number
  ): Promise<CreditWalletSnapshot> {
    let initialStarterCredits = FREE_STARTER_LIFETIME_CREDITS;
    if (resolveInitialStarterCredits) {
      const existingCheck = await client.query(
        `SELECT 1 FROM public.user_credit_wallets WHERE user_id = $1`,
        [userId]
      );
      if (existingCheck.rows.length === 0) {
        initialStarterCredits = Math.max(0, Math.floor(resolveInitialStarterCredits()));
      }
    }

    await client.query(
      `INSERT INTO public.user_credit_wallets (user_id, topup_credits, is_unlimited_owner, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId, initialStarterCredits, ownerUnlimited, now]
    );

    const lockedRes = await client.query(
      `SELECT * FROM public.user_credit_wallets WHERE user_id = $1 FOR UPDATE`,
      [userId]
    );
    let wallet = mapWalletRow(lockedRes.rows[0] as Record<string, unknown>);

    if (ownerUnlimited && !wallet.isUnlimitedOwner) {
      const updatedRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET is_unlimited_owner = TRUE, updated_at = $2
         WHERE user_id = $1
         RETURNING *`,
        [userId, now]
      );
      wallet = mapWalletRow(updatedRes.rows[0] as Record<string, unknown>);
    }

    const nextResetDate = toDateOrNull(wallet.nextCreditResetAt);
    const periodEndDate = toDateOrNull(wallet.currentPeriodEnd);

    if (
      wallet.subscriptionStatus === 'active' &&
      wallet.monthlyCreditCap > 0 &&
      nextResetDate &&
      nextResetDate.getTime() <= now.getTime() &&
      (!periodEndDate || now.getTime() < periodEndDate.getTime())
    ) {
      let advancedReset = new Date(nextResetDate.getTime());
      while (advancedReset.getTime() <= now.getTime()) {
        advancedReset = addOneCalendarMonthUtc(advancedReset);
        if (periodEndDate && advancedReset.getTime() >= periodEndDate.getTime()) {
          advancedReset = new Date(periodEndDate.getTime());
          break;
        }
      }

      const prevMonthly = wallet.monthlyCredits;
      const resetDelta = Math.max(wallet.monthlyCreditCap - prevMonthly, 0);
      const resetKey = `lazy_monthly_reset:${userId}:${advancedReset.toISOString()}`;

      const refillRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET monthly_credits = $2,
             next_credit_reset_at = $3,
             updated_at = $4
         WHERE user_id = $1
         RETURNING *`,
        [userId, wallet.monthlyCreditCap, advancedReset, now]
      );
      wallet = mapWalletRow(refillRes.rows[0] as Record<string, unknown>);

      await client.query(
        `INSERT INTO public.credit_ledger_events (
           user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
           idempotency_key, metadata_json, created_at
         )
         VALUES ($1, 'monthly_credit_reset', 'grant', $2, $2, 0, $3, $4::jsonb, $5)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          userId,
          resetDelta,
          resetKey,
          JSON.stringify({
            reason: 'lazy_monthly_reset',
            previousMonthlyCredits: prevMonthly,
            monthlyCreditCap: wallet.monthlyCreditCap,
            nextCreditResetAt: wallet.nextCreditResetAt,
          }),
          now,
        ]
      );
    }

    return wallet;
  }

  async getOrCreateWallet(params: {
    userId: string;
    ownerUnlimited?: boolean;
    now?: Date;
    resolveInitialStarterCredits?: () => number;
  }): Promise<CreditWalletSnapshot> {
    return this.runInTx((client) =>
      this.lockAndMaybeLazyReset(
        client,
        params.userId,
        Boolean(params.ownerUnlimited),
        params.now ?? new Date(),
        params.resolveInitialStarterCredits
      )
    );
  }

  async listRecentLedgerEvents(userId: string, limit = 25): Promise<CreditLedgerEventRecord[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const res = await this.pool.query(
      `SELECT * FROM public.credit_ledger_events
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [userId, safeLimit]
    );
    return res.rows.map((r) => mapLedgerRow(r as Record<string, unknown>));
  }

  async reserveCredits(params: {
    userId: string;
    actionKey: string;
    requiredCredits: number;
    idempotencyKey?: string | null;
    ownerUnlimited?: boolean;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<ReserveCreditsResult> {
    const now = params.now ?? new Date();
    const required = Math.max(0, Math.floor(params.requiredCredits));
    const cleanIdem = params.idempotencyKey?.trim() || null;

    return this.runInTx(async (client) => {
      const wallet = await this.lockAndMaybeLazyReset(
        client,
        params.userId,
        Boolean(params.ownerUnlimited),
        now
      );

      if (cleanIdem) {
        const existingRes = await client.query(
          `SELECT * FROM public.credit_ledger_events WHERE idempotency_key = $1`,
          [cleanIdem]
        );
        if (existingRes.rows.length > 0) {
          const existing = mapLedgerRow(existingRes.rows[0] as Record<string, unknown>);
          return {
            ok: true as const,
            duplicate: true,
            ledgerId: existing.id,
            monthlyDelta: existing.monthlyDelta,
            topupDelta: existing.topupDelta,
            creditsDelta: existing.creditsDelta,
            ownerBypass: Boolean(wallet.isUnlimitedOwner || params.ownerUnlimited),
            wallet,
          };
        }
      }

      const ownerBypass = Boolean(wallet.isUnlimitedOwner || params.ownerUnlimited);
      if (ownerBypass) {
        const insRes = await client.query(
          `INSERT INTO public.credit_ledger_events (
             user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
             idempotency_key, metadata_json, created_at
           )
           VALUES ($1, $2, 'reserved', 0, 0, 0, $3, $4::jsonb, $5)
           RETURNING *`,
          [
            params.userId,
            params.actionKey,
            cleanIdem,
            JSON.stringify({
              ...(params.metadata || {}),
              ownerBypass: true,
              nominalCredits: required,
            }),
            now,
          ]
        );
        const ledger = mapLedgerRow(insRes.rows[0] as Record<string, unknown>);
        return {
          ok: true as const,
          duplicate: false,
          ledgerId: ledger.id,
          monthlyDelta: 0,
          topupDelta: 0,
          creditsDelta: 0,
          ownerBypass: true,
          wallet,
        };
      }

      const totalAvailable = wallet.monthlyCredits + wallet.topupCredits;
      if (totalAvailable < required) {
        throw new InsufficientCreditsError({
          code: 'INSUFFICIENT_CREDITS',
          actionKey: params.actionKey,
          requiredCredits: required,
          remainingCredits: totalAvailable,
          planTier: wallet.planTier,
          nextResetAt: wallet.nextCreditResetAt,
        });
      }

      const monthlyDrain = Math.min(wallet.monthlyCredits, required);
      const topupDrain = required - monthlyDrain;

      const updatedWalletRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET monthly_credits = monthly_credits - $2,
             topup_credits = topup_credits - $3,
             updated_at = $4
         WHERE user_id = $1
         RETURNING *`,
        [params.userId, monthlyDrain, topupDrain, now]
      );
      const updatedWallet = mapWalletRow(updatedWalletRes.rows[0] as Record<string, unknown>);

      const ledgerRes = await client.query(
        `INSERT INTO public.credit_ledger_events (
           user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
           idempotency_key, metadata_json, created_at
         )
         VALUES ($1, $2, 'reserved', $3, $4, $5, $6, $7::jsonb, $8)
         RETURNING *`,
        [
          params.userId,
          params.actionKey,
          -required,
          -monthlyDrain,
          -topupDrain,
          cleanIdem,
          JSON.stringify(params.metadata || {}),
          now,
        ]
      );
      const ledger = mapLedgerRow(ledgerRes.rows[0] as Record<string, unknown>);

      return {
        ok: true as const,
        duplicate: false,
        ledgerId: ledger.id,
        monthlyDelta: ledger.monthlyDelta,
        topupDelta: ledger.topupDelta,
        creditsDelta: ledger.creditsDelta,
        ownerBypass: false,
        wallet: updatedWallet,
      };
    });
  }

  async settleCredits(params: {
    ledgerId: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<CreditLedgerEventRecord | null> {
    const t = params.telemetry || {};
    const res = await this.pool.query(
      `UPDATE public.credit_ledger_events
       SET status = 'settled',
           model_id = COALESCE($2, model_id),
           input_tokens = COALESCE($3, input_tokens),
           output_tokens = COALESCE($4, output_tokens),
           cached_tokens = COALESCE($5, cached_tokens),
           scrapecreators_calls = COALESCE($6, scrapecreators_calls),
           estimated_usd_cost = COALESCE($7, estimated_usd_cost),
           metadata_json = CASE
             WHEN $8::jsonb IS NULL THEN metadata_json
             ELSE metadata_json || $8::jsonb
           END
       WHERE id = $1 AND status IN ('reserved', 'settled')
       RETURNING *`,
      [
        params.ledgerId,
        t.modelId ?? null,
        t.inputTokens !== undefined ? Math.max(0, Math.floor(t.inputTokens)) : null,
        t.outputTokens !== undefined ? Math.max(0, Math.floor(t.outputTokens)) : null,
        t.cachedTokens !== undefined ? Math.max(0, Math.floor(t.cachedTokens)) : null,
        t.scrapecreatorsCalls !== undefined ? Math.max(0, Math.floor(t.scrapecreatorsCalls)) : null,
        t.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
          ? Math.max(0, t.estimatedUsdCost)
          : null,
        t.metadata ? JSON.stringify(t.metadata) : null,
      ]
    );
    if (res.rows.length === 0) return null;
    return mapLedgerRow(res.rows[0] as Record<string, unknown>);
  }

  async refundCredits(params: {
    ledgerId: string;
    reason?: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }> {
    return this.runInTx(async (client) => {
      const ledgerRes = await client.query(
        `SELECT * FROM public.credit_ledger_events WHERE id = $1 FOR UPDATE`,
        [params.ledgerId]
      );
      if (ledgerRes.rows.length === 0) {
        return { ok: false, alreadyRefunded: false, wallet: null };
      }
      const ledger = mapLedgerRow(ledgerRes.rows[0] as Record<string, unknown>);

      if (ledger.status === 'refunded') {
        const wRes = await client.query(
          `SELECT * FROM public.user_credit_wallets WHERE user_id = $1`,
          [ledger.userId]
        );
        return {
          ok: true,
          alreadyRefunded: true,
          wallet: wRes.rows[0] ? mapWalletRow(wRes.rows[0] as Record<string, unknown>) : null,
        };
      }

      const monthlyRefund = Math.abs(Math.min(ledger.monthlyDelta, 0));
      const topupRefund = Math.abs(Math.min(ledger.topupDelta, 0));

      const wRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET monthly_credits = monthly_credits + $2,
             topup_credits = topup_credits + $3,
             updated_at = NOW()
         WHERE user_id = $1
         RETURNING *`,
        [ledger.userId, monthlyRefund, topupRefund]
      );

      const t = params.telemetry || {};
      await client.query(
        `UPDATE public.credit_ledger_events
         SET status = 'refunded',
             model_id = COALESCE($2, model_id),
             input_tokens = COALESCE($3, input_tokens),
             output_tokens = COALESCE($4, output_tokens),
             cached_tokens = COALESCE($5, cached_tokens),
             scrapecreators_calls = COALESCE($6, scrapecreators_calls),
             estimated_usd_cost = COALESCE($7, estimated_usd_cost),
             metadata_json = metadata_json || $8::jsonb
         WHERE id = $1`,
        [
          params.ledgerId,
          t.modelId ?? null,
          t.inputTokens !== undefined ? Math.max(0, Math.floor(t.inputTokens)) : null,
          t.outputTokens !== undefined ? Math.max(0, Math.floor(t.outputTokens)) : null,
          t.cachedTokens !== undefined ? Math.max(0, Math.floor(t.cachedTokens)) : null,
          t.scrapecreatorsCalls !== undefined ? Math.max(0, Math.floor(t.scrapecreatorsCalls)) : null,
          t.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
            ? Math.max(0, t.estimatedUsdCost)
            : null,
          JSON.stringify({
            ...(t.metadata || {}),
            refundReason: params.reason || 'executor_error',
          }),
        ]
      );

      return {
        ok: true,
        alreadyRefunded: false,
        wallet: wRes.rows[0] ? mapWalletRow(wRes.rows[0] as Record<string, unknown>) : null,
      };
    });
  }

  async claimStripeWebhookEvent(params: {
    eventId: string;
    eventType: string;
    status?: string;
  }): Promise<boolean> {
    const res = await this.pool.query(
      `INSERT INTO public.stripe_webhook_events (event_id, event_type, status, processed_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [params.eventId, params.eventType, params.status || 'processing']
    );
    return res.rows.length > 0;
  }

  async markStripeWebhookEventStatus(eventId: string, status: string): Promise<void> {
    await this.pool.query(
      `UPDATE public.stripe_webhook_events
       SET status = $2, processed_at = NOW()
       WHERE event_id = $1`,
      [eventId, status]
    );
  }

  async releaseStripeWebhookEventClaim(eventId: string): Promise<void> {
    await this.pool.query(`DELETE FROM public.stripe_webhook_events WHERE event_id = $1`, [eventId]);
  }

  async grantTopupCredits(params: GrantTopupCreditsInput): Promise<{
    duplicate: boolean;
    wallet: CreditWalletSnapshot;
  }> {
    const now = params.now ?? new Date();
    const credits = Math.max(0, Math.floor(params.credits));
    const cleanIdem = params.idempotencyKey.trim();

    return this.runInTx(async (client) => {
      const wallet = await this.lockAndMaybeLazyReset(client, params.userId, false, now);

      if (cleanIdem) {
        const dup = await client.query(
          `SELECT id FROM public.credit_ledger_events WHERE idempotency_key = $1`,
          [cleanIdem]
        );
        if (dup.rows.length > 0) {
          return { duplicate: true, wallet };
        }
      }

      const wRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET topup_credits = topup_credits + $2,
             stripe_customer_id = COALESCE($3, stripe_customer_id),
             updated_at = $4
         WHERE user_id = $1
         RETURNING *`,
        [params.userId, credits, params.stripeCustomerId ?? null, now]
      );

      await client.query(
        `INSERT INTO public.credit_ledger_events (
           user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
           idempotency_key, metadata_json, created_at
         )
         VALUES ($1, 'stripe_topup_grant', 'grant', $2, 0, $2, $3, $4::jsonb, $5)`,
        [params.userId, credits, cleanIdem || null, JSON.stringify(params.metadata || {}), now]
      );

      return {
        duplicate: false,
        wallet: mapWalletRow(wRes.rows[0] as Record<string, unknown>),
      };
    });
  }

  async applySubscriptionState(params: ApplySubscriptionStateInput): Promise<CreditWalletSnapshot> {
    const now = params.now ?? new Date();
    const nextCap = Math.max(0, Math.floor(params.monthlyCreditCap));

    return this.runInTx(async (client) => {
      const wallet = await this.lockAndMaybeLazyReset(client, params.userId, false, now);
      const cleanIdem = params.idempotencyKey?.trim() || null;
      if (cleanIdem) {
        const existingIdem = await client.query(
          `SELECT 1 FROM public.credit_ledger_events WHERE idempotency_key = $1`,
          [cleanIdem]
        );
        if (existingIdem.rows.length > 0) {
          return wallet;
        }
      }

      let nextMonthly: number;
      if (params.zeroMonthlyCredits) {
        nextMonthly = 0;
      } else if (params.resetMonthlyCredits) {
        nextMonthly = nextCap;
      } else if (nextCap > wallet.monthlyCreditCap && params.subscriptionStatus === 'active') {
        nextMonthly = wallet.monthlyCredits + (nextCap - wallet.monthlyCreditCap);
      } else {
        nextMonthly = Math.min(wallet.monthlyCredits, nextCap);
      }

      const delta = nextMonthly - wallet.monthlyCredits;
      const clearSubId = params.subscriptionStatus === 'canceled' && params.planTier === 'free';

      const wRes = await client.query(
        `UPDATE public.user_credit_wallets
         SET plan_tier = $2,
             billing_interval = $3,
             subscription_status = $4,
             monthly_credit_cap = $5,
             monthly_credits = $6,
             stripe_customer_id = COALESCE($7, stripe_customer_id),
             stripe_subscription_id = CASE WHEN $8 THEN NULL ELSE COALESCE($9, stripe_subscription_id) END,
             current_period_end = $10,
             next_credit_reset_at = $11,
             updated_at = $12
         WHERE user_id = $1
         RETURNING *`,
        [
          params.userId,
          params.planTier,
          params.billingInterval,
          params.subscriptionStatus,
          nextCap,
          Math.max(0, nextMonthly),
          params.stripeCustomerId ?? null,
          clearSubId,
          params.stripeSubscriptionId ?? null,
          toDateOrNull(params.currentPeriodEnd),
          toDateOrNull(params.nextCreditResetAt),
          now,
        ]
      );

      if (cleanIdem) {
        await client.query(
          `INSERT INTO public.credit_ledger_events (
             user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
             idempotency_key, metadata_json, created_at
           )
           VALUES ($1, $2, 'grant', $3, $3, 0, $4, $5::jsonb, $6)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            params.userId,
            params.actionKey || 'subscription_sync',
            delta,
            cleanIdem,
            JSON.stringify(params.metadata || {}),
            now,
          ]
        );
      }

      return mapWalletRow(wRes.rows[0] as Record<string, unknown>);
    });
  }

  async linkStripeCustomer(userId: string, stripeCustomerId: string): Promise<CreditWalletSnapshot> {
    return this.runInTx(async (client) => {
      await this.lockAndMaybeLazyReset(client, userId, false, new Date());
      const res = await client.query(
        `UPDATE public.user_credit_wallets
         SET stripe_customer_id = $2, updated_at = NOW()
         WHERE user_id = $1
         RETURNING *`,
        [userId, stripeCustomerId]
      );
      return mapWalletRow(res.rows[0] as Record<string, unknown>);
    });
  }

  async findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null> {
    const res = await this.pool.query(
      `SELECT user_id FROM public.user_credit_wallets WHERE stripe_customer_id = $1 LIMIT 1`,
      [stripeCustomerId]
    );
    return res.rows[0]?.user_id ? String(res.rows[0].user_id) : null;
  }

  async findUserIdByStripeSubscriptionId(stripeSubscriptionId: string): Promise<string | null> {
    const res = await this.pool.query(
      `SELECT user_id FROM public.user_credit_wallets WHERE stripe_subscription_id = $1 LIMIT 1`,
      [stripeSubscriptionId]
    );
    return res.rows[0]?.user_id ? String(res.rows[0].user_id) : null;
  }

  async recordZeroCreditLedgerEvent(params: ZeroCreditLedgerInput): Promise<CreditLedgerEventRecord> {
    const now = params.now ?? new Date();
    const res = await this.pool.query(
      `INSERT INTO public.credit_ledger_events (
         user_id, action_key, status, credits_delta, monthly_delta, topup_delta,
         model_id, input_tokens, output_tokens, cached_tokens, scrapecreators_calls,
         estimated_usd_cost, metadata_json, created_at
       )
       VALUES ($1, $2, 'settled', 0, 0, 0, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
       RETURNING *`,
      [
        params.userId,
        params.actionKey,
        params.modelId ?? null,
        Math.max(0, Math.floor(params.inputTokens ?? 0)),
        Math.max(0, Math.floor(params.outputTokens ?? 0)),
        Math.max(0, Math.floor(params.cachedTokens ?? 0)),
        Math.max(0, Math.floor(params.scrapecreatorsCalls ?? 0)),
        params.estimatedUsdCost !== undefined && Number.isFinite(params.estimatedUsdCost)
          ? Math.max(0, params.estimatedUsdCost)
          : 0,
        JSON.stringify(params.metadata || {}),
        now,
      ]
    );
    return mapLedgerRow(res.rows[0] as Record<string, unknown>);
  }

  async listAllWallets(): Promise<CreditWalletSnapshot[]> {
    const res = await this.pool.query(`SELECT * FROM public.user_credit_wallets`);
    return res.rows.map((r) => mapWalletRow(r as Record<string, unknown>));
  }

  async listLedgerEventsSince(sinceIso: string): Promise<CreditLedgerEventRecord[]> {
    const res = await this.pool.query(
      `SELECT * FROM public.credit_ledger_events WHERE created_at >= $1 ORDER BY created_at DESC`,
      [sinceIso]
    );
    return res.rows.map((r) => mapLedgerRow(r as Record<string, unknown>));
  }

  async hasRecentPaidBreakdownForReel(params: HasRecentPaidBreakdownInput): Promise<boolean> {
    const normalizedShortcode = String(params.shortcode || '').trim().toLowerCase();
    if (!params.userId || !normalizedShortcode) return false;
    const windowDays = Math.max(1, params.windowDays ?? BREAKDOWN_CREDIT_WINDOW_DAYS);
    const sinceIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
    const res = await this.pool.query(
      `SELECT 1 FROM public.credit_ledger_events
       WHERE user_id = $1
         AND action_key = 'reel_deep_analyze'
         AND status = 'settled'
         AND credits_delta < 0
         AND created_at >= $2
         AND (
           LOWER(COALESCE(metadata_json->>'shortcode', '')) = $3
           OR LOWER(COALESCE(metadata_json->>'reelShortcode', '')) = $3
           OR LOWER(COALESCE(metadata_json->>'reelId', '')) = $3
           OR LOWER(COALESCE(metadata_json->>'referenceReelId', '')) = $3
         )
       LIMIT 1`,
      [params.userId, sinceIso, normalizedShortcode]
    );
    return (res.rowCount ?? 0) > 0;
  }
}

// ============================================================================
// 3. Supabase Service-Role RPC CreditStore (`FOR UPDATE` in PostgreSQL Functions)
// ============================================================================

export class SupabaseRpcCreditStore implements CreditStore {
  private getClient() {
    const client = getSupabaseAuthAdminClient();
    if (!client) {
      throw new Error('Supabase admin client is not configured');
    }
    return client;
  }

  async getOrCreateWallet(params: {
    userId: string;
    ownerUnlimited?: boolean;
    now?: Date;
    resolveInitialStarterCredits?: () => number;
  }): Promise<CreditWalletSnapshot> {
    const client = this.getClient();
    const nowIso = (params.now ?? new Date()).toISOString();

    if (params.resolveInitialStarterCredits) {
      const { data: existingRows } = await client
        .from('user_credit_wallets')
        .select('user_id')
        .eq('user_id', params.userId)
        .limit(1);
      if (!existingRows || existingRows.length === 0) {
        const initialStarterCredits = Math.max(0, Math.floor(params.resolveInitialStarterCredits()));
        if (initialStarterCredits !== FREE_STARTER_LIFETIME_CREDITS) {
          await client.from('user_credit_wallets').upsert(
            {
              user_id: params.userId,
              topup_credits: initialStarterCredits,
              is_unlimited_owner: Boolean(params.ownerUnlimited),
              updated_at: nowIso,
            },
            { onConflict: 'user_id', ignoreDuplicates: true }
          );
        }
      }
    }

    const { data, error } = await client.rpc('billing_get_or_reset_wallet', {
      p_user_id: params.userId,
      p_owner_unlimited: Boolean(params.ownerUnlimited),
      p_now: nowIso,
    });
    if (error || !data) {
      throw new Error(`billing_get_or_reset_wallet failed: ${error?.message || 'empty response'}`);
    }
    return mapWalletRow(data as Record<string, unknown>);
  }

  async listRecentLedgerEvents(userId: string, limit = 25): Promise<CreditLedgerEventRecord[]> {
    const client = this.getClient();
    const safeLimit = Math.max(1, Math.min(100, limit));
    const { data, error } = await client
      .from('credit_ledger_events')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    if (error) {
      throw new Error(`credit_ledger_events query failed: ${error.message}`);
    }
    return (data || []).map((row) => mapLedgerRow(row as Record<string, unknown>));
  }

  async reserveCredits(params: {
    userId: string;
    actionKey: string;
    requiredCredits: number;
    idempotencyKey?: string | null;
    ownerUnlimited?: boolean;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<ReserveCreditsResult> {
    const client = this.getClient();
    const { data, error } = await client.rpc('billing_reserve_credits', {
      p_user_id: params.userId,
      p_action_key: params.actionKey,
      p_required_credits: Math.max(0, Math.floor(params.requiredCredits)),
      p_idempotency_key: params.idempotencyKey?.trim() || null,
      p_owner_unlimited: Boolean(params.ownerUnlimited),
      p_metadata: params.metadata || {},
      p_now: (params.now ?? new Date()).toISOString(),
    });
    if (error || !data) {
      throw new Error(`billing_reserve_credits failed: ${error?.message || 'empty response'}`);
    }
    const payload = data as Record<string, unknown>;
    const wallet = mapWalletRow((payload.wallet || {}) as Record<string, unknown>);

    if (!payload.ok) {
      throw new InsufficientCreditsError({
        code: 'INSUFFICIENT_CREDITS',
        actionKey: params.actionKey,
        requiredCredits: Number(payload.required_credits ?? params.requiredCredits) || params.requiredCredits,
        remainingCredits: Number(payload.remaining_credits ?? wallet.totalCredits) || 0,
        planTier: wallet.planTier,
        nextResetAt: wallet.nextCreditResetAt,
      });
    }

    return {
      ok: true,
      duplicate: Boolean(payload.duplicate),
      ledgerId: String(payload.ledger_id || ''),
      monthlyDelta: Number(payload.monthly_delta ?? 0) || 0,
      topupDelta: Number(payload.topup_delta ?? 0) || 0,
      creditsDelta: Number(payload.credits_delta ?? 0) || 0,
      ownerBypass: Boolean(payload.owner_bypass),
      wallet,
    };
  }

  async settleCredits(params: {
    ledgerId: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<CreditLedgerEventRecord | null> {
    const client = this.getClient();
    const t = params.telemetry || {};
    const { data, error } = await client.rpc('billing_settle_credits', {
      p_ledger_id: params.ledgerId,
      p_model_id: t.modelId ?? null,
      p_input_tokens: t.inputTokens ?? 0,
      p_output_tokens: t.outputTokens ?? 0,
      p_cached_tokens: t.cachedTokens ?? 0,
      p_scrapecreators_calls: t.scrapecreatorsCalls ?? 0,
      p_estimated_usd_cost: t.estimatedUsdCost ?? 0,
      p_metadata: t.metadata ?? null,
    });
    if (error) {
      throw new Error(`billing_settle_credits failed: ${error.message}`);
    }
    if (!data) return null;
    return mapLedgerRow(data as Record<string, unknown>);
  }

  async refundCredits(params: {
    ledgerId: string;
    reason?: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }> {
    const client = this.getClient();
    const t = params.telemetry;
    const hasTelemetry = Boolean(
      t &&
        (t.modelId !== undefined ||
          t.inputTokens !== undefined ||
          t.outputTokens !== undefined ||
          t.cachedTokens !== undefined ||
          t.scrapecreatorsCalls !== undefined ||
          t.estimatedUsdCost !== undefined ||
          t.metadata !== undefined)
    );

    let { data, error } = await client.rpc(
      'billing_refund_credits',
      hasTelemetry
        ? {
            p_ledger_id: params.ledgerId,
            p_reason: params.reason || 'executor_error',
            p_model_id: t?.modelId ?? null,
            p_input_tokens:
              t?.inputTokens !== undefined ? Math.max(0, Math.floor(t.inputTokens)) : null,
            p_output_tokens:
              t?.outputTokens !== undefined ? Math.max(0, Math.floor(t.outputTokens)) : null,
            p_cached_tokens:
              t?.cachedTokens !== undefined ? Math.max(0, Math.floor(t.cachedTokens)) : null,
            p_scrapecreators_calls:
              t?.scrapecreatorsCalls !== undefined
                ? Math.max(0, Math.floor(t.scrapecreatorsCalls))
                : null,
            p_estimated_usd_cost:
              t?.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
                ? Math.max(0, t.estimatedUsdCost)
                : null,
            p_metadata: t?.metadata ?? null,
          }
        : {
            p_ledger_id: params.ledgerId,
            p_reason: params.reason || 'executor_error',
          }
    );

    // Backward-compatibility if Supabase DB has migration 0002 (2-arg RPC) before 0003 is applied
    if (error && hasTelemetry && /Could not find the function|function public\.billing_refund_credits/i.test(error.message || '')) {
      const legacy = await client.rpc('billing_refund_credits', {
        p_ledger_id: params.ledgerId,
        p_reason: params.reason || 'executor_error',
      });
      data = legacy.data;
      error = legacy.error;
      if (!error && t) {
        await client
          .from('credit_ledger_events')
          .update({
            ...(t.modelId !== undefined ? { model_id: t.modelId } : {}),
            ...(t.inputTokens !== undefined ? { input_tokens: Math.max(0, Math.floor(t.inputTokens)) } : {}),
            ...(t.outputTokens !== undefined ? { output_tokens: Math.max(0, Math.floor(t.outputTokens)) } : {}),
            ...(t.cachedTokens !== undefined ? { cached_tokens: Math.max(0, Math.floor(t.cachedTokens)) } : {}),
            ...(t.scrapecreatorsCalls !== undefined
              ? { scrapecreators_calls: Math.max(0, Math.floor(t.scrapecreatorsCalls)) }
              : {}),
            ...(t.estimatedUsdCost !== undefined && Number.isFinite(t.estimatedUsdCost)
              ? { estimated_usd_cost: Math.max(0, t.estimatedUsdCost) }
              : {}),
          })
          .eq('id', params.ledgerId);
      }
    }

    if (error || !data) {
      throw new Error(`billing_refund_credits failed: ${error?.message || 'empty response'}`);
    }
    const payload = data as Record<string, unknown>;
    return {
      ok: Boolean(payload.ok),
      alreadyRefunded: Boolean(payload.already_refunded),
      wallet: payload.wallet ? mapWalletRow(payload.wallet as Record<string, unknown>) : null,
    };
  }

  async claimStripeWebhookEvent(params: {
    eventId: string;
    eventType: string;
    status?: string;
  }): Promise<boolean> {
    const client = this.getClient();
    const { data, error } = await client.rpc('billing_claim_stripe_webhook_event', {
      p_event_id: params.eventId,
      p_event_type: params.eventType,
      p_status: params.status || 'processing',
    });
    if (error) {
      throw new Error(`billing_claim_stripe_webhook_event failed: ${error.message}`);
    }
    return Boolean(data);
  }

  async markStripeWebhookEventStatus(eventId: string, status: string): Promise<void> {
    const client = this.getClient();
    await client
      .from('stripe_webhook_events')
      .update({ status, processed_at: new Date().toISOString() })
      .eq('event_id', eventId);
  }

  async releaseStripeWebhookEventClaim(eventId: string): Promise<void> {
    const client = this.getClient();
    await client.from('stripe_webhook_events').delete().eq('event_id', eventId);
  }

  async grantTopupCredits(params: GrantTopupCreditsInput): Promise<{
    duplicate: boolean;
    wallet: CreditWalletSnapshot;
  }> {
    const client = this.getClient();
    const { data, error } = await client.rpc('billing_grant_topup_credits', {
      p_user_id: params.userId,
      p_credits: Math.max(0, Math.floor(params.credits)),
      p_idempotency_key: params.idempotencyKey.trim(),
      p_stripe_customer_id: params.stripeCustomerId ?? null,
      p_metadata: params.metadata || {},
    });
    if (error || !data) {
      throw new Error(`billing_grant_topup_credits failed: ${error?.message || 'empty response'}`);
    }
    const payload = data as Record<string, unknown>;
    return {
      duplicate: Boolean(payload.duplicate),
      wallet: mapWalletRow((payload.wallet || {}) as Record<string, unknown>),
    };
  }

  async applySubscriptionState(params: ApplySubscriptionStateInput): Promise<CreditWalletSnapshot> {
    const client = this.getClient();
    const cleanIdem = params.idempotencyKey?.trim() || null;
    if (cleanIdem) {
      const { data: existingIdem } = await client
        .from('credit_ledger_events')
        .select('id')
        .eq('idempotency_key', cleanIdem)
        .limit(1);
      if (existingIdem && existingIdem.length > 0) {
        return this.getOrCreateWallet({ userId: params.userId, now: params.now });
      }
    }
    const { data, error } = await client.rpc('billing_apply_subscription_state', {
      p_user_id: params.userId,
      p_plan_tier: params.planTier,
      p_billing_interval: params.billingInterval,
      p_subscription_status: params.subscriptionStatus,
      p_monthly_credit_cap: Math.max(0, Math.floor(params.monthlyCreditCap)),
      p_stripe_customer_id: params.stripeCustomerId ?? null,
      p_stripe_subscription_id: params.stripeSubscriptionId ?? null,
      p_current_period_end: toIsoOrNull(params.currentPeriodEnd),
      p_next_credit_reset_at: toIsoOrNull(params.nextCreditResetAt),
      p_reset_monthly_credits: Boolean(params.resetMonthlyCredits),
      p_zero_monthly_credits: Boolean(params.zeroMonthlyCredits),
      p_idempotency_key: cleanIdem,
      p_action_key: params.actionKey || 'subscription_sync',
      p_metadata: params.metadata || {},
      p_now: (params.now ?? new Date()).toISOString(),
    });
    if (error || !data) {
      throw new Error(`billing_apply_subscription_state failed: ${error?.message || 'empty response'}`);
    }
    const payload = data as Record<string, unknown>;
    return mapWalletRow((payload.wallet || {}) as Record<string, unknown>);
  }

  async linkStripeCustomer(userId: string, stripeCustomerId: string): Promise<CreditWalletSnapshot> {
    await this.getOrCreateWallet({ userId });
    const client = this.getClient();
    const { data, error } = await client
      .from('user_credit_wallets')
      .update({ stripe_customer_id: stripeCustomerId, updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(`linkStripeCustomer failed: ${error?.message || 'empty response'}`);
    }
    return mapWalletRow(data as Record<string, unknown>);
  }

  async findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from('user_credit_wallets')
      .select('user_id')
      .eq('stripe_customer_id', stripeCustomerId)
      .limit(1)
      .maybeSingle();
    if (error || !data?.user_id) return null;
    return String(data.user_id);
  }

  async findUserIdByStripeSubscriptionId(stripeSubscriptionId: string): Promise<string | null> {
    const client = this.getClient();
    const { data, error } = await client
      .from('user_credit_wallets')
      .select('user_id')
      .eq('stripe_subscription_id', stripeSubscriptionId)
      .limit(1)
      .maybeSingle();
    if (error || !data?.user_id) return null;
    return String(data.user_id);
  }

  async recordZeroCreditLedgerEvent(params: ZeroCreditLedgerInput): Promise<CreditLedgerEventRecord> {
    const client = this.getClient();
    const now = params.now ?? new Date();
    const { data, error } = await client
      .from('credit_ledger_events')
      .insert({
        user_id: params.userId,
        action_key: params.actionKey,
        status: 'settled',
        credits_delta: 0,
        monthly_delta: 0,
        topup_delta: 0,
        model_id: params.modelId ?? null,
        input_tokens: Math.max(0, Math.floor(params.inputTokens ?? 0)),
        output_tokens: Math.max(0, Math.floor(params.outputTokens ?? 0)),
        cached_tokens: Math.max(0, Math.floor(params.cachedTokens ?? 0)),
        scrapecreators_calls: Math.max(0, Math.floor(params.scrapecreatorsCalls ?? 0)),
        estimated_usd_cost:
          params.estimatedUsdCost !== undefined && Number.isFinite(params.estimatedUsdCost)
            ? Math.max(0, params.estimatedUsdCost)
            : 0,
        metadata_json: params.metadata || {},
        created_at: now.toISOString(),
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(`recordZeroCreditLedgerEvent failed: ${error?.message || 'empty response'}`);
    }
    return mapLedgerRow(data as Record<string, unknown>);
  }

  async listAllWallets(): Promise<CreditWalletSnapshot[]> {
    const client = this.getClient();
    const { data, error } = await client.from('user_credit_wallets').select('*').limit(10_000);
    if (error) {
      throw new Error(`listAllWallets failed: ${error.message}`);
    }
    return (data || []).map((row) => mapWalletRow(row as Record<string, unknown>));
  }

  async listLedgerEventsSince(sinceIso: string): Promise<CreditLedgerEventRecord[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('credit_ledger_events')
      .select('*')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(25_000);
    if (error) {
      throw new Error(`listLedgerEventsSince failed: ${error.message}`);
    }
    return (data || []).map((row) => mapLedgerRow(row as Record<string, unknown>));
  }

  async hasRecentPaidBreakdownForReel(params: HasRecentPaidBreakdownInput): Promise<boolean> {
    const normalizedShortcode = String(params.shortcode || '').trim().toLowerCase();
    if (!params.userId || !normalizedShortcode) return false;
    const windowDays = Math.max(1, params.windowDays ?? BREAKDOWN_CREDIT_WINDOW_DAYS);
    const sinceIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();
    const client = this.getClient();
    const { data, error } = await client
      .from('credit_ledger_events')
      .select('metadata_json')
      .eq('user_id', params.userId)
      .eq('action_key', 'reel_deep_analyze')
      .eq('status', 'settled')
      .lt('credits_delta', 0)
      .gte('created_at', sinceIso)
      .limit(200);
    if (error) {
      throw new Error(`hasRecentPaidBreakdownForReel failed: ${error.message}`);
    }
    return (data || []).some((row) =>
      ledgerEventMatchesBreakdownShortcode(
        (row as Record<string, unknown>).metadata_json as Record<string, unknown> | null,
        normalizedShortcode
      )
    );
  }
}

// ============================================================================
// 4. Resilient PostgreSQL -> Supabase RPC Fallback Store
// ============================================================================

const PG_CONNECTION_OR_TENANT_ERROR_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'XX000',
  '28P01',
  '08001',
  '08006',
  '08P01',
]);

const PG_CONNECTION_OR_TENANT_ERROR_PATTERNS = [
  /ENOTFOUND/i,
  /Tenant or user not found/i,
  /getaddrinfo/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EAI_AGAIN/i,
  /connection terminated unexpectedly/i,
  /connection terminated due to connection timeout/i,
  /no pg_hba\.conf entry/i,
  /password authentication failed/i,
  /remaining connection slots/i,
  /pooler\.supabase\.com/i,
];

/**
 * Detects pg Pool connection, DNS (`ENOTFOUND`), and Supavisor pooler tenant lookup
 * (`Tenant or user not found`) failures that can be transparently served by the
 * Supabase service-role RPC store (`0002_billing_credits_schema.sql`).
 */
export function isPgPoolConnectionOrTenantError(err: unknown): boolean {
  if (!err || isInsufficientCreditsError(err) || isPlanUpgradeRequiredError(err)) {
    return false;
  }

  const candidates: unknown[] = [err];
  if (typeof err === 'object' && err !== null && 'cause' in err) {
    candidates.push((err as { cause?: unknown }).cause);
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    const code =
      typeof candidate === 'object' && candidate !== null && 'code' in candidate
        ? String((candidate as { code?: unknown }).code || '').trim()
        : '';
    if (code && PG_CONNECTION_OR_TENANT_ERROR_CODES.has(code)) {
      return true;
    }

    const message =
      candidate instanceof Error
        ? candidate.message
        : typeof candidate === 'object' && candidate !== null && 'message' in candidate
          ? String((candidate as { message?: unknown }).message || '')
          : String(candidate);
    if (message && PG_CONNECTION_OR_TENANT_ERROR_PATTERNS.some((re) => re.test(message))) {
      return true;
    }
  }

  return false;
}

function summarizePgFallbackReason(err: unknown): string {
  if (err instanceof Error) {
    const code =
      'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? `[${(err as { code: string }).code}] `
        : '';
    return `${code}${err.message}`.slice(0, 220);
  }
  return String(err).slice(0, 220);
}

/**
 * Wraps a primary `PostgresPoolCreditStore` and transparently fails over to a
 * Supabase RPC `CreditStore` (`0002_billing_credits_schema.sql` SECURITY DEFINER RPCs)
 * when `pg` Pool encounters a connection/DNS (`ENOTFOUND`) or pooler tenant lookup
 * (`Tenant or user not found`) error.
 */
export class ResilientPostgresCreditStore implements CreditStore {
  private readonly primary: CreditStore;
  private readonly fallbackFactory: () => CreditStore | null;
  private readonly onFallbackActivated?: (err: unknown, opName: string) => void;
  private activeFallback: CreditStore | null = null;
  private warnedFallback = false;

  constructor(
    primary: CreditStore,
    fallbackFactory: () => CreditStore | null,
    onFallbackActivated?: (err: unknown, opName: string) => void
  ) {
    this.primary = primary;
    this.fallbackFactory = fallbackFactory;
    this.onFallbackActivated = onFallbackActivated;
  }

  private async runWithFallback<T>(
    opName: string,
    op: (store: CreditStore) => Promise<T>
  ): Promise<T> {
    if (this.activeFallback) {
      return op(this.activeFallback);
    }

    try {
      return await op(this.primary);
    } catch (err) {
      if (!isPgPoolConnectionOrTenantError(err)) {
        throw err;
      }

      const fallback = this.fallbackFactory();
      if (!fallback) {
        throw err;
      }

      this.activeFallback = fallback;
      if (!this.warnedFallback) {
        this.warnedFallback = true;
        console.warn(
          `[credits] PostgreSQL Pool connection/tenant error during ${opName} (${summarizePgFallbackReason(err)}). Automatically falling back to Supabase RPC credit store (0002_billing_credits_schema.sql SECURITY DEFINER RPCs).`
        );
      }
      this.onFallbackActivated?.(err, opName);
      return op(fallback);
    }
  }

  getOrCreateWallet(params: {
    userId: string;
    ownerUnlimited?: boolean;
    now?: Date;
    resolveInitialStarterCredits?: () => number;
  }): Promise<CreditWalletSnapshot> {
    return this.runWithFallback('getOrCreateWallet', (s) => s.getOrCreateWallet(params));
  }

  listRecentLedgerEvents(userId: string, limit?: number): Promise<CreditLedgerEventRecord[]> {
    return this.runWithFallback('listRecentLedgerEvents', (s) =>
      s.listRecentLedgerEvents(userId, limit)
    );
  }

  reserveCredits(params: {
    userId: string;
    actionKey: string;
    requiredCredits: number;
    idempotencyKey?: string | null;
    ownerUnlimited?: boolean;
    metadata?: Record<string, unknown>;
    now?: Date;
  }): Promise<ReserveCreditsResult> {
    return this.runWithFallback('reserveCredits', (s) => s.reserveCredits(params));
  }

  settleCredits(params: {
    ledgerId: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<CreditLedgerEventRecord | null> {
    return this.runWithFallback('settleCredits', (s) => s.settleCredits(params));
  }

  refundCredits(params: {
    ledgerId: string;
    reason?: string;
    telemetry?: CreditUsageTelemetry;
  }): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }> {
    return this.runWithFallback('refundCredits', (s) => s.refundCredits(params));
  }

  claimStripeWebhookEvent(params: {
    eventId: string;
    eventType: string;
    status?: string;
  }): Promise<boolean> {
    return this.runWithFallback('claimStripeWebhookEvent', (s) =>
      s.claimStripeWebhookEvent(params)
    );
  }

  markStripeWebhookEventStatus(eventId: string, status: string): Promise<void> {
    return this.runWithFallback('markStripeWebhookEventStatus', (s) =>
      s.markStripeWebhookEventStatus(eventId, status)
    );
  }

  releaseStripeWebhookEventClaim(eventId: string): Promise<void> {
    return this.runWithFallback('releaseStripeWebhookEventClaim', (s) =>
      s.releaseStripeWebhookEventClaim(eventId)
    );
  }

  grantTopupCredits(params: GrantTopupCreditsInput): Promise<{
    duplicate: boolean;
    wallet: CreditWalletSnapshot;
  }> {
    return this.runWithFallback('grantTopupCredits', (s) => s.grantTopupCredits(params));
  }

  applySubscriptionState(params: ApplySubscriptionStateInput): Promise<CreditWalletSnapshot> {
    return this.runWithFallback('applySubscriptionState', (s) => s.applySubscriptionState(params));
  }

  linkStripeCustomer(userId: string, stripeCustomerId: string): Promise<CreditWalletSnapshot> {
    return this.runWithFallback('linkStripeCustomer', (s) =>
      s.linkStripeCustomer(userId, stripeCustomerId)
    );
  }

  findUserIdByStripeCustomerId(stripeCustomerId: string): Promise<string | null> {
    return this.runWithFallback('findUserIdByStripeCustomerId', (s) =>
      s.findUserIdByStripeCustomerId(stripeCustomerId)
    );
  }

  findUserIdByStripeSubscriptionId(stripeSubscriptionId: string): Promise<string | null> {
    return this.runWithFallback('findUserIdByStripeSubscriptionId', (s) =>
      s.findUserIdByStripeSubscriptionId(stripeSubscriptionId)
    );
  }

  recordZeroCreditLedgerEvent(params: ZeroCreditLedgerInput): Promise<CreditLedgerEventRecord> {
    return this.runWithFallback('recordZeroCreditLedgerEvent', (s) =>
      s.recordZeroCreditLedgerEvent(params)
    );
  }

  listAllWallets(): Promise<CreditWalletSnapshot[]> {
    return this.runWithFallback('listAllWallets', (s) => s.listAllWallets());
  }

  listLedgerEventsSince(sinceIso: string): Promise<CreditLedgerEventRecord[]> {
    return this.runWithFallback('listLedgerEventsSince', (s) => s.listLedgerEventsSince(sinceIso));
  }

  hasRecentPaidBreakdownForReel(params: HasRecentPaidBreakdownInput): Promise<boolean> {
    return this.runWithFallback('hasRecentPaidBreakdownForReel', (s) =>
      s.hasRecentPaidBreakdownForReel(params)
    );
  }
}

// ============================================================================
// 5. Store Resolution & High-Level Atomic Credit API
// ============================================================================

let customStoreForTests: CreditStore | null = null;
let fallbackMemoryStore = new InMemoryCreditStore();
let cachedDirectUrlPool: Pool | null = null;
let cachedDirectUrlSig = '';
let pgPoolFallbackToSupabaseRpc = false;

export function resetCreditStoreFallbackForTests(): void {
  pgPoolFallbackToSupabaseRpc = false;
}

export function setCreditStoreForTests(store: CreditStore | null): void {
  customStoreForTests = store;
  pgPoolFallbackToSupabaseRpc = false;
  if (!store) {
    fallbackMemoryStore = new InMemoryCreditStore();
  }
}

function createSupabaseRpcFallbackIfConfigured(): CreditStore | null {
  return getSupabaseAuthAdminClient() ? new SupabaseRpcCreditStore() : null;
}

export function getCreditStore(): CreditStore {
  if (customStoreForTests) {
    return customStoreForTests;
  }

  if (pgPoolFallbackToSupabaseRpc && getSupabaseAuthAdminClient()) {
    return new SupabaseRpcCreditStore();
  }

  if (isCloudSqlConfigured()) {
    return new ResilientPostgresCreditStore(
      new PostgresPoolCreditStore(createPool()),
      createSupabaseRpcFallbackIfConfigured,
      () => {
        pgPoolFallbackToSupabaseRpc = true;
      }
    );
  }

  const directDbUrl = (process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
  if (directDbUrl && /^postgres(ql)?:\/\//i.test(directDbUrl)) {
    if (!cachedDirectUrlPool || cachedDirectUrlSig !== directDbUrl) {
      cachedDirectUrlSig = directDbUrl;
      cachedDirectUrlPool = new Pool({
        connectionString: directDbUrl,
        max: 10,
        connectionTimeoutMillis: 15_000,
        idleTimeoutMillis: 10_000,
      });
    }
    return new ResilientPostgresCreditStore(
      new PostgresPoolCreditStore(cachedDirectUrlPool),
      createSupabaseRpcFallbackIfConfigured,
      () => {
        pgPoolFallbackToSupabaseRpc = true;
      }
    );
  }

  if (getSupabaseAuthAdminClient()) {
    return new SupabaseRpcCreditStore();
  }

  return fallbackMemoryStore;
}

export async function getUserWallet(params: {
  userId: string;
  email?: string | null;
  accountCreatedAt?: string | Date | number | null;
  clientIp?: string | null;
  now?: Date;
  store?: CreditStore;
  env?: Record<string, string | undefined>;
}): Promise<CreditWalletSnapshot> {
  const store = params.store ?? getCreditStore();
  const ownerUnlimited = isOwnerUnlimitedEmail(params.email, params.env);
  const resolveInitialStarterCredits =
    params.clientIp && !ownerUnlimited
      ? () =>
          evaluateAndRecordFreeStarterGrantForIp({
            ip: params.clientIp,
            userId: params.userId,
            isUnlimitedOwner: ownerUnlimited,
            defaultStarterCredits: FREE_STARTER_LIFETIME_CREDITS,
            nowMs: params.now ? params.now.getTime() : undefined,
            env: params.env,
          }).grantedStarterCredits
      : undefined;

  const wallet = await store.getOrCreateWallet({
    userId: params.userId,
    ownerUnlimited,
    now: params.now,
    resolveInitialStarterCredits,
  });

  const entitlement = resolveEffectivePlanEntitlement({
    storedPlanTier: wallet.planTier,
    subscriptionStatus: wallet.subscriptionStatus,
    stripeCustomerId: wallet.stripeCustomerId,
    accountCreatedAt: params.accountCreatedAt ?? null,
    isOwner: wallet.isUnlimitedOwner || ownerUnlimited,
    now: params.now,
  });

  return {
    ...wallet,
    effectivePlanTier: entitlement.effectivePlanTier,
    isReverseTrial: entitlement.isReverseTrial,
    trialEndsAt: entitlement.trialEndsAt,
    trialDaysRemaining: entitlement.trialDaysRemaining,
    brainMaxToolSteps: getBrainMaxToolSteps(entitlement.effectivePlanTier),
  };
}

export async function reserveCredits(params: {
  userId: string;
  email?: string | null;
  actionKey: CreditActionKey | string;
  requiredCredits?: number;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
  now?: Date;
  store?: CreditStore;
}): Promise<ReserveCreditsResult> {
  const store = params.store ?? getCreditStore();
  const required =
    params.requiredCredits !== undefined
      ? params.requiredCredits
      : getCreditWeightForAction(params.actionKey as CreditActionKey);
  const ownerUnlimited = isOwnerUnlimitedEmail(params.email);

  return store.reserveCredits({
    userId: params.userId,
    actionKey: params.actionKey,
    requiredCredits: required,
    idempotencyKey: params.idempotencyKey,
    ownerUnlimited,
    metadata: params.metadata,
    now: params.now,
  });
}

export async function settleCredits(params: {
  ledgerId: string;
  telemetry?: CreditUsageTelemetry;
  store?: CreditStore;
}): Promise<CreditLedgerEventRecord | null> {
  const store = params.store ?? getCreditStore();
  return store.settleCredits({
    ledgerId: params.ledgerId,
    telemetry: params.telemetry,
  });
}

export async function refundCredits(params: {
  ledgerId: string;
  reason?: string;
  telemetry?: CreditUsageTelemetry;
  store?: CreditStore;
}): Promise<{ ok: boolean; alreadyRefunded: boolean; wallet: CreditWalletSnapshot | null }> {
  const store = params.store ?? getCreditStore();
  return store.refundCredits({
    ledgerId: params.ledgerId,
    reason: params.reason,
    telemetry: params.telemetry,
  });
}

export interface WithCreditsContext {
  ledgerId: string;
  reservation: ReserveCreditsResult;
  setTelemetry: (telemetry: CreditUsageTelemetry) => void;
}

export interface WithCreditsOptions {
  res?: Response;
  idempotencyKey?: string | null;
  requiredCredits?: number;
  metadata?: Record<string, unknown>;
  now?: Date;
  store?: CreditStore;
}

export type CreditActorInput =
  | Pick<AuthRequest, 'user' | 'verifiedActor'>
  | {
      userId: string;
      email?: string | null;
      accountCreatedAt?: string | null;
      emailVerified?: boolean;
      email_verified?: boolean;
      provider?: string | null;
      app_metadata?: Record<string, unknown> | null;
    };

export interface ResolvedCreditActor {
  userId: string;
  email: string | null;
  accountCreatedAt: string | null;
  authUser: EmailVerificationCheckUser | null;
}

export function resolveCreditActor(reqOrActor: CreditActorInput): ResolvedCreditActor {
  if ('userId' in reqOrActor && typeof reqOrActor.userId === 'string') {
    const hasExplicitVerification =
      reqOrActor.emailVerified !== undefined ||
      reqOrActor.email_verified !== undefined ||
      reqOrActor.provider !== undefined ||
      reqOrActor.app_metadata !== undefined;
    return {
      userId: reqOrActor.userId.trim(),
      email: reqOrActor.email ?? null,
      accountCreatedAt: reqOrActor.accountCreatedAt ?? null,
      authUser: hasExplicitVerification
        ? {
            emailVerified: reqOrActor.emailVerified,
            email_verified: reqOrActor.email_verified,
            provider: reqOrActor.provider,
            app_metadata: reqOrActor.app_metadata,
          }
        : null,
    };
  }
  const req = reqOrActor as Pick<AuthRequest, 'user' | 'verifiedActor'>;
  const userId = String(req.user?.uid || req.verifiedActor?.uid || req.verifiedActor?.id || '').trim();
  const email = req.user?.email || req.verifiedActor?.email || null;
  return {
    userId,
    email,
    accountCreatedAt: req.user?.created_at ?? null,
    authUser: req.user ?? null,
  };
}

/**
 * Enforces the Free-tier email-verification gate BEFORE reserving credits or invoking any AI provider.
 * - Owners / admins bypass immediately.
 * - Verified emails and trusted OAuth users (e.g. Google) pass immediately.
 * - Paid subscription tiers (`starter` | `pro` | `studio`), Stripe customers, and users with a
 *   purchased `stripe_topup_grant` pass immediately.
 * - Unverified Free-tier email accounts throw `EmailVerificationRequiredError` (HTTP 403) at $0 cost.
 */
export async function assertEmailVerifiedForFreeCredits(params: {
  userId: string;
  email?: string | null;
  authUser?: EmailVerificationCheckUser | null;
  isUnlimitedOwner?: boolean;
  wallet?: CreditWalletSnapshot | null;
  store?: CreditStore;
  now?: Date;
}): Promise<void> {
  if (params.isUnlimitedOwner || isOwnerUnlimitedEmail(params.email)) {
    return;
  }
  if (isUserEmailVerifiedForCredits(params.authUser)) {
    return;
  }

  const store = params.store ?? getCreditStore();
  const wallet =
    params.wallet ??
    (await getUserWallet({
      userId: params.userId,
      email: params.email,
      now: params.now,
      store,
    }));

  if (wallet.isUnlimitedOwner || wallet.planTier !== 'free' || Boolean(wallet.stripeCustomerId)) {
    return;
  }

  try {
    const recentLedger = await store.listRecentLedgerEvents(params.userId, 50);
    if (
      recentLedger.some(
        (ev) => ev.status === 'grant' && ev.actionKey === 'stripe_topup_grant' && ev.creditsDelta > 0
      )
    ) {
      return;
    }
  } catch {
    // Fail closed if ledger lookup fails for an unverified free user without paid indicators
  }

  throw new EmailVerificationRequiredError();
}

/**
 * Sets `X-Credits-Remaining`, `X-Credits-Deducted`, and `X-Plan-Tier` headers on metered
 * responses using the wallet snapshot already returned by `reserveCredits` (zero extra DB reads).
 */
export function applyCreditResponseHeaders(
  res: Response | undefined,
  reservation: Pick<ReserveCreditsResult, 'wallet' | 'creditsDelta'>
): void {
  if (!res || res.headersSent) return;
  res.setHeader('X-Credits-Remaining', String(Math.max(0, reservation.wallet.totalCredits)));
  res.setHeader('X-Credits-Deducted', String(Math.abs(reservation.creditsDelta)));
  res.setHeader('X-Plan-Tier', reservation.wallet.planTier);
}

export function applyCreditRefundResponseHeaders(
  res: Response | undefined,
  restoredRemainingCredits: number,
  planTier: PlanTier
): void {
  if (!res || res.headersSent) return;
  res.setHeader('X-Credits-Remaining', String(Math.max(0, Math.floor(restoredRemainingCredits))));
  res.setHeader('X-Credits-Deducted', '0');
  res.setHeader('X-Credits-Refunded', 'true');
  res.setHeader('X-Plan-Tier', planTier);
}

/**
 * Resolves Visual Studio image generation tier strictly server-side (never trusting client credit numbers)
 * and enforces Free-tier blocking for Pro 2K image generation.
 */
export function resolveVisualImageActionAndGuard(params: {
  planTier: PlanTier;
  isUnlimitedOwner?: boolean;
  model?: unknown;
  resolution?: unknown;
  imageSize?: unknown;
  tier?: unknown;
  quality?: unknown;
}): { actionKey: 'visual_image_1k' | 'visual_image_2k'; imageTier: ImageCostTier } {
  const combined = [params.model, params.resolution, params.imageSize, params.tier, params.quality]
    .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
    .filter(Boolean)
    .join(' ');

  const is2kPro =
    combined.includes('2k') ||
    combined.includes('pro-image') ||
    combined.includes('high') ||
    combined === 'pro' ||
    /\bpro\b/.test(combined);

  if (is2kPro) {
    if (params.planTier === 'free' && !params.isUnlimitedOwner) {
      throw new PlanUpgradeRequiredError({
        code: 'PLAN_UPGRADE_REQUIRED',
        feature: 'visual_image_2k',
        requiredPlan: 'starter',
        message: 'Pro 2K image generation requires a paid plan.',
      });
    }
    return { actionKey: 'visual_image_2k', imageTier: '2k' };
  }

  return { actionKey: 'visual_image_1k', imageTier: '1k' };
}

/**
 * Atomic credit lifecycle wrapper:
 * 1. Reserves credits atomically (lazy yearly monthly reset + monthly-before-topup drain, or owner bypass).
 * 2. Executes the wrapped workload inside an AsyncLocalStorage cost accumulator so EVERY nested
 *    Gemini token count, image generation, and ScrapeCreators live call is summed automatically.
 * 3. Attaches `X-Credits-Remaining`, `X-Credits-Deducted`, and `X-Plan-Tier` headers (zero extra DB reads).
 * 4. Settles the ledger row with real USD cost & token telemetry on success.
 * 5. Auto-refunds the EXACT monthly_delta and topup_delta on any exception.
 *
 * Throws `InsufficientCreditsError` (HTTP 402) if balance is insufficient.
 */
export async function withCredits<T>(
  reqOrActor: CreditActorInput,
  actionKey: CreditActionKey,
  executor: (ctx: WithCreditsContext) => Promise<T>,
  options: WithCreditsOptions = {}
): Promise<{ result: T; ledgerId: string; reservation: ReserveCreditsResult }> {
  const { userId, email, authUser } = resolveCreditActor(reqOrActor);
  if (!userId) {
    throw new Error('withCredits requires an authenticated userId');
  }

  const store = options.store ?? getCreditStore();
  const emailOwnerBypass = isOwnerUnlimitedEmail(email);

  // Fail fast BEFORE reserving credits or invoking AI if user tripped the refund abuse breaker
  assertWithinRefundAbuseLimit({
    userId,
    isUnlimitedOwner: emailOwnerBypass,
    nowMs: options.now ? options.now.getTime() : undefined,
  });

  // Fail fast BEFORE reserving credits or invoking AI if unverified Free email user tries to spend starter credits
  await assertEmailVerifiedForFreeCredits({
    userId,
    email,
    authUser,
    isUnlimitedOwner: emailOwnerBypass,
    store,
    now: options.now,
  });

  const reservation = await reserveCredits({
    userId,
    email,
    actionKey,
    requiredCredits: options.requiredCredits,
    idempotencyKey: options.idempotencyKey,
    metadata: options.metadata,
    now: options.now,
    store,
  });

  let capturedTelemetry: CreditUsageTelemetry | undefined;
  const ctx: WithCreditsContext = {
    ledgerId: reservation.ledgerId,
    reservation,
    setTelemetry: (telemetry) => {
      capturedTelemetry = { ...(capturedTelemetry || {}), ...telemetry };
    },
  };

  const outcome = await runWithCostAccumulatorCapture(() => executor(ctx));
  const mergedTelemetry = accumulatorToCreditTelemetry(outcome.accumulator, capturedTelemetry);

  if (outcome.ok) {
    const resRec =
      outcome.result && typeof outcome.result === 'object' && !Array.isArray(outcome.result)
        ? (outcome.result as Record<string, unknown>)
        : null;
    const isFallbackResult = Boolean(
      resRec &&
        (resRec.usedFallback === true ||
          resRec.fallbackUsed === true ||
          resRec._structuredFallback === true)
    );
    if (isFallbackResult) {
      const refundRes = await refundCredits({
        ledgerId: reservation.ledgerId,
        reason: 'fallback_no_charge',
        telemetry: mergedTelemetry,
        store,
      });
      const restoredRemaining =
        refundRes.wallet?.totalCredits ??
        reservation.wallet.totalCredits + Math.abs(reservation.creditsDelta);
      applyCreditRefundResponseHeaders(options.res, restoredRemaining, reservation.wallet.planTier);
      return { result: outcome.result, ledgerId: reservation.ledgerId, reservation };
    }
    applyCreditResponseHeaders(options.res, reservation);
    await settleCredits({
      ledgerId: reservation.ledgerId,
      telemetry: mergedTelemetry,
      store,
    });
    return { result: outcome.result, ledgerId: reservation.ledgerId, reservation };
  }

  const err = outcome.error;
  const reason = err instanceof Error ? err.message.slice(0, 240) : String(err).slice(0, 240);
  const refundRes = await refundCredits({
    ledgerId: reservation.ledgerId,
    reason,
    telemetry: mergedTelemetry,
    store,
  });

  const isOwner = Boolean(reservation.ownerBypass || reservation.wallet.isUnlimitedOwner || emailOwnerBypass);
  recordRefundedFailure({
    userId,
    isUnlimitedOwner: isOwner,
    nowMs: options.now ? options.now.getTime() : undefined,
  });

  const restoredRemaining =
    refundRes.wallet?.totalCredits ??
    reservation.wallet.totalCredits + Math.abs(reservation.creditsDelta);
  applyCreditRefundResponseHeaders(options.res, restoredRemaining, reservation.wallet.planTier);

  throw err;
}

/**
 * Lightweight zero-credit wrapper for free-UX helper routes (Sparks, Slot Suggestions, Edit-Diff
 * Distillation): enforces a per-user sliding-window fair-use rate limit (`free: 20/hr`, `paid: 120/hr`)
 * and non-blockingly logs real USD cost telemetry (`credits_delta: 0`) for accurate margin reporting.
 */
export async function runWithZeroCreditFairUse<T>(
  reqOrActor: CreditActorInput,
  actionKey: string,
  executor: () => Promise<T>,
  options: {
    res?: Response;
    store?: CreditStore;
    metadata?: Record<string, unknown>;
    nowMs?: number;
  } = {}
): Promise<{ rateLimited: true; retryAfterSeconds: number; limit: number } | { rateLimited: false; result: T }> {
  const { userId, email } = resolveCreditActor(reqOrActor);
  const store = options.store ?? getCreditStore();
  const effectiveUserId = userId || 'guest_anonymous';

  let planTier: PlanTier = 'free';
  let isUnlimitedOwner = isOwnerUnlimitedEmail(email);

  if (userId && !userId.startsWith('guest')) {
    try {
      const wallet = await getUserWallet({ userId, email, store });
      planTier = wallet.planTier;
      isUnlimitedOwner = wallet.isUnlimitedOwner || isUnlimitedOwner;
    } catch {
      // keep safe default 'free'
    }
  }

  const rateCheck = checkFreeUxFairUseRateLimit({
    userId: effectiveUserId,
    actionKey,
    planTier,
    isUnlimitedOwner,
    nowMs: options.nowMs,
  });

  if (!rateCheck.allowed) {
    if (options.res && !options.res.headersSent) {
      options.res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
    }
    return {
      rateLimited: true,
      retryAfterSeconds: rateCheck.retryAfterSeconds,
      limit: rateCheck.limit,
    };
  }

  const { result, accumulator } = await runWithCostAccumulator(() => executor());

  if (options.res && !options.res.headersSent) {
    options.res.setHeader('X-Credits-Deducted', '0');
    options.res.setHeader('X-Plan-Tier', planTier);
  }

  recordZeroCreditTelemetry(
    {
      userId: effectiveUserId,
      actionKey,
      modelId: accumulator.primaryModelId,
      inputTokens: accumulator.inputTokens,
      outputTokens: accumulator.outputTokens,
      cachedTokens: accumulator.cachedTokens,
      scrapecreatorsCalls: accumulator.scrapecreatorsCalls,
      imageCount: accumulator.imageCount,
      imageTier: accumulator.imageTier,
      estimatedUsdCost: accumulator.estimatedUsdCost,
      metadata: options.metadata,
      store,
    },
    () => store
  );

  return { rateLimited: false, result };
}

// ============================================================================
// 5. Owner-Only Live Margin & Cost Telemetry Aggregator
// ============================================================================

export interface AdminBillingTelemetryReport {
  periodDays: number;
  usdToEurRate: number;
  activeSubscriptions: {
    starterMonthly: number;
    starterYearly: number;
    proMonthly: number;
    proYearly: number;
    studioMonthly: number;
    studioYearly: number;
    freeUsers: number;
  };
  estimatedActiveMrrEur: number;
  totalEstimatedApiCostUsd: number;
  totalEstimatedApiCostEur: number;
  estimatedStripeFeesEur: number;
  liveGrossMarginPct: number;
  spendByAction: Array<{
    actionKey: string;
    calls: number;
    creditsBurned: number;
    estimatedUsdCost: number;
  }>;
  spendByModel: Array<{
    modelId: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    estimatedUsdCost: number;
  }>;
  topCostUsers: Array<{
    userId: string;
    planTier: PlanTier;
    creditsBurned: number;
    estimatedUsdCost: number;
  }>;
}

export async function computeAdminBillingTelemetry(params: {
  days?: number;
  usdToEurRate?: number;
  store?: CreditStore;
  now?: Date;
} = {}): Promise<AdminBillingTelemetryReport> {
  const store = params.store ?? getCreditStore();
  const rawDays = Number(params.days ?? 30);
  const periodDays = rawDays === 7 || rawDays === 90 ? rawDays : 30;
  const usdToEurRate =
    params.usdToEurRate !== undefined && Number.isFinite(params.usdToEurRate) && params.usdToEurRate > 0
      ? params.usdToEurRate
      : Number(process.env.USD_TO_EUR_RATE) > 0
        ? Number(process.env.USD_TO_EUR_RATE)
        : 0.9369;

  const now = params.now ?? new Date();
  const sinceIso = new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000).toISOString();

  const [wallets, ledgerEvents] = await Promise.all([
    store.listAllWallets(),
    store.listLedgerEventsSince(sinceIso),
  ]);

  const walletByUser = new Map<string, CreditWalletSnapshot>();
  const activeSubscriptions = {
    starterMonthly: 0,
    starterYearly: 0,
    proMonthly: 0,
    proYearly: 0,
    studioMonthly: 0,
    studioYearly: 0,
    freeUsers: 0,
  };

  let activeMonthlySubsCount = 0;
  let activeYearlySubsCount = 0;

  for (const w of wallets) {
    walletByUser.set(w.userId, w);
    const isActivePaid =
      (w.subscriptionStatus === 'active' || w.subscriptionStatus === 'trialing') &&
      w.planTier !== 'free';

    if (!isActivePaid) {
      activeSubscriptions.freeUsers += 1;
      continue;
    }

    const isYearly = w.billingInterval === 'yearly';
    if (isYearly) activeYearlySubsCount += 1;
    else activeMonthlySubsCount += 1;

    if (w.planTier === 'starter') {
      if (isYearly) activeSubscriptions.starterYearly += 1;
      else activeSubscriptions.starterMonthly += 1;
    } else if (w.planTier === 'pro') {
      if (isYearly) activeSubscriptions.proYearly += 1;
      else activeSubscriptions.proMonthly += 1;
    } else if (w.planTier === 'studio') {
      if (isYearly) activeSubscriptions.studioYearly += 1;
      else activeSubscriptions.studioMonthly += 1;
    }
  }

  const mrrCents =
    activeSubscriptions.starterMonthly * PLAN_CATALOG.starter.monthlyPriceCents +
    activeSubscriptions.starterYearly * PLAN_CATALOG.starter.yearlyEffectiveMonthlyCents +
    activeSubscriptions.proMonthly * PLAN_CATALOG.pro.monthlyPriceCents +
    activeSubscriptions.proYearly * PLAN_CATALOG.pro.yearlyEffectiveMonthlyCents +
    activeSubscriptions.studioMonthly * PLAN_CATALOG.studio.monthlyPriceCents +
    activeSubscriptions.studioYearly * PLAN_CATALOG.studio.yearlyEffectiveMonthlyCents;

  const estimatedActiveMrrEur = Number((mrrCents / 100).toFixed(2));

  // Conservative Stripe EU card fee estimate: 2.9% + €0.25 per monthly charge (amortized /12 for annual)
  const estimatedStripeFeesEur = Number(
    (
      estimatedActiveMrrEur * 0.029 +
      activeMonthlySubsCount * 0.25 +
      activeYearlySubsCount * (0.25 / 12)
    ).toFixed(2)
  );

  const actionAgg = new Map<
    string,
    { actionKey: string; calls: number; creditsBurned: number; estimatedUsdCost: number }
  >();
  const modelAgg = new Map<
    string,
    {
      modelId: string;
      calls: number;
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      estimatedUsdCost: number;
    }
  >();
  const userAgg = new Map<
    string,
    { userId: string; planTier: PlanTier; creditsBurned: number; estimatedUsdCost: number }
  >();

  let totalEstimatedApiCostUsd = 0;

  for (const ev of ledgerEvents) {
    // Settled AND refunded rows both reflect real incurred API spend (refunded burns 0 user credits
    // but still counts toward totalEstimatedApiCostUsd so owner margin reporting flags abuse).
    if (ev.status !== 'settled' && ev.status !== 'refunded') continue;

    const costUsd = Number.isFinite(ev.estimatedUsdCost) ? Math.max(0, ev.estimatedUsdCost) : 0;
    const creditsBurned = ev.status === 'settled' && ev.creditsDelta < 0 ? Math.abs(ev.creditsDelta) : 0;
    totalEstimatedApiCostUsd += costUsd;

    const a = actionAgg.get(ev.actionKey) || {
      actionKey: ev.actionKey,
      calls: 0,
      creditsBurned: 0,
      estimatedUsdCost: 0,
    };
    a.calls += 1;
    a.creditsBurned += creditsBurned;
    a.estimatedUsdCost = Number((a.estimatedUsdCost + costUsd).toFixed(6));
    actionAgg.set(ev.actionKey, a);

    const modelKey = ev.modelId || (ev.scrapecreatorsCalls > 0 ? 'scrapecreators' : 'unknown');
    const m = modelAgg.get(modelKey) || {
      modelId: modelKey,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      estimatedUsdCost: 0,
    };
    m.calls += 1;
    m.inputTokens += Math.max(0, ev.inputTokens || 0);
    m.outputTokens += Math.max(0, ev.outputTokens || 0);
    m.cachedTokens += Math.max(0, ev.cachedTokens || 0);
    m.estimatedUsdCost = Number((m.estimatedUsdCost + costUsd).toFixed(6));
    modelAgg.set(modelKey, m);

    const u = userAgg.get(ev.userId) || {
      userId: ev.userId,
      planTier: walletByUser.get(ev.userId)?.planTier ?? 'free',
      creditsBurned: 0,
      estimatedUsdCost: 0,
    };
    u.creditsBurned += creditsBurned;
    u.estimatedUsdCost = Number((u.estimatedUsdCost + costUsd).toFixed(6));
    userAgg.set(ev.userId, u);
  }

  totalEstimatedApiCostUsd = Number(totalEstimatedApiCostUsd.toFixed(6));
  const totalEstimatedApiCostEur = Number((totalEstimatedApiCostUsd * usdToEurRate).toFixed(4));

  // Normalize API spend to a 30-day run-rate when periodDays != 30 for live MRR gross margin %
  const monthlyApiCostEur =
    periodDays === 30 ? totalEstimatedApiCostEur : totalEstimatedApiCostEur * (30 / periodDays);
  const liveGrossMarginPct =
    estimatedActiveMrrEur > 0
      ? Number(
          (
            ((estimatedActiveMrrEur - estimatedStripeFeesEur - monthlyApiCostEur) /
              estimatedActiveMrrEur) *
            100
          ).toFixed(2)
        )
      : 0;

  const spendByAction = Array.from(actionAgg.values()).sort(
    (a, b) => b.estimatedUsdCost - a.estimatedUsdCost
  );
  const spendByModel = Array.from(modelAgg.values()).sort(
    (a, b) => b.estimatedUsdCost - a.estimatedUsdCost
  );
  const topCostUsers = Array.from(userAgg.values())
    .sort((a, b) => b.estimatedUsdCost - a.estimatedUsdCost)
    .slice(0, 10);

  return {
    periodDays,
    usdToEurRate,
    activeSubscriptions,
    estimatedActiveMrrEur,
    totalEstimatedApiCostUsd,
    totalEstimatedApiCostEur,
    estimatedStripeFeesEur,
    liveGrossMarginPct,
    spendByAction,
    spendByModel,
    topCostUsers,
  };
}

/**
 * Checks whether a user has already paid (settled, negative credits_delta) for a
 * deep breakdown of the same reel within the last `windowDays` (default 7).
 */
export async function hasRecentPaidBreakdownForReel(params: {
  userId: string;
  shortcode: string;
  windowDays?: number;
  store?: CreditStore;
}): Promise<boolean> {
  const normalizedShortcode = String(params.shortcode || '').trim();
  if (!params.userId || !normalizedShortcode) return false;
  const store = params.store || getCreditStore();
  return store.hasRecentPaidBreakdownForReel({
    userId: params.userId,
    shortcode: normalizedShortcode,
    windowDays: params.windowDays ?? BREAKDOWN_CREDIT_WINDOW_DAYS,
  });
}
