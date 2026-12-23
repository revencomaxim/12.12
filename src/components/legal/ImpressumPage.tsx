import React, { useEffect } from 'react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { PublicLegalLayout } from './PublicLegalLayout';
import { useLanguage } from '../../i18n/LanguageContext';

export interface LegalPageProps {
  onNavigate: (path: string) => void;
}

export const ImpressumPage: React.FC<LegalPageProps> = ({ onNavigate }) => {
  const { t } = useLanguage();

  useEffect(() => {
    document.title = t('public.router.titles.impressum');
    window.scrollTo({ top: 0 });
  }, [t]);

  return (
    <PublicLegalLayout
      activeRoute="/impressum"
      eyebrow={t('public.legal.impressum.eyebrow')}
      title={t('public.legal.impressum.title')}
      subtitle={t('public.legal.impressum.subtitle', { domain: LEGAL_ENTITY.domain })}
      onNavigate={onNavigate}
    >
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s1Title')}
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
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s2Title')}
        </h2>
        <p>
          {t('public.legal.impressum.emailLabel')}{' '}
          <a
            href={`mailto:${LEGAL_ENTITY.supportEmail}`}
            className="inline-flex min-h-[44px] items-center font-medium text-[#f7f8f8] underline underline-offset-4 transition hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.supportEmail}
          </a>
        </p>
        <p>
          {t('public.legal.impressum.websiteLabel')}{' '}
          <a
            href={LEGAL_ENTITY.siteUrl}
            className="inline-flex min-h-[44px] items-center font-medium text-[#f7f8f8] underline underline-offset-4 transition hover:text-[#d0d6e0]"
          >
            {LEGAL_ENTITY.siteUrl}
          </a>
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s3Title')}
        </h2>
        <p>{LEGAL_ENTITY.vatIdNotice}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s4Title')}
        </h2>
        <p>{LEGAL_ENTITY.responsibleForContent}</p>
        <p className="text-sm text-[#8a8f98]">
          {t('public.legal.impressum.addressAsAbove')}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s5Title')}
        </h2>
        <p>{t('public.legal.impressum.s5Body1')}</p>
        <p>
          {t('public.legal.impressum.s5Body2Prefix')}{' '}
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
          {t('public.legal.impressum.s6Title')}
        </h2>
        <p>{t('public.legal.impressum.s6Body1')}</p>
        <p>{t('public.legal.impressum.s6Body2')}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F8FAFC]">
          {t('public.legal.impressum.s7Title')}
        </h2>
        <p>
          {t('public.legal.impressum.s7BodyPrefix', { brand: LEGAL_ENTITY.brandName })}{' '}
          <a
            href="/terms"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onNavigate('/terms');
            }}
            className="font-medium text-[#f7f8f8] underline underline-offset-4 hover:text-[#d0d6e0]"
          >
            {t('public.legal.impressum.termsLink')}
          </a>
          .
        </p>
      </section>
    </PublicLegalLayout>
  );
};
