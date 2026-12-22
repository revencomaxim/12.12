import type { PaidPublicPlanTier, PublicBillingCycle } from './publicPricingCatalog.ts';
import {
  detectInAppBrowser as detectInAppBrowserInfo,
  getInAppBrowserAttributionValue,
  type InAppBrowserAttributionValue,
} from './inAppBrowser.ts';

export type CheckoutBillingInterval = 'month' | 'year';

export const ATTRIBUTION_STORAGE_KEY = 'youtumax_attribution_v1';
export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const PENDING_CHECKOUT_V1_STORAGE_KEY = 'youtumax_pending_checkout_v1';
export const PENDING_CHECKOUT_TTL_MS = 30 * 60 * 1000;

export const LEGACY_SELECTED_PLAN_STORAGE_KEY = 'youtumax_selected_plan';
export const LEGACY_PENDING_CHECKOUT_STORAGE_KEY = 'youtumax_pending_checkout_plan';

const MAX_UTM_VALUE_LENGTH = 120;

export interface MinimalStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface LandingAttributionPayload {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  in_app_browser?: InAppBrowserAttributionValue;
}

export interface StoredLandingAttribution extends LandingAttributionPayload {
  capturedAt: number;
}

export interface PendingCheckoutPlanV1 {
  planId: PaidPublicPlanTier;
  interval: CheckoutBillingInterval;
  createdAt: number;
}

function getDefaultLocalStorage(): MinimalStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getDefaultSessionStorage(): MinimalStorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function sanitizeUtmValue(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, MAX_UTM_VALUE_LENGTH);
}

export function isPaidCheckoutPlanId(value: unknown): value is PaidPublicPlanTier {
  return value === 'starter' || value === 'pro' || value === 'studio';
}

export function normalizeCheckoutPlanId(value: unknown): PaidPublicPlanTier | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().toLowerCase();
  if (clean === 'creator' || clean === 'starter') return 'starter';
  if (clean === 'pro') return 'pro';
  if (clean === 'studio') return 'studio';
  return null;
}

export function billingCycleToInterval(cycle: PublicBillingCycle): CheckoutBillingInterval {
  return cycle === 'monthly' ? 'month' : 'year';
}

export function intervalToBillingCycle(
  interval: string | null | undefined
): PublicBillingCycle {
  const clean = (interval || '').trim().toLowerCase();
  return clean === 'month' || clean === 'monthly' ? 'monthly' : 'yearly';
}

export function detectInAppBrowser(userAgent?: string): boolean {
  return detectInAppBrowserInfo(userAgent).isInApp;
}

function normalizeStoredInAppBrowserValue(raw: unknown): InAppBrowserAttributionValue | undefined {
  if (raw === 'instagram' || raw === 'tiktok' || raw === 'facebook' || raw === 'false') {
    return raw;
  }
  if (raw === false) return 'false';
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'instagram' || lower === 'tiktok' || lower === 'facebook' || lower === 'false') {
      return lower;
    }
  }
  return undefined;
}

function parseStoredAttribution(
  raw: string | null,
  nowMs: number
): StoredLandingAttribution | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredLandingAttribution>;
    if (!parsed || typeof parsed.capturedAt !== 'number' || !Number.isFinite(parsed.capturedAt)) {
      return null;
    }
    if (nowMs - parsed.capturedAt > ATTRIBUTION_TTL_MS || parsed.capturedAt > nowMs + 60_000) {
      return null;
    }
    const record: StoredLandingAttribution = {
      capturedAt: parsed.capturedAt,
    };
    const utmSource = sanitizeUtmValue(parsed.utm_source);
    const utmMedium = sanitizeUtmValue(parsed.utm_medium);
    const utmCampaign = sanitizeUtmValue(parsed.utm_campaign);
    const utmContent = sanitizeUtmValue(parsed.utm_content);
    const inAppBrowserVal = normalizeStoredInAppBrowserValue(parsed.in_app_browser);
    if (utmSource) record.utm_source = utmSource;
    if (utmMedium) record.utm_medium = utmMedium;
    if (utmCampaign) record.utm_campaign = utmCampaign;
    if (utmContent) record.utm_content = utmContent;
    if (inAppBrowserVal) {
      record.in_app_browser = inAppBrowserVal;
    }
    return record;
  } catch {
    return null;
  }
}

/**
 * First-touch attribution capture (30-day TTL in localStorage['youtumax_attribution_v1']).
 * Preserves existing non-expired attribution so subsequent organic revisits never overwrite the source.
 */
export function captureLandingAttribution(options?: {
  search?: string;
  userAgent?: string;
  storage?: MinimalStorageLike | null;
  nowMs?: number;
}): StoredLandingAttribution | null {
  const storage =
    options && 'storage' in options ? options.storage : getDefaultLocalStorage();
  const nowMs = options?.nowMs ?? Date.now();

  if (storage) {
    try {
      const existing = parseStoredAttribution(storage.getItem(ATTRIBUTION_STORAGE_KEY), nowMs);
      if (existing) {
        return existing;
      }
      storage.removeItem(ATTRIBUTION_STORAGE_KEY);
    } catch {
      // ignore storage read errors
    }
  }

  const rawSearch =
    options?.search !== undefined
      ? options.search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';

  const params = new URLSearchParams(rawSearch);
  const utm_source = sanitizeUtmValue(params.get('utm_source'));
  const utm_medium = sanitizeUtmValue(params.get('utm_medium'));
  const utm_campaign = sanitizeUtmValue(params.get('utm_campaign'));
  const utm_content = sanitizeUtmValue(params.get('utm_content'));
  const in_app_browser = getInAppBrowserAttributionValue(options?.userAgent);

  if (!utm_source && !utm_medium && !utm_campaign && !utm_content && in_app_browser === 'false') {
    return null;
  }

  const record: StoredLandingAttribution = {
    ...(utm_source ? { utm_source } : {}),
    ...(utm_medium ? { utm_medium } : {}),
    ...(utm_campaign ? { utm_campaign } : {}),
    ...(utm_content ? { utm_content } : {}),
    in_app_browser,
    capturedAt: nowMs,
  };

  if (storage) {
    try {
      storage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // ignore storage quota/privacy errors
    }
  }
  return record;
}

export function readStoredLandingAttribution(options?: {
  storage?: MinimalStorageLike | null;
  nowMs?: number;
}): LandingAttributionPayload {
  const storage =
    options && 'storage' in options ? options.storage : getDefaultLocalStorage();
  const nowMs = options?.nowMs ?? Date.now();
  if (!storage) return {};

  try {
    const raw = storage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = parseStoredAttribution(raw, nowMs);
    if (!parsed) {
      storage.removeItem(ATTRIBUTION_STORAGE_KEY);
      return {};
    }
    const { capturedAt: _ignored, ...payload } = parsed;
    return payload;
  } catch {
    return {};
  }
}

export function savePendingCheckoutPlanV1(
  input: { planId: PaidPublicPlanTier; interval: CheckoutBillingInterval },
  options?: {
    localStorage?: MinimalStorageLike | null;
    sessionStorage?: MinimalStorageLike | null;
    nowMs?: number;
  }
): PendingCheckoutPlanV1 {
  const nowMs = options?.nowMs ?? Date.now();
  const normalizedInterval: CheckoutBillingInterval =
    input.interval === 'month' ? 'month' : 'year';
  const payload: PendingCheckoutPlanV1 = {
    planId: input.planId,
    interval: normalizedInterval,
    createdAt: nowMs,
  };
  const billingCycle = intervalToBillingCycle(normalizedInterval);

  const localStore =
    options && 'localStorage' in options ? options.localStorage : getDefaultLocalStorage();
  const sessionStore =
    options && 'sessionStorage' in options
      ? options.sessionStorage
      : getDefaultSessionStorage();

  if (localStore) {
    try {
      localStore.setItem(PENDING_CHECKOUT_V1_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore restricted storage errors
    }
  }

  if (sessionStore) {
    try {
      sessionStore.setItem(
        LEGACY_SELECTED_PLAN_STORAGE_KEY,
        JSON.stringify({ tier: input.planId, billingCycle })
      );
      sessionStore.setItem(
        LEGACY_PENDING_CHECKOUT_STORAGE_KEY,
        JSON.stringify({ tier: input.planId, billingCycle, createdAt: nowMs })
      );
    } catch {
      // ignore restricted storage errors
    }
  }

  return payload;
}

export function clearPendingCheckoutPlanStorage(options?: {
  localStorage?: MinimalStorageLike | null;
  sessionStorage?: MinimalStorageLike | null;
}): void {
  const localStore =
    options && 'localStorage' in options ? options.localStorage : getDefaultLocalStorage();
  const sessionStore =
    options && 'sessionStorage' in options
      ? options.sessionStorage
      : getDefaultSessionStorage();

  if (localStore) {
    try {
      localStore.removeItem(PENDING_CHECKOUT_V1_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  if (sessionStore) {
    try {
      sessionStore.removeItem(LEGACY_PENDING_CHECKOUT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function peekPendingCheckoutPlan(options?: {
  localStorage?: MinimalStorageLike | null;
  sessionStorage?: MinimalStorageLike | null;
  nowMs?: number;
  maxAgeMs?: number;
}): PendingCheckoutPlanV1 | null {
  const nowMs = options?.nowMs ?? Date.now();
  const maxAgeMs = options?.maxAgeMs ?? PENDING_CHECKOUT_TTL_MS;
  const localStore =
    options && 'localStorage' in options ? options.localStorage : getDefaultLocalStorage();
  const sessionStore =
    options && 'sessionStorage' in options
      ? options.sessionStorage
      : getDefaultSessionStorage();

  if (localStore) {
    try {
      const raw = localStore.getItem(PENDING_CHECKOUT_V1_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PendingCheckoutPlanV1>;
        const planId = normalizeCheckoutPlanId(parsed?.planId);
        const createdAt =
          typeof parsed?.createdAt === 'number' && Number.isFinite(parsed.createdAt)
            ? parsed.createdAt
            : 0;
        if (planId && createdAt > 0 && nowMs - createdAt <= maxAgeMs) {
          return {
            planId,
            interval: parsed?.interval === 'month' ? 'month' : 'year',
            createdAt,
          };
        }
        // Expired or invalid record — purge immediately
        localStore.removeItem(PENDING_CHECKOUT_V1_STORAGE_KEY);
      }
    } catch {
      // ignore malformed JSON
    }
  }

  if (sessionStore) {
    try {
      const legacyRaw = sessionStore.getItem(LEGACY_PENDING_CHECKOUT_STORAGE_KEY);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as {
          tier?: string;
          billingCycle?: string;
          createdAt?: number;
        };
        const planId = normalizeCheckoutPlanId(parsed?.tier);
        const createdAt =
          typeof parsed?.createdAt === 'number' && Number.isFinite(parsed.createdAt)
            ? parsed.createdAt
            : nowMs;
        if (planId && nowMs - createdAt <= maxAgeMs) {
          return {
            planId,
            interval: parsed?.billingCycle === 'monthly' ? 'month' : 'year',
            createdAt,
          };
        }
        sessionStore.removeItem(LEGACY_PENDING_CHECKOUT_STORAGE_KEY);
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return null;
}

/**
 * Reads, validates TTL (<= 30m), and IMMEDIATELY clears stored pending checkout intent
 * so browser Back or reloads can never cause an infinite checkout redirect loop.
 */
export function consumePendingCheckoutPlan(options?: {
  localStorage?: MinimalStorageLike | null;
  sessionStorage?: MinimalStorageLike | null;
  nowMs?: number;
  maxAgeMs?: number;
}): PendingCheckoutPlanV1 | null {
  const pending = peekPendingCheckoutPlan(options);
  clearPendingCheckoutPlanStorage({
    localStorage: options?.localStorage,
    sessionStorage: options?.sessionStorage,
  });
  return pending;
}

/**
 * Appends ?plan=<planId>&interval=<interval> to a standalone Google OAuth sign-in URL
 * so iframe/new-tab sign-in flows preserve checkout intent across browser tabs.
 */
export function appendPlanToStandaloneAuthUrl(
  baseUrl: string,
  plan: { planId: PaidPublicPlanTier; interval: CheckoutBillingInterval } | null | undefined
): string {
  if (!baseUrl || !plan || !isPaidCheckoutPlanId(plan.planId)) return baseUrl;
  const interval: CheckoutBillingInterval = plan.interval === 'month' ? 'month' : 'year';
  try {
    const isRelative = !/^https?:\/\//i.test(baseUrl);
    const url = new URL(baseUrl, 'https://youtumax.com');
    url.searchParams.set('plan', plan.planId);
    url.searchParams.set('interval', interval);
    return isRelative ? `${url.pathname}${url.search}${url.hash}`.replace(/^\/(?=\?)/, '') : url.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}plan=${encodeURIComponent(plan.planId)}&interval=${encodeURIComponent(interval)}`;
  }
}
