import React, { useEffect } from 'react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import {
  PUBLIC_FREE_STARTER_CREDITS,
  PUBLIC_PLANS,
  PUBLIC_TOOL_CREDIT_COSTS,
  PUBLIC_TOPUP_PACKS,
  formatEurCents,
} from '../../utils/publicPricingCatalog';
import { PublicLegalLayout } from './PublicLegalLayout';
import type { LegalPageProps } from './ImpressumPage';

export const TermsOfServicePage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  useEffect(() => {
    document.title = `Terms of Service — ${LEGAL_ENTITY.brandName}`;
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <PublicLegalLayout
      activeRoute="/terms"
      eyebrow="SAAS TERMS · AGB"
      title="Terms of Service"
      subtitle={`Clear terms governing accounts, EUR plans, credits, automatic refunds, and creative ownership on ${LEGAL_ENTITY.domain}.`}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">1. Scope &amp; Eligibility</h2>
        <p>
          These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of{' '}
          {LEGAL_ENTITY.brandName} ({LEGAL_ENTITY.domain}), a web-based video pre-production and
          editing workspace. By creating an account or using the service, you agree to these Terms.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          2. Free Account &amp; Starter Credits
        </h2>
        <p>
          Every new Free account (€0, no payment card required) receives{' '}
          <strong className="text-[#F8FAFC]">
            {PUBLIC_FREE_STARTER_CREDITS} one-time starter credits
          </strong>
          . Starter credits never expire. Zero-credit studio tools — including the Local Video
          Editor, Teleprompter, On-Set Checklists, and Cached VideoRadar browsing — are available
          at 0 cr on every plan, including Free.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          3. EUR Subscriptions, Credit Pools &amp; Cancellation
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">Monthly &amp; Yearly Plans (EUR):</strong> Paid
            plans are billed in Euros (€) through Stripe: {PUBLIC_PLANS.starter.name} (
            {formatEurCents(PUBLIC_PLANS.starter.monthlyPriceCents, { trimWholeEuros: true })}/mo or{' '}
            {formatEurCents(PUBLIC_PLANS.starter.yearlyPriceCents, { trimWholeEuros: true })}/yr ·{' '}
            {PUBLIC_PLANS.starter.monthlyCredits} cr/mo), {PUBLIC_PLANS.pro.name} (
            {formatEurCents(PUBLIC_PLANS.pro.monthlyPriceCents, { trimWholeEuros: true })}/mo or{' '}
            {formatEurCents(PUBLIC_PLANS.pro.yearlyPriceCents, { trimWholeEuros: true })}/yr ·{' '}
            {PUBLIC_PLANS.pro.monthlyCredits} cr/mo), and {PUBLIC_PLANS.studio.name} (
            {formatEurCents(PUBLIC_PLANS.studio.monthlyPriceCents, { trimWholeEuros: true })}/mo or{' '}
            {formatEurCents(PUBLIC_PLANS.studio.yearlyPriceCents, { trimWholeEuros: true })}/yr ·{' '}
            {PUBLIC_PLANS.studio.monthlyCredits.toLocaleString('en-US')} cr/mo).
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Monthly Pool Refresh:</strong> Subscription monthly
            credit allowances refresh on each billing cycle date and do not roll over beyond the
            active cycle cap.
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Non-Expiring Top-Up Packs &amp; Burn Order:</strong>{' '}
            Optional one-time credit packs ({PUBLIC_TOPUP_PACKS[0].label} for{' '}
            {formatEurCents(PUBLIC_TOPUP_PACKS[0].unitAmountCents)} and{' '}
            {PUBLIC_TOPUP_PACKS[1].label} for{' '}
            {formatEurCents(PUBLIC_TOPUP_PACKS[1].unitAmountCents)}) never expire. Whenever you run
            a metered tool, your monthly subscription pool is always spent first before any
            non-expiring top-up credits are touched.
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Self-Serve Cancellation:</strong> You can upgrade,
            downgrade, switch billing intervals, download invoices, or cancel your subscription at
            any time via the Stripe Customer Portal inside your account billing settings.
            Cancellation takes effect at the end of the current paid period with no hidden lock-in.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          4. Breakdown Offset &amp; Automatic Refund Shield
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">Zero-Double-Charge Breakdown Offset:</strong> If you
            spend {PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown} cr on a Deep Visual Breakdown of a
            Reel and then run Express Adapt on that same Reel, the adaptation charge automatically
            drops from {PUBLIC_TOOL_CREDIT_COSTS.expressAdapt} cr to{' '}
            {PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset} cr.
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Automatic Refund Shield:</strong> If an AI
            generation, storyboard frame render, or scrape run fails due to a provider or system
            error, {LEGAL_ENTITY.brandName} automatically refunds the exact deducted amount back to
            the exact monthly and/or top-up credit bucket used.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          5. Ownership of Creative Outputs &amp; Acceptable Use
        </h2>
        <p>
          You retain full ownership of all original scripts, shot lists, storyboards, Creator DNA
          notes, captions, and edited videos you create in {LEGAL_ENTITY.brandName}. You are solely
          responsible for ensuring that any media, reference links, or published content you create
          complies with applicable copyright, platform, and privacy laws. Automated scraping abuse,
          credential sharing, or attempting to bypass credit metering is prohibited.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          6. EU Consumer Right of Withdrawal for Digital Content
        </h2>
        <p>
          If you are a consumer residing in the European Union, you generally have a 14-day
          statutory right of withdrawal for distance contracts. For digital subscriptions and
          instant-delivery credit packs where you request immediate access and execution before the
          withdrawal period expires, your right of withdrawal expires once digital credit delivery
          and execution begin with your express consent and acknowledgement (§ 356 Abs. 5 BGB).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">7. Contact &amp; Governing Law</h2>
        <p>
          These Terms are governed by the laws of the Federal Republic of Germany, without
          affecting mandatory consumer protection provisions of your EU country of residence. For
          support or contract questions, email{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="font-medium text-amber-400 underline underline-offset-4 hover:text-amber-300"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>
          .
        </p>
      </section>
    </PublicLegalLayout>
  );
};
