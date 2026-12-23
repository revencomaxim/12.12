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
import { useLanguage } from '../../i18n/LanguageContext';

export const TermsOfServicePage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  const { language, t } = useLanguage();

  useEffect(() => {
    document.title = t('public.router.titles.terms');
    window.scrollTo({ top: 0 });
  }, [t]);

  return (
    <PublicLegalLayout
      activeRoute="/terms"
      eyebrow={t('public.legal.terms.eyebrow')}
      title={t('public.legal.terms.title')}
      subtitle={t('public.legal.terms.subtitle', { domain: LEGAL_ENTITY.domain })}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s1Title')}
        </h2>
        <p>
          {t('public.legal.terms.s1Body', {
            brand: LEGAL_ENTITY.brandName,
            domain: LEGAL_ENTITY.domain,
          })}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s2Title')}
        </h2>
        <p>
          {t('public.legal.terms.s2BodyPrefix')}{' '}
          <strong className="text-[#F8FAFC]">
            {t('public.legal.terms.s2CreditsHighlight', {
              credits: PUBLIC_FREE_STARTER_CREDITS,
            })}
          </strong>
          {t('public.legal.terms.s2BodySuffix')}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s3Title')}
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s3Item1Title')}</strong>{' '}
            {t('public.legal.terms.s3Item1Body', {
              starterName: t('public.landing.pricing.plans.starter.name'),
              starterMo: formatEurCents(PUBLIC_PLANS.starter.monthlyPriceCents, {
                trimWholeEuros: true,
              }),
              starterYr: formatEurCents(PUBLIC_PLANS.starter.yearlyPriceCents, {
                trimWholeEuros: true,
              }),
              starterCr: PUBLIC_PLANS.starter.monthlyCredits,
              proName: t('public.landing.pricing.plans.pro.name'),
              proMo: formatEurCents(PUBLIC_PLANS.pro.monthlyPriceCents, {
                trimWholeEuros: true,
              }),
              proYr: formatEurCents(PUBLIC_PLANS.pro.yearlyPriceCents, {
                trimWholeEuros: true,
              }),
              proCr: PUBLIC_PLANS.pro.monthlyCredits,
              studioName: t('public.landing.pricing.plans.studio.name'),
              studioMo: formatEurCents(PUBLIC_PLANS.studio.monthlyPriceCents, {
                trimWholeEuros: true,
              }),
              studioYr: formatEurCents(PUBLIC_PLANS.studio.yearlyPriceCents, {
                trimWholeEuros: true,
              }),
              studioCr: PUBLIC_PLANS.studio.monthlyCredits.toLocaleString(language),
            })}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s3Item2Title')}</strong>{' '}
            {t('public.legal.terms.s3Item2Body')}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s3Item3Title')}</strong>{' '}
            {t('public.legal.terms.s3Item3Body', {
              pack1Label: PUBLIC_TOPUP_PACKS[0].label,
              pack1Price: formatEurCents(PUBLIC_TOPUP_PACKS[0].unitAmountCents),
              pack2Label: PUBLIC_TOPUP_PACKS[1].label,
              pack2Price: formatEurCents(PUBLIC_TOPUP_PACKS[1].unitAmountCents),
            })}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s3Item4Title')}</strong>{' '}
            {t('public.legal.terms.s3Item4Body')}
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s4Title')}
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s4Item1Title')}</strong>{' '}
            {t('public.legal.terms.s4Item1Body', {
              breakdownCost: PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown,
              adaptCost: PUBLIC_TOOL_CREDIT_COSTS.expressAdapt,
              offsetCost: PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset,
            })}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.terms.s4Item2Title')}</strong>{' '}
            {t('public.legal.terms.s4Item2Body', { brand: LEGAL_ENTITY.brandName })}
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s5Title')}
        </h2>
        <p>{t('public.legal.terms.s5Body', { brand: LEGAL_ENTITY.brandName })}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s6Title')}
        </h2>
        <p>{t('public.legal.terms.s6Body')}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.terms.s7Title')}
        </h2>
        <p>
          {t('public.legal.terms.s7BodyPrefix')}{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>
          .
        </p>
      </section>
    </PublicLegalLayout>
  );
};
