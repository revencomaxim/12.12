import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Loader2, Printer } from 'lucide-react';
import { PublicLegalLayout } from './PublicLegalLayout';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { readBrowserSupabaseSessionHint } from '../../utils/publicRouteResolver';
import { useLanguage } from '../../i18n/LanguageContext';

export interface WithdrawalPageProps {
  onNavigate: (path: string) => void;
}

interface WithdrawalReceipt {
  referenceId: string;
  submittedAtUtc: string;
  fullName: string;
  email: string;
  contractReference: string;
  note?: string;
  emailReceiptSent: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const WithdrawalPage: React.FC<WithdrawalPageProps> = ({ onNavigate }) => {
  const { language, t } = useLanguage();
  const isCancelMode = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('mode') === 'cancel';
    } catch {
      return false;
    }
  }, []);

  const hasSessionHint = useMemo(() => readBrowserSupabaseSessionHint(), []);

  const [step, setStep] = useState<'form' | 'confirm' | 'receipt'>('form');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [contractReference, setContractReference] = useState('');
  const [note, setNote] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalError, setPortalError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<WithdrawalReceipt | null>(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  useEffect(() => {
    document.title = t('public.router.titles.withdraw');
  }, [t]);

  const handleOpenBillingPortal = async () => {
    setPortalError(null);
    if (!hasSessionHint) {
      onNavigate('/?auth=1');
      return;
    }
    setPortalBusy(true);
    try {
      const { getSupabaseAccessToken } = await import('../../lib/supabaseClient');
      const token = await getSupabaseAccessToken();
      if (!token) {
        onNavigate('/?auth=1');
        return;
      }
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'fetch',
          'X-UI-Language': language,
        },
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || t('public.legal.withdraw.portalNotFound'));
      }
      window.location.assign(data.url);
    } catch (err) {
      setPortalError(
        err instanceof Error ? err.message : t('public.legal.withdraw.portalFailed')
      );
      setPortalBusy(false);
    }
  };

  const handleContinueToConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanRef = contractReference.trim();

    if (cleanName.length < 2) {
      setFormError(t('public.legal.withdraw.validation.fullName'));
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setFormError(t('public.legal.withdraw.validation.email'));
      return;
    }
    if (cleanRef.length < 2) {
      setFormError(t('public.legal.withdraw.validation.contractRef'));
      return;
    }

    setStep('confirm');
  };

  const handleConfirmWithdrawal = async () => {
    if (submitBusy) return;
    setFormError(null);
    setSubmitBusy(true);
    try {
      const res = await fetch('/api/legal/withdrawal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
          'X-UI-Language': language,
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          contractReference: contractReference.trim(),
          note: note.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<WithdrawalReceipt> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.referenceId || !data.submittedAtUtc) {
        throw new Error(data.error || t('public.legal.withdraw.validation.recordFailed'));
      }
      setReceipt({
        referenceId: data.referenceId,
        submittedAtUtc: data.submittedAtUtc,
        fullName: data.fullName || fullName.trim(),
        email: data.email || email.trim(),
        contractReference: data.contractReference || contractReference.trim(),
        note: data.note,
        emailReceiptSent: Boolean(data.emailReceiptSent),
      });
      setStep('receipt');
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : t('public.legal.withdraw.validation.submitFailed')
      );
    } finally {
      setSubmitBusy(false);
    }
  };

  const handleCopyReceipt = async () => {
    if (!receipt) return;
    const text = [
      t('public.legal.withdraw.receiptHeader', { brand: LEGAL_ENTITY.brandName }),
      `${t('public.legal.withdraw.referenceId')}: ${receipt.referenceId}`,
      `${t('public.legal.withdraw.timestampUtc')}: ${receipt.submittedAtUtc}`,
      `${t('public.legal.withdraw.fullNameLabel')}: ${receipt.fullName}`,
      `${t('public.legal.withdraw.confirmationEmail')}: ${receipt.email}`,
      `${t('public.legal.withdraw.accountContractRef')}: ${receipt.contractReference}`,
      ...(receipt.note ? [`${t('public.legal.withdraw.noteField')}: ${receipt.note}`] : []),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
      window.setTimeout(() => setCopiedReceipt(false), 2500);
    } catch {
      // Fallback ignored in restricted frames
    }
  };

  return (
    <PublicLegalLayout
      activeRoute="/withdraw"
      eyebrow={t('public.legal.withdraw.eyebrow')}
      title={
        isCancelMode
          ? t('public.legal.withdraw.titleCancel')
          : t('public.legal.withdraw.titleDefault')
      }
      subtitle={t('public.legal.withdraw.subtitle')}
      onNavigate={onNavigate}
    >
      {/* 2-Click Recurring Subscription Cancellation Helper */}
      <section
        data-testid="cancel-subscription-box"
        className="rounded-2xl border border-white/[0.09] bg-[#111215] p-5 sm:p-6 space-y-3"
      >
        <h2 className="text-base font-semibold text-[#f7f8f8]">
          {t('public.legal.withdraw.portalBoxTitle')}
        </h2>
        <p className="text-sm text-[#8a8f98] leading-relaxed">
          {t('public.legal.withdraw.portalBoxPrefix')}{' '}
          <strong className="text-[#f7f8f8]">{t('public.legal.withdraw.portalCancelPlan')}</strong>
          {t('public.legal.withdraw.portalBoxSuffix')}
        </p>
        {portalError && (
          <div
            role="alert"
            className="rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs text-[#fecaca]"
          >
            {portalError}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            data-testid="withdraw-open-portal-btn"
            disabled={portalBusy}
            onClick={() => void handleOpenBillingPortal()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-[#191a1f] px-5 text-sm font-semibold text-[#f7f8f8] transition hover:border-white/[0.24] cursor-pointer disabled:opacity-60"
          >
            {portalBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {hasSessionHint
                ? t('public.legal.withdraw.openPortal')
                : t('public.legal.withdraw.loginForPortal')}
            </span>
          </button>
        </div>
      </section>

      {/* Statutory 2-Step Electronic Withdrawal Function */}
      <section
        data-testid="eu-withdrawal-section"
        className="rounded-2xl border border-white/[0.09] bg-[#111215] p-5 sm:p-6 space-y-5"
      >
        <div className="border-b border-white/[0.09] pb-4">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8a8f98]">
            {step === 'form'
              ? t('public.legal.withdraw.step1Badge')
              : step === 'confirm'
                ? t('public.legal.withdraw.step2Badge')
                : t('public.legal.withdraw.receiptBadge')}
          </div>
          <h2 className="mt-1.5 text-lg font-semibold text-[#F8FAFC]">
            {step === 'form'
              ? t('public.legal.withdraw.step1Title')
              : step === 'confirm'
                ? t('public.legal.withdraw.step2Title')
                : t('public.legal.withdraw.receiptTitle')}
          </h2>
        </div>

        {step === 'form' && (
          <form onSubmit={handleContinueToConfirm} className="space-y-4" noValidate>
            <div>
              <label htmlFor="withdraw-full-name" className="block text-xs font-medium text-[#CBD5E1]">
                {t('public.legal.withdraw.fullNameLabel')} <span className="text-rose-400">*</span>
              </label>
              <input
                id="withdraw-full-name"
                data-testid="withdraw-full-name-input"
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('public.legal.withdraw.fullNamePlaceholder')}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
              />
            </div>

            <div>
              <label htmlFor="withdraw-email" className="block text-xs font-medium text-[#CBD5E1]">
                {t('public.legal.withdraw.emailLabel')} <span className="text-rose-400">*</span>
              </label>
              <input
                id="withdraw-email"
                data-testid="withdraw-email-input"
                type="email"
                inputMode="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('public.legal.withdraw.emailPlaceholder')}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
              />
            </div>

            <div>
              <label
                htmlFor="withdraw-contract-ref"
                className="block text-xs font-medium text-[#CBD5E1]"
              >
                {t('public.legal.withdraw.contractRefLabel')}{' '}
                <span className="text-rose-400">*</span>
              </label>
              <input
                id="withdraw-contract-ref"
                data-testid="withdraw-contract-ref-input"
                type="text"
                required
                value={contractReference}
                onChange={(e) => setContractReference(e.target.value)}
                placeholder={t('public.legal.withdraw.contractRefPlaceholder')}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
              />
            </div>

            <div>
              <label htmlFor="withdraw-note" className="block text-xs font-medium text-[#CBD5E1]">
                {t('public.legal.withdraw.noteLabel')}{' '}
                <span className="text-[#8a8f98]">{t('public.legal.withdraw.optional')}</span>
              </label>
              <textarea
                id="withdraw-note"
                data-testid="withdraw-note-input"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('public.legal.withdraw.notePlaceholder')}
                className="mt-1.5 w-full rounded-xl border border-white/[0.1] bg-[#191a1f] px-3.5 py-2.5 text-base text-[#f7f8f8] placeholder-[#8a8f98]/60 transition focus:border-[#7c3aed] focus:outline-none focus:ring-2 focus:ring-[#7c3aed]/20"
              />
            </div>

            {formError && (
              <div
                role="alert"
                data-testid="withdraw-form-error"
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {formError}
              </div>
            )}

            <button
              type="submit"
              data-testid="withdraw-step1-continue-btn"
              className="inline-flex min-h-[48px] w-full sm:w-auto items-center justify-center rounded-full bg-[#ffffff] px-6 text-sm font-semibold text-[#08090a] transition hover:bg-[#e7e9ee] cursor-pointer"
            >
              {t('public.legal.withdraw.continueBtn')}
            </button>
          </form>
        )}

        {step === 'confirm' && (
          <div data-testid="withdraw-confirm-step" className="space-y-4">
            <p className="text-sm text-[#CBD5E1] leading-relaxed">
              {t('public.legal.withdraw.declarationPrefix')}{' '}
              <strong className="text-[#F8FAFC]">{LEGAL_ENTITY.brandName}</strong>{' '}
              {t('public.legal.withdraw.declarationSuffix')}
            </p>

            <dl className="rounded-xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5 text-sm">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.fullNameLabel')}</dt>
                <dd className="font-medium text-[#F8FAFC] break-words">{fullName.trim()}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.confirmationEmail')}</dt>
                <dd className="font-medium text-[#F8FAFC] break-words">{email.trim()}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.accountContractRef')}</dt>
                <dd className="font-medium text-[#F8FAFC] break-words">
                  {contractReference.trim()}
                </dd>
              </div>
              {note.trim() && (
                <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                  <dt className="text-[#8a8f98]">{t('public.legal.withdraw.noteField')}</dt>
                  <dd className="font-medium text-[#F8FAFC] break-words">{note.trim()}</dd>
                </div>
              )}
            </dl>

            {formError && (
              <div
                role="alert"
                data-testid="withdraw-form-error"
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {formError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <button
                type="button"
                data-testid="withdraw-step2-confirm-btn"
                disabled={submitBusy}
                onClick={() => void handleConfirmWithdrawal()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#ffffff] px-6 text-sm font-semibold text-[#08090a] transition hover:bg-[#e7e9ee] cursor-pointer disabled:opacity-60"
              >
                {submitBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                <span>
                  {submitBusy
                    ? t('public.legal.withdraw.submitting')
                    : t('public.legal.withdraw.confirmBtn')}
                </span>
              </button>

              <button
                type="button"
                data-testid="withdraw-step2-edit-btn"
                disabled={submitBusy}
                onClick={() => {
                  setFormError(null);
                  setStep('form');
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/[0.14] bg-transparent px-5 text-sm font-medium text-[#CBD5E1] transition hover:border-white/30 hover:text-[#F8FAFC] cursor-pointer"
              >
                {t('public.legal.withdraw.editDetails')}
              </button>
            </div>
          </div>
        )}

        {step === 'receipt' && receipt && (
          <div data-testid="withdraw-receipt" className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-[#22c55e]/35 bg-[#22c55e]/10 p-4 text-sm text-[#dcfce7]">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#22c55e]" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  {t('public.legal.withdraw.receivedHeadline')}
                </p>
                <p className="text-xs text-emerald-200/85">
                  {receipt.emailReceiptSent
                    ? t('public.legal.withdraw.emailDispatched', { email: receipt.email })
                    : t('public.legal.withdraw.copyOrPrintHint')}
                </p>
              </div>
            </div>

            <dl className="rounded-xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5 text-sm">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.referenceId')}</dt>
                <dd
                  data-testid="withdraw-receipt-id"
                  className="font-mono font-semibold text-[#F8FAFC]"
                >
                  {receipt.referenceId}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.timestampUtc')}</dt>
                <dd
                  data-testid="withdraw-receipt-timestamp"
                  className="font-mono text-[#CBD5E1]"
                >
                  {receipt.submittedAtUtc}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.fullNameLabel')}</dt>
                <dd className="text-[#F8FAFC] break-words">{receipt.fullName}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.confirmationEmail')}</dt>
                <dd className="text-[#F8FAFC] break-words">{receipt.email}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                <dt className="text-[#8a8f98]">{t('public.legal.withdraw.accountContractRef')}</dt>
                <dd className="text-[#F8FAFC] break-words">{receipt.contractReference}</dd>
              </div>
              {receipt.note && (
                <div className="flex flex-col sm:flex-row sm:justify-between gap-1">
                  <dt className="text-[#8a8f98]">{t('public.legal.withdraw.noteField')}</dt>
                  <dd className="text-[#F8FAFC] break-words">{receipt.note}</dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                data-testid="withdraw-copy-receipt-btn"
                onClick={() => void handleCopyReceipt()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-[#191a1f] px-5 text-sm font-medium text-[#F8FAFC] transition hover:border-white/30 cursor-pointer"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>
                  {copiedReceipt
                    ? t('public.legal.withdraw.receiptCopied')
                    : t('public.legal.withdraw.copyReceipt')}
                </span>
              </button>
              <button
                type="button"
                data-testid="withdraw-print-receipt-btn"
                onClick={() => window.print()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-transparent px-5 text-sm font-medium text-[#CBD5E1] transition hover:border-white/30 hover:text-[#F8FAFC] cursor-pointer"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>{t('public.legal.withdraw.printReceipt')}</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </PublicLegalLayout>
  );
};
