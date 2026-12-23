import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { LEGAL_ENTITY } from '../../config/legalEntity';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageSwitcher } from '../LanguageSwitcher';

export type PublicLegalRoute = '/impressum' | '/privacy' | '/terms' | '/withdraw';

export interface PublicLegalLayoutProps {
  activeRoute: PublicLegalRoute;
  eyebrow: string;
  title: string;
  subtitle: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

const LEGAL_NAV_LINKS: ReadonlyArray<{ path: PublicLegalRoute; labelKey: string }> = [
  { path: '/impressum', labelKey: 'public.legal.layout.impressum' },
  { path: '/privacy', labelKey: 'public.legal.layout.privacy' },
  { path: '/terms', labelKey: 'public.legal.layout.terms' },
  { path: '/withdraw', labelKey: 'public.legal.layout.withdraw' },
];

export const PublicLegalLayout: React.FC<PublicLegalLayoutProps> = ({
  activeRoute,
  eyebrow,
  title,
  subtitle,
  onNavigate,
  children,
}) => {
  const { t } = useLanguage();

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[#08090a] text-[#f7f8f8] font-sans antialiased selection:bg-[#7c3aed]/25 selection:text-white">
      <header
        className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#08090a]/90 backdrop-blur-md"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto flex min-h-[64px] max-w-4xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            data-testid="legal-back-home-link"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium text-[#d0d6e0] transition hover:text-[#f7f8f8]"
          >
            <ArrowLeft className="h-4 w-4 text-[#8a8f98]" aria-hidden="true" />
            <span>{t('public.legal.layout.backToBrand', { brand: LEGAL_ENTITY.brandName })}</span>
          </a>

          <div className="flex items-center gap-3">
            <nav
              aria-label={t('public.legal.layout.legalPagesAria')}
              className="hidden items-center gap-4 md:flex"
            >
              {LEGAL_NAV_LINKS.map((item) => {
                const isActive = item.path === activeRoute;
                return (
                  <a
                    key={item.path}
                    href={item.path}
                    onClick={(e) => handleLinkClick(e, item.path)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex min-h-[44px] items-center whitespace-nowrap text-sm transition ${
                      isActive
                        ? 'font-semibold text-[#f7f8f8]'
                        : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                    }`}
                  >
                    {t(item.labelKey)}
                  </a>
                );
              })}
            </nav>
            <LanguageSwitcher variant="compact" align="right" />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="border-b border-white/[0.09] pb-8">
          <p className="font-mono text-xs font-medium tracking-[0.14em] text-[#8a8f98]">
            {eyebrow}
          </p>
          <h1 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.03em] text-[#f7f8f8] sm:text-4xl">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#8a8f98]">
            {subtitle}
          </p>
        </div>

        <article className="mt-10 space-y-10 text-[15px] leading-relaxed text-[#d0d6e0]">
          {children}
        </article>
      </main>

      <footer className="border-t border-white/[0.08] py-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-[#8a8f98]">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap px-1.5 transition hover:text-[#f7f8f8]"
            >
              {t('public.legal.layout.home')}
            </a>
            {LEGAL_NAV_LINKS.map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => handleLinkClick(e, item.path)}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap px-1.5 transition ${
                  item.path === activeRoute
                    ? 'font-semibold text-[#f7f8f8]'
                    : 'hover:text-[#f7f8f8]'
                }`}
              >
                {t(item.labelKey)}
              </a>
            ))}
            <a
              href="/withdraw?mode=cancel"
              onClick={(e) => handleLinkClick(e, '/withdraw?mode=cancel')}
              className="inline-flex min-h-[44px] items-center whitespace-nowrap transition hover:text-[#f7f8f8]"
            >
              {t('public.legal.layout.cancelSubscription')}
            </a>
            <a
              href={`mailto:${LEGAL_ENTITY.supportEmail}`}
              className="inline-flex min-h-[44px] items-center whitespace-nowrap transition hover:text-[#f7f8f8]"
            >
              {LEGAL_ENTITY.supportEmail}
            </a>
          </div>
          <p className="font-mono text-xs text-[#8a8f98]">
            © {LEGAL_ENTITY.lastUpdated} {LEGAL_ENTITY.brandName}
          </p>
        </div>
      </footer>
    </div>
  );
};
