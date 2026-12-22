import React, { useEffect } from 'react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { PublicLegalLayout } from './PublicLegalLayout';

export interface LegalPageProps {
  onNavigate: (path: string) => void;
}

export const ImpressumPage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  useEffect(() => {
    document.title = `Impressum — ${LEGAL_ENTITY.brandName}`;
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <PublicLegalLayout
      activeRoute="/impressum"
      eyebrow="LEGAL NOTICE · § 5 DDG"
      title="Impressum"
      subtitle={`Mandatory provider identification for ${LEGAL_ENTITY.domain} in accordance with § 5 DDG (Digitale-Dienste-Gesetz) and § 18 Abs. 2 MStV.`}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          1. Information Pursuant to § 5 DDG
        </h2>
        <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-5 text-sm leading-7 text-[#d0d6e0]">
          <p className="font-semibold text-[#f7f8f8]">{LEGAL_ENTITY.brandName}</p>
          <p>{LEGAL_ENTITY.operatorFullName}</p>
          <p>{LEGAL_ENTITY.streetAddress}</p>
          <p>{LEGAL_ENTITY.postalCodeCity}</p>
          <p>{LEGAL_ENTITY.country}</p>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">2. Electronic Contact</h2>
        <p>
          Email:{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="inline-flex min-h-[44px] items-center font-medium text-[#f7f8f8] underline underline-offset-4 transition hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>
        </p>
        <p>
          Website:{' '}
          <a
            href={LEGAL_ENTITY.siteUrl}
            className="inline-flex min-h-[44px] items-center font-medium text-[#f7f8f8] underline underline-offset-4 transition hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.siteUrl}
          </a>
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">3. VAT &amp; Tax Information</h2>
        <p>{LEGAL_ENTITY.vatIdNotice}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          4. Editorial Responsibility (§ 18 Abs. 2 MStV)
        </h2>
        <p>{LEGAL_ENTITY.responsibleForContent}</p>
        <p className="text-sm text-[#8a8f98]">
          Address as stated in Section 1 above.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          5. EU Dispute Resolution &amp; Consumer Arbitration (§ 36 VSBG)
        </h2>
        <p>
          The European Commission previously provided a platform for Online Dispute Resolution
          (ODR). Regardless of ODR availability, we are neither obliged nor willing to participate
          in dispute resolution proceedings before a consumer arbitration board
          (Verbraucherschlichtungsstelle).
        </p>
        <p>
          For billing, account, or legal inquiries, please contact us directly at{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>
          .
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          6. Liability for Content &amp; External Links
        </h2>
        <p>
          As a service provider, we are responsible for our own content on these pages under general
          law in accordance with § 7 Abs. 1 DDG. However, we are not obligated to monitor
          transmitted or stored third-party information or to investigate circumstances indicating
          unlawful activity. Obligations to remove or block the use of information under general
          laws remain unaffected once we become aware of a concrete infringement.
        </p>
        <p>
          Our service may link to external third-party websites (such as public social video URLs
          analyzed at a creator&apos;s request) over whose contents we have no control. The
          respective provider or operator of linked pages is always responsible for their content.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">7. Copyright</h2>
        <p>
          The software interface, brand marks, visual assets, and documentation created by{' '}
          {LEGAL_ENTITY.brandName} are subject to German and European copyright law. Reproduction,
          editing, distribution, or any form of commercial exploitation beyond statutory limits
          requires written permission. Scripts, shot lists, storyboards, and video edits created by
          you inside {LEGAL_ENTITY.brandName} remain yours under our{' '}
          <a
            href="/terms"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onNavigate('/terms');
            }}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            Terms of Service
          </a>
          .
        </p>
      </section>
    </PublicLegalLayout>
  );
};
