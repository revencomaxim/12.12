/**
 * CLI-Only Admin Helper for Locked €1.00 Owner Test Promotion Codes (Stripe SDK v23.4.0).
 *
 * SECURITY:
 * - NEVER mounted as an HTTP endpoint and NEVER imported by `src/` or `server.ts`.
 * - NEVER hardcodes any promo code or API key. Reads `STRIPE_SECRET_KEY` from process env / local `.env` / Doppler.
 * - Enforces strict abuse protection: `duration: 'once'`, product-scoped `applies_to`,
 *   unpredictable uppercase code (`YTM1EUR-XXXXXX`), `max_redemptions` capped [1..5] (default 2),
 *   and `expires_at` capped [1..72h] (default 48h).
 *
 * Usage:
 *   node scripts/stripeTestPromo.ts --create --price pro_monthly --target-eur 1 --max-uses 2 --hours 48
 *   node scripts/stripeTestPromo.ts --create --price price_xxx --target-eur 1 --dry-run
 *   node scripts/stripeTestPromo.ts --deactivate promo_xxx
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import {
  resolveSubscriptionSku,
  resolveTopupSku,
} from '../server/planCatalog.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface ParsedStripePromoCliArgs {
  mode: 'create' | 'deactivate' | 'help';
  priceOrKey?: string;
  targetEur: number;
  maxUses: number;
  hours: number;
  dryRun: boolean;
  promoCodeId?: string;
}

export interface DiscountSpec {
  unitAmountCents: number;
  targetCents: number;
  amountOffCents: number;
  currency: 'eur';
  duration: 'once';
  maxRedemptions: number;
  expiresAt: number;
  expiresAtIso: string;
}

export interface StripePromoAdminClientLike {
  prices: {
    retrieve: (id: string) => Promise<{
      id: string;
      unit_amount: number | null;
      currency: string;
      product: string | { id: string };
      livemode?: boolean;
    }>;
  };
  coupons: {
    create: (params: Stripe.CouponCreateParams) => Promise<{ id: string; livemode?: boolean }>;
  };
  promotionCodes: {
    create: (params: Stripe.PromotionCodeCreateParams) => Promise<{
      id: string;
      code: string;
      active: boolean;
      livemode?: boolean;
      expires_at: number | null;
      max_redemptions: number | null;
    }>;
    update: (
      id: string,
      params: Stripe.PromotionCodeUpdateParams
    ) => Promise<{
      id: string;
      code: string;
      active: boolean;
      livemode?: boolean;
    }>;
  };
}

export interface CreatedLockedPromoSummary {
  dryRun: boolean;
  promoCodeId: string | null;
  code: string;
  couponId: string | null;
  mode: 'TEST' | 'LIVE';
  priceId: string;
  productId: string;
  originalEur: string;
  finalEur: string;
  amountOffEur: string;
  maxRedemptions: number;
  expiresAtIso: string;
  deactivateCommand: string;
}

function formatEurFromCents(cents: number): string {
  return `€${(cents / 100).toFixed(2)}`;
}

export function generateUnpredictablePromoCode(prefix = 'YTM1EUR'): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${suffix}`;
}

export function parseStripeTestPromoCliArgs(argv: string[]): ParsedStripePromoCliArgs {
  let mode: ParsedStripePromoCliArgs['mode'] = 'help';
  let priceOrKey: string | undefined;
  let targetEur = 1;
  let maxUses = 2;
  let hours = 48;
  let dryRun = false;
  let promoCodeId: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { mode: 'help', targetEur, maxUses, hours, dryRun };
    }
    if (arg === '--create') {
      mode = 'create';
      continue;
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--deactivate') {
      mode = 'deactivate';
      promoCodeId = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--price') {
      priceOrKey = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--target-eur') {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed)) targetEur = parsed;
      i += 1;
      continue;
    }
    if (arg === '--max-uses') {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed)) maxUses = Math.floor(parsed);
      i += 1;
      continue;
    }
    if (arg === '--hours') {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed)) hours = Math.floor(parsed);
      i += 1;
      continue;
    }
  }

  return { mode, priceOrKey, targetEur, maxUses, hours, dryRun, promoCodeId };
}

export function resolveTargetPriceId(
  priceOrKey: string,
  env: Record<string, string | undefined> = process.env
): string {
  const clean = String(priceOrKey || '').trim();
  if (!clean) {
    throw new Error('Missing --price <price_id_or_plan_key> (e.g. pro_monthly, starter_monthly, topup_250, or price_...).');
  }
  if (clean.startsWith('price_')) {
    return clean;
  }
  const subSku = resolveSubscriptionSku(clean, env);
  if (subSku) return subSku.stripePriceId;
  const topupSku = resolveTopupSku(clean, env);
  if (topupSku) return topupSku.stripePriceId;

  throw new Error(
    `Could not resolve "${clean}" to a configured Stripe Price ID. Pass a direct price_... ID or set its STRIPE_PRICE_* env var.`
  );
}

export function computeDiscountSpec(params: {
  unitAmountCents: number;
  currency: string;
  targetEur?: number;
  maxUses?: number;
  hours?: number;
  nowSec?: number;
}): DiscountSpec {
  const currency = String(params.currency || '').trim().toLowerCase();
  if (currency !== 'eur') {
    throw new Error(`Expected EUR Stripe Price, received "${params.currency}".`);
  }
  const unitAmountCents = Math.round(Number(params.unitAmountCents));
  if (!Number.isFinite(unitAmountCents) || unitAmountCents <= 0) {
    throw new Error('Target Stripe Price has no fixed unit_amount.');
  }

  const targetCents = Math.round((params.targetEur ?? 1) * 100);
  if (!Number.isFinite(targetCents) || targetCents < 50) {
    throw new Error('Target final price must be at least €0.50 (Stripe EUR minimum charge).');
  }

  // Require at least €0.50 discount headroom and respect Stripe's €0.50 minimum charge
  const minOriginalCents = targetCents + 50;
  if (unitAmountCents <= minOriginalCents) {
    throw new Error(
      `Stripe Price (${formatEurFromCents(unitAmountCents)}) must exceed ${formatEurFromCents(minOriginalCents)} to discount cleanly to ${formatEurFromCents(targetCents)}.`
    );
  }

  const amountOffCents = unitAmountCents - targetCents;
  const maxRedemptions = Math.max(1, Math.min(5, Math.floor(params.maxUses ?? 2)));
  const safeHours = Math.max(1, Math.min(72, Math.floor(params.hours ?? 48)));
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + safeHours * 3600;

  return {
    unitAmountCents,
    targetCents,
    amountOffCents,
    currency: 'eur',
    duration: 'once',
    maxRedemptions,
    expiresAt,
    expiresAtIso: new Date(expiresAt * 1000).toISOString(),
  };
}

export async function createLockedTestPromoCode(
  stripe: StripePromoAdminClientLike,
  params: {
    priceId: string;
    targetEur?: number;
    maxUses?: number;
    hours?: number;
    dryRun?: boolean;
    nowSec?: number;
  }
): Promise<CreatedLockedPromoSummary> {
  const price = await stripe.prices.retrieve(params.priceId);
  if (typeof price.unit_amount !== 'number') {
    throw new Error(`Stripe Price ${params.priceId} does not have a numeric unit_amount.`);
  }
  const productId =
    typeof price.product === 'string'
      ? price.product
      : price.product && typeof price.product.id === 'string'
        ? price.product.id
        : '';
  if (!productId) {
    throw new Error(`Stripe Price ${params.priceId} did not return a product ID.`);
  }

  const spec = computeDiscountSpec({
    unitAmountCents: price.unit_amount,
    currency: price.currency,
    targetEur: params.targetEur ?? 1,
    maxUses: params.maxUses ?? 2,
    hours: params.hours ?? 48,
    nowSec: params.nowSec,
  });

  const code = generateUnpredictablePromoCode('YTM1EUR');
  const stripeMode: 'TEST' | 'LIVE' = price.livemode ? 'LIVE' : 'TEST';

  if (params.dryRun) {
    return {
      dryRun: true,
      promoCodeId: null,
      code,
      couponId: null,
      mode: stripeMode,
      priceId: params.priceId,
      productId,
      originalEur: formatEurFromCents(spec.unitAmountCents),
      finalEur: formatEurFromCents(spec.targetCents),
      amountOffEur: formatEurFromCents(spec.amountOffCents),
      maxRedemptions: spec.maxRedemptions,
      expiresAtIso: spec.expiresAtIso,
      deactivateCommand: 'node scripts/stripeTestPromo.ts --deactivate <promo_id>',
    };
  }

  const coupon = await stripe.coupons.create({
    duration: 'once',
    amount_off: spec.amountOffCents,
    currency: 'eur',
    applies_to: { products: [productId] },
    name: `Owner €${(spec.targetCents / 100).toFixed(2)} Test (${params.priceId.slice(-8)})`,
    metadata: {
      purpose: 'owner_1eur_live_test',
      target_price_id: params.priceId,
      target_product_id: productId,
    },
  });

  // Stripe SDK v23.4.0 requires `promotion: { type: 'coupon', coupon: coupon.id }`
  const promo = await stripe.promotionCodes.create({
    promotion: {
      type: 'coupon',
      coupon: coupon.id,
    },
    code,
    active: true,
    max_redemptions: spec.maxRedemptions,
    expires_at: spec.expiresAt,
    metadata: {
      purpose: 'owner_1eur_live_test',
      target_price_id: params.priceId,
      target_product_id: productId,
    },
  });

  const finalMode: 'TEST' | 'LIVE' = promo.livemode ? 'LIVE' : stripeMode;
  return {
    dryRun: false,
    promoCodeId: promo.id,
    code: promo.code,
    couponId: coupon.id,
    mode: finalMode,
    priceId: params.priceId,
    productId,
    originalEur: formatEurFromCents(spec.unitAmountCents),
    finalEur: formatEurFromCents(spec.targetCents),
    amountOffEur: formatEurFromCents(spec.amountOffCents),
    maxRedemptions: spec.maxRedemptions,
    expiresAtIso: spec.expiresAtIso,
    deactivateCommand: `node scripts/stripeTestPromo.ts --deactivate ${promo.id}`,
  };
}

export async function deactivateTestPromoCode(
  stripe: StripePromoAdminClientLike,
  promoCodeId: string
): Promise<{ promoCodeId: string; code: string; active: boolean; mode: 'TEST' | 'LIVE' }> {
  const cleanId = String(promoCodeId || '').trim();
  if (!cleanId.startsWith('promo_')) {
    throw new Error('Provide a valid Stripe Promotion Code ID starting with "promo_".');
  }
  const updated = await stripe.promotionCodes.update(cleanId, { active: false });
  return {
    promoCodeId: updated.id,
    code: updated.code,
    active: updated.active,
    mode: updated.livemode ? 'LIVE' : 'TEST',
  };
}

function loadLocalEnvSilent(): void {
  const envPath = path.resolve('.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key && !process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function hydrateDopplerIfNeededSilent(): Promise<void> {
  if (process.env.STRIPE_SECRET_KEY) return;
  const token = process.env.DOPPLER_TOKEN;
  if (!token) return;
  try {
    const res = await fetch(
      'https://api.doppler.com/v3/configs/config/secrets/download?format=json',
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return;
    const secrets = (await res.json()) as Record<string, unknown>;
    for (const [k, v] of Object.entries(secrets)) {
      if (typeof v === 'string' && !process.env[k]) {
        process.env[k] = v;
      }
    }
  } catch {
    // Ignore Doppler network failures; missing key check below handles cleanly
  }
}

function printHelp(): void {
  console.log(`YouTuMax Locked €1 Stripe Test Promo CLI (Stripe SDK v23.4.0)

Usage:
  Create a locked €1 test promo code (duration=once, product-scoped, max 2 uses, 48h expiry):
    node scripts/stripeTestPromo.ts --create --price <plan_key_or_price_id> [--target-eur 1] [--max-uses 2] [--hours 48] [--dry-run]

  Plan / Top-Up Keys:
    starter_monthly | starter_yearly | pro_monthly | pro_yearly | studio_monthly | studio_yearly | topup_250 | topup_600

  Immediately deactivate a promo code after testing:
    node scripts/stripeTestPromo.ts --deactivate <promo_id>`);
}

async function runCli(): Promise<void> {
  const args = parseStripeTestPromoCliArgs(process.argv.slice(2));
  if (args.mode === 'help') {
    printHelp();
    return;
  }

  loadLocalEnvSilent();
  await hydrateDopplerIfNeededSilent();

  const secretKey = String(process.env.STRIPE_SECRET_KEY || '').trim();
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY is not set in environment, .env, or Doppler.');
  }

  const stripe = new Stripe(secretKey);

  if (args.mode === 'deactivate') {
    if (!args.promoCodeId) {
      throw new Error('Missing promo code ID. Usage: node scripts/stripeTestPromo.ts --deactivate promo_xxx');
    }
    const res = await deactivateTestPromoCode(stripe as unknown as StripePromoAdminClientLike, args.promoCodeId);
    console.log('\n=== STRIPE PROMO CODE DEACTIVATED ===');
    console.log(`Mode:          ${res.mode}`);
    console.log(`Promo ID:      ${res.promoCodeId}`);
    console.log(`Code:          ${res.code}`);
    console.log(`Active:        ${res.active}`);
    return;
  }

  if (!args.priceOrKey) {
    throw new Error('Missing --price <price_id_or_plan_key>. Run with --help for examples.');
  }
  const priceId = resolveTargetPriceId(args.priceOrKey, process.env);
  const summary = await createLockedTestPromoCode(stripe as unknown as StripePromoAdminClientLike, {
    priceId,
    targetEur: args.targetEur,
    maxUses: args.maxUses,
    hours: args.hours,
    dryRun: args.dryRun,
  });

  console.log(`\n=== ${summary.dryRun ? 'DRY-RUN PREVIEW (NO STRIPE WRITE)' : 'LOCKED €1 STRIPE PROMO CREATED'} ===`);
  console.log(`Stripe Mode:   ${summary.mode}`);
  console.log(`Promo Code:    ${summary.code}`);
  if (summary.promoCodeId) console.log(`Promo ID:      ${summary.promoCodeId}`);
  if (summary.couponId) console.log(`Coupon ID:     ${summary.couponId}`);
  console.log(`Target Price:  ${summary.priceId} (${summary.originalEur} -> ${summary.finalEur}, -${summary.amountOffEur})`);
  console.log(`Scoped Prod:   ${summary.productId} (duration: once)`);
  console.log(`Max Uses:      ${summary.maxRedemptions}`);
  console.log(`Expires At:    ${summary.expiresAtIso}`);
  console.log(`Deactivate:    ${summary.deactivateCommand}`);
}

const isDirectMain =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectMain) {
  runCli().catch((err) => {
    console.error('[stripeTestPromo] Error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
