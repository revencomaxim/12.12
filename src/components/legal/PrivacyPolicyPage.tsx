import React, { useEffect } from 'react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { PublicLegalLayout } from './PublicLegalLayout';
import type { LegalPageProps } from './ImpressumPage';

const SUB_PROCESSORS = [
  {
    name: 'Supabase',
    purpose: 'User authentication (Email/Password and Google OAuth) and PostgreSQL database storage for accounts, scripts, Creator DNA profiles, and credit ledgers.',
    basis: 'Art. 6(1)(b) GDPR (contract performance)',
  },
  {
    name: 'Railway (EU West)',
    purpose: 'Primary application hosting, server-side API routing, and server-side credit metering in the European Union (EU West region).',
    basis: 'Art. 6(1)(b) & (f) GDPR',
  },
  {
    name: 'Cloudflare R2',
    purpose: 'Object storage for user-generated image notes, Visual Studio assets, and 9:16 storyboard reference frames.',
    basis: 'Art. 6(1)(b) GDPR',
  },
  {
    name: 'Stripe',
    purpose: 'EUR subscription billing, one-time credit top-up checkout, EU VAT/invoice generation, and self-serve Customer Portal management. We never store raw payment card numbers.',
    basis: 'Art. 6(1)(b) & (c) GDPR',
  },
  {
    name: 'Google Cloud / Vertex AI',
    purpose: 'Multimodal video breakdown, script adaptation across all 11 formats, Brain V2 tool turns, and on-demand storyboard/visual frame generation triggered explicitly by you.',
    basis: 'Art. 6(1)(b) GDPR',
  },
  {
    name: 'ScrapeCreators',
    purpose: 'Retrieval of publicly available short-form social video metadata and captions when you manually scout a niche in VideoRadar or paste a public Reel link.',
    basis: 'Art. 6(1)(b) GDPR',
  },
] as const;

export const PrivacyPolicyPage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  useEffect(() => {
    document.title = `Privacy Policy — ${LEGAL_ENTITY.brandName}`;
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <PublicLegalLayout
      activeRoute="/privacy"
      eyebrow="GDPR · ART. 13 & 14 DSGVO"
      title="Privacy Policy"
      subtitle={`How ${LEGAL_ENTITY.brandName} collects, processes, and protects your personal data under the EU General Data Protection Regulation (GDPR).`}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">1. Data Controller</h2>
        <p>
          The controller responsible for data processing on {LEGAL_ENTITY.domain} within the meaning
          of Art. 4(7) GDPR is:
        </p>
        <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-5 text-sm leading-7 text-[#d0d6e0]">
          <p className="font-semibold text-[#f7f8f8]">{LEGAL_ENTITY.brandName}</p>
          <p>{LEGAL_ENTITY.operatorFullName}</p>
          <p>{LEGAL_ENTITY.streetAddress}</p>
          <p>{LEGAL_ENTITY.postalCodeCity}, {LEGAL_ENTITY.country}</p>
          <p>
            Contact:{' '}
            <a
              href={`mailto:${LEGAL_ENTITY.supportEmail}`}
              className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
            >
              {LEGAL_ENTITY.supportEmail}
            </a>
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          2. Data We Process &amp; Legal Bases
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">Account &amp; Authentication Data:</strong> Email
            address, display name, authentication provider identifier (Email/Password or Google
            OAuth), and session tokens — processed to provide your studio account (Art. 6(1)(b)
            GDPR).
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Creative Workspace Data:</strong> Scripts, shot
            lists, storyboards, Creator DNA preferences, saved Reels, notes, and optional
            storyboard frames that you create or save in your studio (Art. 6(1)(b) GDPR).
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Local Video Editor Media:</strong> Video clips
            imported into the Local Video Editor are processed locally in your browser using local
            WebCodecs/Canvas pipelines and are not uploaded to our servers unless you explicitly
            trigger an AI action.
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Billing &amp; Credit Ledger Records:</strong>{' '}
            Subscription tier, billing cycle, Stripe customer/subscription IDs, credit deductions,
            and automatic refunds — processed to fulfill paid plans and statutory accounting
            obligations (Art. 6(1)(b) and Art. 6(1)(c) GDPR).
          </li>
          <li>
            <strong className="text-[#F8FAFC]">Security &amp; Server Logs:</strong> Minimal HTTP
            error and rate-limit logs required to prevent abuse and protect platform availability
            (Art. 6(1)(f) GDPR).
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          3. Infrastructure &amp; Sub-Processors
        </h2>
        <p>
          We work only with vetted infrastructure partners required to operate{' '}
          {LEGAL_ENTITY.brandName}. Where processing involves transfers outside the EEA, we rely on
          EU adequacy decisions or Standard Contractual Clauses (Art. 46 GDPR).
        </p>
        <div className="divide-y divide-white/[0.09] rounded-xl border border-white/[0.09] bg-[#111215]">
          {SUB_PROCESSORS.map((proc) => (
            <div key={proc.name} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#f7f8f8]">{proc.name}</h3>
                <span className="font-mono text-[11px] text-[#8a8f98]">{proc.basis}</span>
              </div>
              <p className="mt-1.5 text-sm text-[#d0d6e0]">{proc.purpose}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          4. Browser Storage (`localStorage` &amp; Essential Cookies)
        </h2>
        <p>
          {LEGAL_ENTITY.brandName} uses strictly necessary browser storage (`localStorage`,
          `sessionStorage`, and essential session cookies) solely to keep you signed in, preserve
          your active workspace drafts and UI layout preferences, and remember a selected plan
          during sign-up. We do not load third-party ad networks or cross-site tracking pixels on
          public pages.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">5. Data Retention</h2>
        <p>
          Account and workspace data are stored for as long as your account remains active. When
          you delete your account or request deletion, workspace records are removed promptly,
          except for billing and invoice records that we are legally required to retain under
          German commercial and tax law (HGB / AO, typically 6 to 10 years).
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">6. Your Rights Under the GDPR</h2>
        <p>Under the GDPR, you have the right at any time to:</p>
        <ul className="list-disc space-y-2 pl-5 text-[#CBD5E1]">
          <li>Request access to the personal data we store about you (Art. 15 GDPR).</li>
          <li>Request rectification of inaccurate or incomplete data (Art. 16 GDPR).</li>
          <li>Request erasure of your account and personal data (Art. 17 GDPR).</li>
          <li>Request restriction of processing (Art. 18 GDPR).</li>
          <li>Receive your data in a structured, machine-readable format (Art. 20 GDPR).</li>
          <li>Object to processing based on legitimate interests (Art. 21 GDPR).</li>
          <li>
            Lodge a complaint with a supervisory data protection authority in your EU member state
            (Art. 77 GDPR).
          </li>
        </ul>
        <p className="pt-1">
          To exercise any of these rights, email{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>{' '}
          from your registered account email address.
        </p>
      </section>
    </PublicLegalLayout>
  );
};
