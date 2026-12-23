import React, { useEffect } from 'react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { PublicLegalLayout } from './PublicLegalLayout';
import type { LegalPageProps } from './ImpressumPage';
import { useLanguage } from '../../i18n/LanguageContext';

const SUB_PROCESSORS = [
  { id: 'supabase', name: 'Supabase' },
  { id: 'railway', name: 'Railway (EU West)' },
  { id: 'r2', name: 'Cloudflare R2' },
  { id: 'stripe', name: 'Stripe' },
  { id: 'vertex', name: 'Google Cloud / Vertex AI' },
  { id: 'scrapecreators', name: 'ScrapeCreators' },
] as const;

export const PrivacyPolicyPage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  const { t } = useLanguage();

  useEffect(() => {
    document.title = t('public.router.titles.privacy');
    window.scrollTo({ top: 0 });
  }, [t]);

  return (
    <PublicLegalLayout
      activeRoute="/privacy"
      eyebrow={t('public.legal.privacy.eyebrow')}
      title={t('public.legal.privacy.title')}
      subtitle={t('public.legal.privacy.subtitle', { brand: LEGAL_ENTITY.brandName })}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.privacy.s1Title')}
        </h2>
        <p>{t('public.legal.privacy.s1Intro', { domain: LEGAL_ENTITY.domain })}</p>
        <div className="rounded-xl border border-white/[0.09] bg-[#111215] p-5 text-sm leading-7 text-[#d0d6e0]">
          <p className="font-semibold text-[#f7f8f8]">{LEGAL_ENTITY.brandName}</p>
          <p>{LEGAL_ENTITY.operatorFullName}</p>
          <p>{LEGAL_ENTITY.streetAddress}</p>
          <p>
            {LEGAL_ENTITY.postalCodeCity}, {LEGAL_ENTITY.country}
          </p>
          <p>
            {t('public.legal.privacy.contactLabel')}{' '}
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
          {t('public.legal.privacy.s2Title')}
        </h2>
        <ul className="list-disc space-y-2.5 pl-5 text-[#CBD5E1]">
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.privacy.s2Item1Title')}</strong>{' '}
            {t('public.legal.privacy.s2Item1Body')}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.privacy.s2Item2Title')}</strong>{' '}
            {t('public.legal.privacy.s2Item2Body')}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.privacy.s2Item3Title')}</strong>{' '}
            {t('public.legal.privacy.s2Item3Body')}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.privacy.s2Item4Title')}</strong>{' '}
            {t('public.legal.privacy.s2Item4Body')}
          </li>
          <li>
            <strong className="text-[#F8FAFC]">{t('public.legal.privacy.s2Item5Title')}</strong>{' '}
            {t('public.legal.privacy.s2Item5Body')}
          </li>
        </ul>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.privacy.s3Title')}
        </h2>
        <p>{t('public.legal.privacy.s3Intro', { brand: LEGAL_ENTITY.brandName })}</p>
        <div className="divide-y divide-white/[0.09] rounded-xl border border-white/[0.09] bg-[#111215]">
          {SUB_PROCESSORS.map((proc) => (
            <div key={proc.id} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#f7f8f8]">{proc.name}</h3>
                <span className="font-mono text-[11px] text-[#8a8f98]">
                  {t(`public.legal.privacy.subprocessors.${proc.id}.basis`)}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-[#d0d6e0]">
                {t(`public.legal.privacy.subprocessors.${proc.id}.purpose`)}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.privacy.s4Title')}
        </h2>
        <p>{t('public.legal.privacy.s4Body', { brand: LEGAL_ENTITY.brandName })}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.privacy.s5Title')}
        </h2>
        <p>{t('public.legal.privacy.s5Body')}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.privacy.s6Title')}
        </h2>
        <p>{t('public.legal.privacy.s6Intro')}</p>
        <ul className="list-disc space-y-2 pl-5 text-[#CBD5E1]">
          <li>{t('public.legal.privacy.s6R1')}</li>
          <li>{t('public.legal.privacy.s6R2')}</li>
          <li>{t('public.legal.privacy.s6R3')}</li>
          <li>{t('public.legal.privacy.s6R4')}</li>
          <li>{t('public.legal.privacy.s6R5')}</li>
          <li>{t('public.legal.privacy.s6R6')}</li>
          <li>{t('public.legal.privacy.s6R7')}</li>
        </ul>
        <p className="pt-1">
          {t('public.legal.privacy.s6OutroPrefix')}{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>{' '}
          {t('public.legal.privacy.s6OutroSuffix')}
        </p>
      </section>
    </PublicLegalLayout>
  );
};
