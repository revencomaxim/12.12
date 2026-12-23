import crypto from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import { LEGAL_ENTITY } from '../src/config/legalEntity.ts';
import { getTrustedClientIp } from '../src/middleware/auth.ts';
import { getRequestUiLanguage, localizeServerError } from './requestLanguage.ts';

const WITHDRAWAL_RATE_LIMIT_MAX = 5;
const WITHDRAWAL_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const withdrawalIpTimestamps = new Map<string, number[]>();

export function resetWithdrawalRateLimiterForTests(): void {
  withdrawalIpTimestamps.clear();
}

function checkWithdrawalIpRateLimit(
  ip: string,
  nowMs: number
): { allowed: true } | { allowed: false; retryAfterSec: number } {
  const key = ip || 'unknown';
  const cutoff = nowMs - WITHDRAWAL_RATE_LIMIT_WINDOW_MS;
  const recent = (withdrawalIpTimestamps.get(key) || []).filter((ts) => ts > cutoff);

  if (recent.length >= WITHDRAWAL_RATE_LIMIT_MAX) {
    const oldest = recent[0] ?? nowMs;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + WITHDRAWAL_RATE_LIMIT_WINDOW_MS - nowMs) / 1000));
    withdrawalIpTimestamps.set(key, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(nowMs);
  withdrawalIpTimestamps.set(key, recent);

  // Lazy prune if map grows large
  if (withdrawalIpTimestamps.size > 2000) {
    for (const [k, list] of withdrawalIpTimestamps.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) withdrawalIpTimestamps.delete(k);
      else withdrawalIpTimestamps.set(k, kept);
    }
  }

  return { allowed: true };
}

function cleanField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function generateWithdrawalReferenceId(now: Date): string {
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hex = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `WD-${yyyy}${mm}${dd}-${hex}`;
}

async function sendWithdrawalConfirmationEmails(params: {
  referenceId: string;
  submittedAtUtc: string;
  fullName: string;
  email: string;
  contractReference: string;
  note: string;
  env: Record<string, string | undefined>;
  fetchImpl: typeof fetch;
}): Promise<boolean> {
  const resendKey = String(params.env.RESEND_API_KEY || '').trim();
  if (!resendKey) return false;

  const fromAddress =
    String(params.env.WITHDRAWAL_FROM_EMAIL || '').trim() ||
    `${LEGAL_ENTITY.brandName} Legal <no-reply@${LEGAL_ENTITY.domain}>`;
  const supportEmail =
    String(params.env.LEGAL_SUPPORT_EMAIL || '').trim() || LEGAL_ENTITY.supportEmail;

  const customerBody = [
    `Confirmation of Receipt — Contract Withdrawal (${params.referenceId})`,
    '',
    `This email confirms that ${LEGAL_ENTITY.brandName} received your electronic withdrawal declaration under EU Directive 2023/2673 / BGB § 356a.`,
    '',
    `Reference ID: ${params.referenceId}`,
    `Submitted (UTC): ${params.submittedAtUtc}`,
    `Full Name: ${params.fullName}`,
    `Confirmation Email: ${params.email}`,
    `Account / Subscription Reference: ${params.contractReference}`,
    ...(params.note ? [`Optional Note: ${params.note}`] : []),
    '',
    `If you have any questions, reply to ${supportEmail}.`,
  ].join('\n');

  try {
    const [customerRes] = await Promise.all([
      params.fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [params.email],
          subject: `Withdrawal Receipt ${params.referenceId} — ${LEGAL_ENTITY.brandName}`,
          text: customerBody,
        }),
      }),
      params.fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [supportEmail],
          subject: `[EU Withdrawal] ${params.referenceId} — ${params.contractReference}`,
          text: customerBody,
        }),
      }).catch(() => null),
    ]);
    return Boolean(customerRes && customerRes.ok);
  } catch {
    return false;
  }
}

export interface LegalWithdrawalRouterOptions {
  env?: Record<string, string | undefined>;
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

export function createLegalWithdrawalRouter(
  options: LegalWithdrawalRouterOptions = {}
): Router {
  const router = express.Router();

  router.post('/withdrawal', async (req: Request, res: Response) => {
    const now = options.now ? options.now() : new Date();
    const clientIp = getTrustedClientIp(req);
    const uiLang = getRequestUiLanguage(req);

    const rateCheck = checkWithdrawalIpRateLimit(clientIp, now.getTime());
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSec));
      return res.status(429).json({
        ...localizeServerError(
          'WITHDRAWAL_RATE_LIMITED',
          uiLang,
          'Too many withdrawal submissions from this network. Please wait a few minutes and try again.'
        ),
        retryAfterSec: rateCheck.retryAfterSec,
      });
    }

    const body =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const fullName = cleanField(body.fullName, 160);
    const email = cleanField(body.email, 254).toLowerCase();
    const contractReference = cleanField(body.contractReference, 200);
    const note = cleanField(body.note, 1000);

    if (fullName.length < 2) {
      const loc = localizeServerError(
        'WITHDRAWAL_INVALID_INPUT',
        uiLang,
        'Please enter your full name.'
      );
      return res.status(400).json({
        ok: false,
        code: 'INVALID_WITHDRAWAL_REQUEST',
        error: loc.error,
      });
    }
    if (!email || !EMAIL_RE.test(email)) {
      const loc = localizeServerError(
        'WITHDRAWAL_INVALID_EMAIL',
        uiLang,
        'Please enter a valid email address for your confirmation receipt.'
      );
      return res.status(400).json({
        ok: false,
        code: 'INVALID_WITHDRAWAL_REQUEST',
        error: loc.error,
      });
    }
    if (contractReference.length < 2) {
      const loc = localizeServerError(
        'WITHDRAWAL_INVALID_INPUT',
        uiLang,
        'Please enter your account email or Stripe invoice / subscription ID.'
      );
      return res.status(400).json({
        ok: false,
        code: 'INVALID_WITHDRAWAL_REQUEST',
        error: loc.error,
      });
    }

    const referenceId = generateWithdrawalReferenceId(now);
    const submittedAtUtc = now.toISOString();

    console.info(
      '[legal-withdrawal]',
      JSON.stringify({
        referenceId,
        submittedAtUtc,
        fullName,
        email,
        contractReference,
        hasNote: Boolean(note),
      })
    );

    const emailReceiptSent = await sendWithdrawalConfirmationEmails({
      referenceId,
      submittedAtUtc,
      fullName,
      email,
      contractReference,
      note,
      env: options.env ?? process.env,
      fetchImpl: options.fetchImpl ?? fetch,
    });

    return res.status(200).json({
      ok: true,
      referenceId,
      submittedAtUtc,
      fullName,
      email,
      contractReference,
      ...(note ? { note } : {}),
      emailReceiptSent,
    });
  });

  return router;
}
