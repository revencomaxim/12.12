import express, { type Request, type Response, type Router } from 'express';
import Stripe from 'stripe';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  computeAdminBillingTelemetry,
  computeNextMonthlyResetDate,
  getCreditStore,
  getUserWallet,
  isOwnerUnlimitedEmail,
  type CreditStore,
  type CreditWalletSnapshot,
} from './creditsService.ts';
import {
  getMonthlyCreditCapForTier,
  getPublicBillingCatalog,
  isSubscriptionLookupKey,
  isTopupLookupKey,
  normalizeCheckoutInterval,
  resolveSubscriptionLookupKeyFromInput,
  resolveSubscriptionPlanFromStripe,
  resolveSubscriptionSku,
  resolveTopupPackFromStripe,
  resolveTopupSku,
  type SubscriptionStatus,
} from './planCatalog.ts';
import {
  extractClientIpForAbuseGuard,
  getUserStarterGrantThrottleState,
  isUserEmailVerifiedForCredits,
} from './signupAbuseGuard.ts';
import { getRequestUiLanguage, localizeServerError } from './requestLanguage.ts';

export interface StripeClientLike {
  checkout: {
    sessions: {
      create: (
        params: Stripe.Checkout.SessionCreateParams,
        options?: Stripe.RequestOptions
      ) => Promise<Pick<Stripe.Checkout.Session, 'id' | 'url'>>;
    };
  };
  billingPortal: {
    sessions: {
      create: (
        params: Stripe.BillingPortal.SessionCreateParams,
        options?: Stripe.RequestOptions
      ) => Promise<Pick<Stripe.BillingPortal.Session, 'id' | 'url'>>;
    };
  };
  subscriptions: {
    retrieve: (
      id: string,
      params?: Stripe.SubscriptionRetrieveParams
    ) => Promise<Stripe.Subscription>;
  };
  webhooks: {
    constructEvent: (
      payload: string | Buffer,
      header: string | Buffer | Array<string>,
      secret: string
    ) => Stripe.Event;
  };
}

export interface StripeBillingOptions {
  stripeClient?: StripeClientLike | null;
  store?: CreditStore;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

let cachedStripeClient: Stripe | null = null;
let cachedStripeKeySig = '';

const CHECKOUT_ATTRIBUTION_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'in_app_browser',
] as const;

const TAMPERED_CHECKOUT_PRICE_KEYS = [
  'priceId',
  'stripePriceId',
  'price',
  'priceCents',
  'unitAmount',
  'unitAmountCents',
  'amount',
  'amountCents',
  'credits',
  'monthlyCredits',
  'currency',
] as const;

function sanitizeAttributionValue(raw: unknown, maxLen: number): string {
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.slice(0, maxLen);
}

/**
 * Extracts and sanitizes optional marketing/attribution metadata (`utm_*`, `in_app_browser`)
 * from a Checkout request payload, capping string lengths cleanly for Stripe metadata limits.
 */
export function sanitizeCheckoutAttribution(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const nestedAttribution =
    obj.attribution && typeof obj.attribution === 'object'
      ? (obj.attribution as Record<string, unknown>)
      : null;
  const nestedUtm =
    obj.utm && typeof obj.utm === 'object' ? (obj.utm as Record<string, unknown>) : null;

  const out: Record<string, string> = {};
  for (const key of CHECKOUT_ATTRIBUTION_KEYS) {
    const candidate = obj[key] ?? nestedAttribution?.[key] ?? nestedUtm?.[key];
    const maxLen = key === 'in_app_browser' ? 64 : 120;
    const cleaned = sanitizeAttributionValue(candidate, maxLen);
    if (cleaned) {
      out[key] = cleaned;
    }
  }
  return out;
}

/**
 * Detects forbidden client-supplied price, amount, currency, or credit override fields.
 */
export function hasTamperedClientPriceParams(body: Record<string, unknown>): boolean {
  for (const key of TAMPERED_CHECKOUT_PRICE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined) {
      return true;
    }
  }
  return false;
}

export function isStripeAutomaticTaxEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return String(env.STRIPE_AUTOMATIC_TAX_ENABLED || '').trim().toLowerCase() === 'true';
}

export function getStripeClient(
  env: Record<string, string | undefined> = process.env
): Stripe | null {
  const apiKey = String(env.STRIPE_SECRET_KEY || '').trim();
  if (!apiKey || !/^sk_(test|live)_/.test(apiKey)) {
    return null;
  }
  if (cachedStripeClient && cachedStripeKeySig === apiKey) {
    return cachedStripeClient;
  }
  cachedStripeKeySig = apiKey;
  cachedStripeClient = new Stripe(apiKey);
  return cachedStripeClient;
}

export function resolveSafeAppOrigin(
  req: Request,
  env: Record<string, string | undefined> = process.env
): string {
  const configuredAppUrl = String(env.APP_URL || '').trim();
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // ignore malformed APP_URL
    }
  }

  const originHeader = String(req.header('origin') || '').trim();
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      const host = parsed.hostname.toLowerCase();
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        (host === 'localhost' ||
          host === '127.0.0.1' ||
          host === 'youtumax.com' ||
          host.endsWith('.youtumax.com') ||
          host.endsWith('.up.railway.app'))
      ) {
        return parsed.origin;
      }
    } catch {
      // ignore malformed Origin header
    }
  }

  const hostHeader = String(req.header('x-forwarded-host') || req.header('host') || '')
    .split(',')[0]
    .trim();
  const protoHeader = String(req.header('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (hostHeader) {
    const safeProto = protoHeader === 'http' ? 'http' : 'https';
    try {
      const parsed = new URL(`${safeProto}://${hostHeader}`);
      return parsed.origin;
    } catch {
      // fallback below
    }
  }

  return 'http://localhost:3000';
}

function normalizeStripeSubscriptionStatus(raw: string | null | undefined): SubscriptionStatus {
  switch (raw) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
    case 'paused':
      return 'canceled';
    default:
      return 'none';
  }
}

function extractStripeId(
  value: string | { id?: string | null } | null | undefined
): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'object' && typeof value.id === 'string') {
    return value.id.trim() || null;
  }
  return null;
}

function extractSubscriptionPeriodEnd(sub: Stripe.Subscription): Date | null {
  const legacyPeriodEnd = (sub as unknown as { current_period_end?: unknown }).current_period_end;
  if (typeof legacyPeriodEnd === 'number' && Number.isFinite(legacyPeriodEnd) && legacyPeriodEnd > 0) {
    return new Date(legacyPeriodEnd * 1000);
  }
  const firstItem = sub.items?.data?.[0] as
    | (Stripe.SubscriptionItem & { current_period_end?: number })
    | undefined;
  if (
    firstItem &&
    typeof firstItem.current_period_end === 'number' &&
    Number.isFinite(firstItem.current_period_end) &&
    firstItem.current_period_end > 0
  ) {
    return new Date(firstItem.current_period_end * 1000);
  }
  return null;
}

function extractInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const legacySub = (invoice as unknown as { subscription?: string | { id?: string } | null })
    .subscription;
  const fromLegacy = extractStripeId(legacySub);
  if (fromLegacy) return fromLegacy;

  const parentSub = invoice.parent?.subscription_details?.subscription;
  return extractStripeId(parentSub as string | { id?: string } | null | undefined);
}

function extractSubscriptionPriceDetails(sub: Stripe.Subscription): {
  priceId: string | null;
  lookupKey: string | null;
  productPlanTier: string | null;
  recurringInterval: string | null;
} {
  const firstItem = sub.items?.data?.[0];
  const price = firstItem?.price;
  const priceId = price?.id || null;
  const lookupKey = price?.lookup_key || null;
  const recurringInterval = price?.recurring?.interval || null;
  let productPlanTier: string | null = null;
  if (price?.product && typeof price.product === 'object' && !('deleted' in price.product && price.product.deleted)) {
    const prod = price.product as Stripe.Product;
    productPlanTier = prod.metadata?.plan_tier || null;
  }
  return { priceId, lookupKey, productPlanTier, recurringInterval };
}

function formatPublicWallet(wallet: CreditWalletSnapshot) {
  return {
    userId: wallet.userId,
    planTier: wallet.planTier,
    effectivePlanTier: wallet.effectivePlanTier ?? wallet.planTier,
    isReverseTrial: Boolean(wallet.isReverseTrial),
    trialEndsAt: wallet.trialEndsAt ?? null,
    trialDaysRemaining: wallet.trialDaysRemaining ?? 0,
    billingInterval: wallet.billingInterval,
    subscriptionStatus: wallet.subscriptionStatus,
    monthlyCredits: wallet.monthlyCredits,
    monthlyCreditCap: wallet.monthlyCreditCap,
    topupCredits: wallet.topupCredits,
    totalCredits: wallet.totalCredits,
    currentPeriodEnd: wallet.currentPeriodEnd,
    nextCreditResetAt: wallet.nextCreditResetAt,
    isUnlimitedOwner: wallet.isUnlimitedOwner,
    brainMaxToolSteps: wallet.brainMaxToolSteps,
    hasStripeCustomer: Boolean(wallet.stripeCustomerId),
    hasActiveSubscription:
      wallet.subscriptionStatus === 'active' || wallet.subscriptionStatus === 'trialing',
    updatedAt: wallet.updatedAt,
  };
}

async function resolveUserIdForStripeObject(params: {
  store: CreditStore;
  explicitUserId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCustomerId?: string | null;
}): Promise<string | null> {
  const explicit = typeof params.explicitUserId === 'string' ? params.explicitUserId.trim() : '';
  if (explicit) return explicit;

  if (params.stripeSubscriptionId) {
    const bySub = await params.store.findUserIdByStripeSubscriptionId(params.stripeSubscriptionId);
    if (bySub) return bySub;
  }

  if (params.stripeCustomerId) {
    const byCustomer = await params.store.findUserIdByStripeCustomerId(params.stripeCustomerId);
    if (byCustomer) return byCustomer;
  }

  return null;
}

async function fetchFreshSubscription(
  stripe: StripeClientLike,
  subscriptionId: string,
  fallback?: Stripe.Subscription
): Promise<Stripe.Subscription | null> {
  try {
    return await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['items.data.price.product'],
    });
  } catch (err) {
    if (fallback) return fallback;
    throw err;
  }
}

export async function processStripeWebhookEvent(params: {
  event: Stripe.Event;
  stripe: StripeClientLike;
  store: CreditStore;
  env?: Record<string, string | undefined>;
  now?: Date;
}): Promise<{ duplicate: boolean; handled: boolean; eventType: string }> {
  const env = params.env ?? process.env;
  const now = params.now ?? new Date();
  const { event, stripe, store } = params;

  const claimed = await store.claimStripeWebhookEvent({
    eventId: event.id,
    eventType: event.type,
    status: 'processing',
  });
  if (!claimed) {
    return { duplicate: true, handled: false, eventType: event.type };
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const stripeCustomerId = extractStripeId(session.customer as string | { id?: string } | null);
        const stripeSubscriptionId = extractStripeId(
          session.subscription as string | { id?: string } | null
        );
        const userId = await resolveUserIdForStripeObject({
          store,
          explicitUserId: session.client_reference_id || session.metadata?.userId || null,
          stripeSubscriptionId,
          stripeCustomerId,
        });

        if (!userId) {
          break;
        }

        if (stripeCustomerId) {
          await store.linkStripeCustomer(userId, stripeCustomerId);
        }

        const kind = session.metadata?.kind;
        if (session.mode === 'payment' || kind === 'topup') {
          if (
            session.payment_status === 'paid' ||
            session.payment_status === 'no_payment_required'
          ) {
            const pack = resolveTopupPackFromStripe(
              {
                lookupKey: session.metadata?.lookupKey || null,
                priceId: session.metadata?.priceId || null,
              },
              env
            );
            if (pack) {
              await store.grantTopupCredits({
                userId,
                credits: pack.credits,
                idempotencyKey: `stripe_topup:${session.id}`,
                stripeCustomerId,
                metadata: {
                  stripeEventId: event.id,
                  checkoutSessionId: session.id,
                  lookupKey: pack.lookupKey,
                  unitAmountCents: pack.unitAmountCents,
                  amountTotalCents:
                    typeof session.amount_total === 'number' ? session.amount_total : null,
                  paymentStatus: session.payment_status,
                  currency: pack.currency,
                },
                now,
              });
            }
          }
          break;
        }

        if (session.mode === 'subscription' && stripeSubscriptionId) {
          const freshSub = await fetchFreshSubscription(stripe, stripeSubscriptionId);
          if (freshSub) {
            const details = extractSubscriptionPriceDetails(freshSub);
            const plan = resolveSubscriptionPlanFromStripe(
              {
                priceId: details.priceId,
                lookupKey: details.lookupKey || session.metadata?.lookupKey || null,
                productPlanTier: details.productPlanTier || freshSub.metadata?.planTier || null,
                recurringInterval: details.recurringInterval,
              },
              env
            );
            const normalizedStatus = normalizeStripeSubscriptionStatus(freshSub.status);
            const periodEnd = extractSubscriptionPeriodEnd(freshSub);
            const nextResetAt =
              normalizedStatus === 'active' || normalizedStatus === 'trialing'
                ? computeNextMonthlyResetDate(now, periodEnd)
                : null;

            if (plan) {
              const existingWallet = await store.getOrCreateWallet({ userId, now });
              const shouldInitializeCredits =
                normalizedStatus === 'active' && existingWallet.monthlyCredits === 0;
              await store.applySubscriptionState({
                userId,
                planTier: plan.planTier,
                billingInterval: plan.billingInterval,
                subscriptionStatus: normalizedStatus,
                monthlyCreditCap: plan.monthlyCredits,
                stripeCustomerId:
                  extractStripeId(freshSub.customer as string | { id?: string } | null) ||
                  stripeCustomerId,
                stripeSubscriptionId: freshSub.id,
                currentPeriodEnd: periodEnd,
                nextCreditResetAt: nextResetAt,
                resetMonthlyCredits: shouldInitializeCredits,
                zeroMonthlyCredits: normalizedStatus === 'canceled',
                idempotencyKey: `stripe_checkout_sub:${session.id}`,
                actionKey: 'checkout_subscription_linked',
                metadata: {
                  stripeEventId: event.id,
                  checkoutSessionId: session.id,
                  lookupKey: plan.lookupKey,
                },
                now,
              });
            }
          }
        }
        break;
      }

      case 'invoice.payment_succeeded':
      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        const stripeSubscriptionId = extractInvoiceSubscriptionId(invoice);
        const stripeCustomerId = extractStripeId(invoice.customer as string | { id?: string } | null);
        if (!stripeSubscriptionId) {
          break;
        }

        const freshSub = await fetchFreshSubscription(stripe, stripeSubscriptionId);
        if (!freshSub) break;

        const parentMetaUserId = invoice.parent?.subscription_details?.metadata?.userId || null;
        const userId = await resolveUserIdForStripeObject({
          store,
          explicitUserId: freshSub.metadata?.userId || parentMetaUserId,
          stripeSubscriptionId: freshSub.id,
          stripeCustomerId:
            extractStripeId(freshSub.customer as string | { id?: string } | null) ||
            stripeCustomerId,
        });
        if (!userId) break;

        const details = extractSubscriptionPriceDetails(freshSub);
        const plan = resolveSubscriptionPlanFromStripe(
          {
            priceId: details.priceId,
            lookupKey: details.lookupKey || freshSub.metadata?.lookupKey || null,
            productPlanTier: details.productPlanTier || freshSub.metadata?.planTier || null,
            recurringInterval: details.recurringInterval,
          },
          env
        );
        if (!plan) break;

        const periodEnd = extractSubscriptionPeriodEnd(freshSub);
        const nextResetAt = computeNextMonthlyResetDate(now, periodEnd);

        await store.applySubscriptionState({
          userId,
          planTier: plan.planTier,
          billingInterval: plan.billingInterval,
          subscriptionStatus: 'active',
          monthlyCreditCap: plan.monthlyCredits,
          stripeCustomerId:
            extractStripeId(freshSub.customer as string | { id?: string } | null) ||
            stripeCustomerId,
          stripeSubscriptionId: freshSub.id,
          currentPeriodEnd: periodEnd,
          nextCreditResetAt: nextResetAt,
          resetMonthlyCredits: true,
          zeroMonthlyCredits: false,
          idempotencyKey: `stripe_invoice_paid:${invoice.id}`,
          actionKey: 'invoice_paid_monthly_grant',
          metadata: {
            stripeEventId: event.id,
            invoiceId: invoice.id,
            lookupKey: plan.lookupKey,
            amountPaidCents: invoice.amount_paid,
            currency: invoice.currency,
          },
          now,
        });
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const stripeSubscriptionId = extractInvoiceSubscriptionId(invoice);
        const stripeCustomerId = extractStripeId(invoice.customer as string | { id?: string } | null);

        let freshSub: Stripe.Subscription | null = null;
        if (stripeSubscriptionId) {
          freshSub = await fetchFreshSubscription(stripe, stripeSubscriptionId).catch(() => null);
        }

        const parentMetaUserId = invoice.parent?.subscription_details?.metadata?.userId || null;
        const userId = await resolveUserIdForStripeObject({
          store,
          explicitUserId: freshSub?.metadata?.userId || parentMetaUserId,
          stripeSubscriptionId,
          stripeCustomerId,
        });
        if (!userId) break;

        const existingWallet = await store.getOrCreateWallet({ userId, now });
        await store.applySubscriptionState({
          userId,
          planTier: existingWallet.planTier,
          billingInterval: existingWallet.billingInterval,
          subscriptionStatus: 'past_due',
          monthlyCreditCap: existingWallet.monthlyCreditCap,
          stripeCustomerId: stripeCustomerId || existingWallet.stripeCustomerId,
          stripeSubscriptionId: stripeSubscriptionId || existingWallet.stripeSubscriptionId,
          currentPeriodEnd: existingWallet.currentPeriodEnd,
          // Stops automatic monthly resets while payment is past_due; preserves existing topup_credits!
          nextCreditResetAt: null,
          resetMonthlyCredits: false,
          zeroMonthlyCredits: false,
          idempotencyKey: `stripe_invoice_failed:${invoice.id}`,
          actionKey: 'invoice_payment_failed',
          metadata: {
            stripeEventId: event.id,
            invoiceId: invoice.id,
          },
          now,
        });
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const isCreatedEvent = event.type === 'customer.subscription.created';
        const eventSub = event.data.object as Stripe.Subscription;
        const freshSub =
          (await fetchFreshSubscription(stripe, eventSub.id, eventSub)) ?? eventSub;
        const stripeCustomerId = extractStripeId(
          freshSub.customer as string | { id?: string } | null
        );
        const userId = await resolveUserIdForStripeObject({
          store,
          explicitUserId: freshSub.metadata?.userId || null,
          stripeSubscriptionId: freshSub.id,
          stripeCustomerId,
        });
        if (!userId) break;

        const normalizedStatus = normalizeStripeSubscriptionStatus(freshSub.status);
        if (normalizedStatus === 'canceled') {
          await store.applySubscriptionState({
            userId,
            planTier: 'free',
            billingInterval: 'none',
            subscriptionStatus: 'canceled',
            monthlyCreditCap: 0,
            stripeCustomerId,
            stripeSubscriptionId: freshSub.id,
            currentPeriodEnd: null,
            nextCreditResetAt: null,
            resetMonthlyCredits: false,
            zeroMonthlyCredits: true,
            idempotencyKey: `stripe_sub_canceled:${event.id}`,
            actionKey: 'subscription_canceled',
            metadata: { stripeEventId: event.id, subscriptionId: freshSub.id },
            now,
          });
          break;
        }

        const existingWallet = await store.getOrCreateWallet({ userId, now });
        const details = extractSubscriptionPriceDetails(freshSub);
        const plan = resolveSubscriptionPlanFromStripe(
          {
            priceId: details.priceId,
            lookupKey: details.lookupKey || freshSub.metadata?.lookupKey || null,
            productPlanTier: details.productPlanTier || freshSub.metadata?.planTier || null,
            recurringInterval: details.recurringInterval,
          },
          env
        );

        const nextTier = plan ? plan.planTier : existingWallet.planTier;
        const nextInterval = plan ? plan.billingInterval : existingWallet.billingInterval;
        const nextCap = plan ? plan.monthlyCredits : getMonthlyCreditCapForTier(nextTier);
        const periodEnd = extractSubscriptionPeriodEnd(freshSub);
        let nextResetAt: Date | null = null;
        if (normalizedStatus === 'active' || normalizedStatus === 'trialing') {
          if (existingWallet.nextCreditResetAt) {
            const existingReset = new Date(existingWallet.nextCreditResetAt);
            nextResetAt =
              periodEnd && existingReset.getTime() > periodEnd.getTime()
                ? new Date(periodEnd.getTime())
                : existingReset;
          } else {
            nextResetAt = computeNextMonthlyResetDate(now, periodEnd);
          }
        }

        const shouldInitializeCredits =
          isCreatedEvent && normalizedStatus === 'active' && existingWallet.monthlyCredits === 0;

        await store.applySubscriptionState({
          userId,
          planTier: nextTier,
          billingInterval: nextInterval,
          subscriptionStatus: normalizedStatus,
          monthlyCreditCap: nextCap,
          stripeCustomerId,
          stripeSubscriptionId: freshSub.id,
          currentPeriodEnd: periodEnd,
          nextCreditResetAt: nextResetAt,
          resetMonthlyCredits: shouldInitializeCredits,
          zeroMonthlyCredits: false,
          idempotencyKey: isCreatedEvent
            ? `stripe_sub_created:${freshSub.id}`
            : `stripe_sub_updated:${event.id}`,
          actionKey: isCreatedEvent ? 'subscription_created' : 'subscription_updated',
          metadata: {
            stripeEventId: event.id,
            subscriptionId: freshSub.id,
            planTier: nextTier,
            billingInterval: nextInterval,
            status: normalizedStatus,
          },
          now,
        });
        break;
      }

      case 'customer.subscription.deleted': {
        const eventSub = event.data.object as Stripe.Subscription;
        const freshSub =
          (await fetchFreshSubscription(stripe, eventSub.id, eventSub).catch(() => eventSub)) ??
          eventSub;
        const stripeCustomerId = extractStripeId(
          freshSub.customer as string | { id?: string } | null
        );
        const userId = await resolveUserIdForStripeObject({
          store,
          explicitUserId: freshSub.metadata?.userId || eventSub.metadata?.userId || null,
          stripeSubscriptionId: freshSub.id,
          stripeCustomerId,
        });
        if (!userId) break;

        // Downgrades to free, zeroes monthly_credits, preserves remaining topup_credits untouched!
        await store.applySubscriptionState({
          userId,
          planTier: 'free',
          billingInterval: 'none',
          subscriptionStatus: 'canceled',
          monthlyCreditCap: 0,
          stripeCustomerId,
          stripeSubscriptionId: freshSub.id,
          currentPeriodEnd: null,
          nextCreditResetAt: null,
          resetMonthlyCredits: false,
          zeroMonthlyCredits: true,
          idempotencyKey: `stripe_sub_deleted:${freshSub.id}`,
          actionKey: 'subscription_deleted',
          metadata: {
            stripeEventId: event.id,
            subscriptionId: freshSub.id,
          },
          now,
        });
        break;
      }

      default:
        break;
    }

    await store.markStripeWebhookEventStatus(event.id, 'processed');
    return { duplicate: false, handled: true, eventType: event.type };
  } catch (err) {
    // Release claim so Stripe can safely retry transient failures
    await store.releaseStripeWebhookEventClaim(event.id).catch(() => {});
    throw err;
  }
}

/**
 * Raw-body Express handler for `POST /api/billing/webhook`.
 * MUST be mounted with `express.raw({ type: 'application/json' })` BEFORE `express.json()`.
 */
export function createStripeWebhookHandler(options: StripeBillingOptions = {}) {
  return async (req: Request, res: Response) => {
    const env = options.env ?? process.env;
    const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || '').trim();
    const stripe = options.stripeClient ?? getStripeClient(env);

    if (!webhookSecret || !stripe) {
      return res.status(503).json({
        error: 'Stripe webhook is not configured on this server.',
      });
    }

    const signatureHeader = req.headers['stripe-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    if (!signature) {
      return res.status(400).json({ error: 'Missing Stripe-Signature header.' });
    }

    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : typeof req.body === 'string'
        ? Buffer.from(req.body, 'utf8')
        : null;

    if (!rawBody) {
      return res.status(400).json({
        error: 'Raw request body required for Stripe webhook verification.',
      });
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Signature verification failed';
      return res.status(400).json({ error: `Invalid Stripe webhook signature: ${msg}` });
    }

    try {
      const store = options.store ?? getCreditStore();
      const outcome = await processStripeWebhookEvent({
        event,
        stripe,
        store,
        env,
        now: options.now ? options.now() : new Date(),
      });
      return res.status(200).json({
        received: true,
        duplicate: outcome.duplicate,
        eventType: outcome.eventType,
      });
    } catch (err) {
      console.error('[stripe-webhook] Processing failed:', err);
      return res.status(500).json({ error: 'Failed to process Stripe webhook event.' });
    }
  };
}

/**
 * Authenticated Express router mounted at `/api/billing`:
 * - GET /api/billing/status
 * - POST /api/billing/checkout
 * - POST /api/billing/portal
 */
const GENERIC_BILLING_UNAVAILABLE_MESSAGE =
  'Billing service temporarily unavailable. Please try again.';

export function createStripeBillingRouter(options: StripeBillingOptions = {}): Router {
  const router = express.Router();

  router.get('/status', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const env = options.env ?? process.env;
      const store = options.store ?? getCreditStore();
      const userId = String(req.user?.uid || req.verifiedActor?.uid || '').trim();
      const email = req.user?.email || req.verifiedActor?.email || null;

      if (!userId) {
        return res
          .status(401)
          .json(
            localizeServerError(
              'BILLING_UNAUTHORIZED',
              getRequestUiLanguage(req),
              'Unauthorized: Sign in required.'
            )
          );
      }

      const clientIp = extractClientIpForAbuseGuard(req);
      const now = options.now ? options.now() : new Date();
      const wallet = await getUserWallet({
        userId,
        email,
        accountCreatedAt: req.user?.created_at ?? null,
        clientIp,
        now,
        store,
        env,
      });
      const recentLedger = await store.listRecentLedgerEvents(userId, 20);
      const catalog = getPublicBillingCatalog(env);
      const stripe = options.stripeClient ?? getStripeClient(env);
      const throttleState = getUserStarterGrantThrottleState(userId, now.getTime());
      const emailVerified = isUserEmailVerifiedForCredits(req.user);

      return res.status(200).json({
        wallet: formatPublicWallet({
          ...wallet,
          isUnlimitedOwner: wallet.isUnlimitedOwner || isOwnerUnlimitedEmail(email, env),
        }),
        recentLedger,
        catalog,
        stripeConfigured: Boolean(stripe),
        automaticTaxEnabled: isStripeAutomaticTaxEnabled(env),
        starterGrantThrottled: throttleState.starterGrantThrottled,
        starterGrantNotice: throttleState.starterGrantNotice,
        emailVerified,
      });
    } catch (err) {
      console.error('[billing] Failed to fetch billing status:', err);
      return res
        .status(500)
        .json(
          localizeServerError(
            'BILLING_UNAVAILABLE',
            getRequestUiLanguage(req),
            GENERIC_BILLING_UNAVAILABLE_MESSAGE
          )
        );
    }
  });

  router.post('/checkout', requireAuth, async (req: AuthRequest, res: Response) => {
    const uiLang = getRequestUiLanguage(req);
    try {
      const env = options.env ?? process.env;
      const store = options.store ?? getCreditStore();
      const stripe = options.stripeClient ?? getStripeClient(env);

      if (!stripe) {
        return res
          .status(503)
          .json(
            localizeServerError(
              'STRIPE_NOT_CONFIGURED',
              uiLang,
              'Stripe billing is not configured on this server (missing STRIPE_SECRET_KEY).'
            )
          );
      }

      const userId = String(req.user?.uid || req.verifiedActor?.uid || '').trim();
      const email = req.user?.email || req.verifiedActor?.email || undefined;
      if (!userId) {
        return res
          .status(401)
          .json(
            localizeServerError('BILLING_UNAUTHORIZED', uiLang, 'Unauthorized: Sign in required.')
          );
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;

      if (hasTamperedClientPriceParams(body)) {
        return res
          .status(400)
          .json(
            localizeServerError(
              'INVALID_CHECKOUT_PARAMETERS',
              uiLang,
              'Client-supplied price, amount, or credit overrides are not permitted.'
            )
          );
      }

      const inferredSubscription =
        body.kind === undefined && (body.planId !== undefined || body.tier !== undefined);
      const kind =
        body.kind === 'subscription' || body.kind === 'topup'
          ? body.kind
          : inferredSubscription
            ? 'subscription'
            : null;

      if (!kind) {
        return res
          .status(400)
          .json(
            localizeServerError(
              'INVALID_CHECKOUT_REQUEST',
              uiLang,
              'Invalid checkout request. Please select a valid plan or credit pack.'
            )
          );
      }

      let resolvedLookupKey = '';
      if (kind === 'subscription') {
        const derived = resolveSubscriptionLookupKeyFromInput({
          lookupKey: body.lookupKey,
          planId: body.planId,
          tier: body.tier,
          interval: body.interval,
          billingInterval: body.billingInterval,
        });
        if (!derived) {
          return res
            .status(400)
            .json(
              localizeServerError(
                'UNSUPPORTED_SUBSCRIPTION_PLAN',
                uiLang,
                'Unsupported subscription plan or billing interval.'
              )
            );
        }
        // Guard against contradictory lookupKey + explicit interval
        if (body.interval !== undefined || body.billingInterval !== undefined) {
          const explicitInterval = normalizeCheckoutInterval(body.interval ?? body.billingInterval);
          if (!explicitInterval) {
            return res
              .status(400)
              .json(
                localizeServerError(
                  'UNSUPPORTED_BILLING_INTERVAL',
                  uiLang,
                  'Unsupported billing interval. Choose monthly or yearly.'
                )
              );
          }
          const expectedSuffix = explicitInterval === 'yearly' ? '_yearly' : '_monthly';
          if (!derived.endsWith(expectedSuffix)) {
            return res
              .status(400)
              .json(
                localizeServerError(
                  'BILLING_INTERVAL_CONFLICT',
                  uiLang,
                  `Billing interval "${explicitInterval}" conflicts with the selected plan.`,
                  { interval: explicitInterval, lookupKey: derived }
                )
              );
          }
        }
        resolvedLookupKey = derived;
      } else {
        const rawTopupKey = typeof body.lookupKey === 'string' ? body.lookupKey.trim() : '';
        if (!rawTopupKey || !isTopupLookupKey(rawTopupKey)) {
          return res
            .status(400)
            .json(
              localizeServerError(
                'UNSUPPORTED_TOPUP_PACK',
                uiLang,
                'Unsupported credit top-up pack.',
                { lookupKey: rawTopupKey || '(empty)' }
              )
            );
        }
        resolvedLookupKey = rawTopupKey;
      }

      const sku =
        kind === 'subscription'
          ? resolveSubscriptionSku(resolvedLookupKey, env)
          : resolveTopupSku(resolvedLookupKey, env);

      if (!sku) {
        const intervalShort =
          kind === 'subscription'
            ? resolvedLookupKey.endsWith('_yearly')
              ? 'year'
              : 'month'
            : undefined;
        return res.status(503).json({
          ...localizeServerError(
            'STRIPE_PRICE_NOT_CONFIGURED',
            uiLang,
            `Stripe Price ID for "${resolvedLookupKey}" is not configured on this server.`,
            { lookupKey: resolvedLookupKey }
          ),
          lookupKey: resolvedLookupKey,
          ...(intervalShort ? { interval: intervalShort } : {}),
        });
      }

      const wallet = await getUserWallet({
        userId,
        email,
        now: options.now ? options.now() : new Date(),
        store,
      });

      const origin = resolveSafeAppOrigin(req, env);
      const automaticTaxEnabled = isStripeAutomaticTaxEnabled(env);
      const attribution = sanitizeCheckoutAttribution(body);
      const stripeIntervalShort =
        sku.kind === 'subscription'
          ? sku.billingInterval === 'yearly'
            ? 'year'
            : 'month'
          : undefined;

      const sessionParams: Stripe.Checkout.SessionCreateParams = {
        mode: kind === 'subscription' ? 'subscription' : 'payment',
        line_items: [{ price: sku.stripePriceId, quantity: 1 }],
        client_reference_id: userId,
        metadata: {
          ...attribution,
          userId,
          kind,
          lookupKey: sku.lookupKey,
          priceId: sku.stripePriceId,
          ...(sku.kind === 'subscription'
            ? {
                planId: sku.planTier,
                planTier: sku.planTier,
                billingInterval: sku.billingInterval,
                interval: stripeIntervalShort!,
              }
            : {}),
        },
        success_url: `${origin}/?billing=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/?billing=canceled`,
        allow_promotion_codes: true,
        tax_id_collection: { enabled: true },
        ...(wallet.stripeCustomerId
          ? {
              customer: wallet.stripeCustomerId,
              customer_update: { name: 'auto' as const, address: 'auto' as const },
            }
          : {
              ...(email ? { customer_email: email } : {}),
              ...(kind === 'topup' ? { customer_creation: 'always' as const } : {}),
            }),
        ...(sku.kind === 'subscription'
          ? {
              subscription_data: {
                metadata: {
                  ...attribution,
                  userId,
                  kind: 'subscription',
                  lookupKey: sku.lookupKey,
                  planId: sku.planTier,
                  planTier: sku.planTier,
                  billingInterval: sku.billingInterval,
                  interval: stripeIntervalShort!,
                },
              },
            }
          : {
              invoice_creation: { enabled: true },
            }),
        ...(automaticTaxEnabled
          ? {
              automatic_tax: { enabled: true },
            }
          : {}),
      };

      const rawIdemHeader = String(req.header('x-idempotency-key') || '').trim();
      const requestOptions: Stripe.RequestOptions | undefined = rawIdemHeader
        ? {
            idempotencyKey: `checkout:${userId}:${kind}:${resolvedLookupKey}:${rawIdemHeader.slice(0, 64)}`,
          }
        : undefined;

      const session = await stripe.checkout.sessions.create(sessionParams, requestOptions);
      if (!session.url) {
        return res
          .status(502)
          .json(
            localizeServerError(
              'STRIPE_CHECKOUT_URL_MISSING',
              uiLang,
              'Stripe did not return a hosted Checkout URL. Please try again.'
            )
          );
      }

      return res.status(200).json({
        url: session.url,
        sessionId: session.id,
      });
    } catch (err) {
      console.error('[billing] Failed to create Checkout Session:', err);
      return res
        .status(500)
        .json(
          localizeServerError(
            'BILLING_UNAVAILABLE',
            uiLang,
            GENERIC_BILLING_UNAVAILABLE_MESSAGE
          )
        );
    }
  });

  router.post('/portal', requireAuth, async (req: AuthRequest, res: Response) => {
    const uiLang = getRequestUiLanguage(req);
    try {
      const env = options.env ?? process.env;
      const store = options.store ?? getCreditStore();
      const stripe = options.stripeClient ?? getStripeClient(env);

      if (!stripe) {
        return res
          .status(503)
          .json(
            localizeServerError(
              'STRIPE_NOT_CONFIGURED',
              uiLang,
              'Stripe billing is not configured on this server (missing STRIPE_SECRET_KEY).'
            )
          );
      }

      const userId = String(req.user?.uid || req.verifiedActor?.uid || '').trim();
      const email = req.user?.email || req.verifiedActor?.email || undefined;
      if (!userId) {
        return res
          .status(401)
          .json(
            localizeServerError('BILLING_UNAUTHORIZED', uiLang, 'Unauthorized: Sign in required.')
          );
      }

      const wallet = await getUserWallet({
        userId,
        email,
        now: options.now ? options.now() : new Date(),
        store,
      });

      if (!wallet.stripeCustomerId) {
        return res
          .status(400)
          .json(
            localizeServerError(
              'NO_STRIPE_CUSTOMER',
              uiLang,
              'No billing profile found yet. Subscribe or buy a credit pack first.'
            )
          );
      }

      const origin = resolveSafeAppOrigin(req, env);
      const returnUrl = `${origin}/app`;

      const portalParams: Stripe.BillingPortal.SessionCreateParams = {
        customer: wallet.stripeCustomerId,
        return_url: returnUrl,
        ...(env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID?.trim()
          ? { configuration: env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID.trim() }
          : {}),
      };

      const portalSession = await stripe.billingPortal.sessions.create(portalParams);
      if (!portalSession.url) {
        return res
          .status(502)
          .json(
            localizeServerError(
              'STRIPE_PORTAL_URL_MISSING',
              uiLang,
              'Stripe did not return a Billing Portal URL. Please try again.'
            )
          );
      }

      return res.status(200).json({ url: portalSession.url });
    } catch (err) {
      console.error('[billing] Failed to create Billing Portal session:', err);
      return res
        .status(500)
        .json(
          localizeServerError(
            'BILLING_UNAVAILABLE',
            uiLang,
            GENERIC_BILLING_UNAVAILABLE_MESSAGE
          )
        );
    }
  });

  // Defensive catch-all so no uncaught Postgres/pooler/tenant error leaks raw internals from /api/billing/*
  router.use((err: unknown, req: AuthRequest, res: Response, _next: express.NextFunction) => {
    console.error('[billing] Unhandled billing route error:', err);
    if (res.headersSent) return;
    res
      .status(500)
      .json(
        localizeServerError(
          'BILLING_UNAVAILABLE',
          getRequestUiLanguage(req),
          GENERIC_BILLING_UNAVAILABLE_MESSAGE
        )
      );
  });

  return router;
}

/**
 * Owner-only live margin & cost telemetry handler mounted at `GET /api/admin/billing-telemetry`.
 * Strictly gated by `isUnlimitedOwner` / `OWNER_UNLIMITED_EMAILS` — returns 403 for all non-owners.
 */
export function createAdminBillingTelemetryHandler(options: StripeBillingOptions = {}) {
  return async (req: AuthRequest, res: Response) => {
    const uiLang = getRequestUiLanguage(req);
    try {
      const env = options.env ?? process.env;
      const store = options.store ?? getCreditStore();
      const userId = String(req.user?.uid || req.verifiedActor?.uid || '').trim();
      const email = req.user?.email || req.verifiedActor?.email || null;

      if (!userId) {
        return res
          .status(401)
          .json(
            localizeServerError('BILLING_UNAUTHORIZED', uiLang, 'Unauthorized: Sign in required.')
          );
      }

      const ownerByEmail = isOwnerUnlimitedEmail(email, env);
      let isOwner = ownerByEmail;
      if (!isOwner) {
        const wallet = await getUserWallet({ userId, email, store });
        isOwner = Boolean(wallet.isUnlimitedOwner);
      }

      if (!isOwner) {
        return res
          .status(403)
          .json(
            localizeServerError(
              'OWNER_ONLY',
              uiLang,
              'Forbidden: Owner billing telemetry access required.'
            )
          );
      }

      const rawDays = Number(req.query?.days ?? 30);
      const days = rawDays === 7 || rawDays === 90 ? rawDays : 30;
      const usdToEurRate =
        Number(env.USD_TO_EUR_RATE) > 0 ? Number(env.USD_TO_EUR_RATE) : 0.9369;

      const report = await computeAdminBillingTelemetry({
        days,
        usdToEurRate,
        store,
        now: options.now ? options.now() : new Date(),
      });

      return res.status(200).json(report);
    } catch (err) {
      console.error('[admin/billing-telemetry] Failed to compute telemetry:', err);
      return res
        .status(500)
        .json(
          localizeServerError(
            'ADMIN_TELEMETRY_FAILED',
            uiLang,
            'Failed to load admin billing telemetry.'
          )
        );
    }
  };
}
