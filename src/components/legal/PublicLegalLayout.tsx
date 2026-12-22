import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { LEGAL_ENTITY } from '../../config/legalEntity';

export type PublicLegalRoute = '/impressum' | '/privacy' | '/terms' | '/withdraw';

export interface PublicLegalLayoutProps {
  activeRoute: PublicLegalRoute;
  eyebrow: string;
  title: string;
  subtitle: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

const LEGAL_NAV_LINKS: ReadonlyArray<{ path: PublicLegalRoute; label: string }> = [
  { path: '/impressum', label: 'Impressum' },
  { path: '/privacy', label: 'Privacy Policy' },
  { path: '/terms', label: 'Terms of Service' },
  { path: '/withdraw', label: 'Withdraw from contract' },
];

export const PublicLegalLayout: React.FC<PublicLegalLayoutProps> = ({
  activeRoute,
  eyebrow,
  title,
  subtitle,
  onNavigate,
  children,
}) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-[#0B0D10] text-[#F8FAFC] font-sans antialiased selection:bg-amber-500/25 selection:text-white">
      <header
        className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#0B0D10]/95 backdrop-blur-md"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="mx-auto flex min-h-[64px] max-w-4xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            data-testid="legal-back-home-link"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-sm font-medium text-[#CBD5E1] transition hover:text-[#F8FAFC]"
          >
            <ArrowLeft className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <span>Back to {LEGAL_ENTITY.brandName}</span>
          </a>

          <nav aria-label="Legal pages" className="hidden items-center gap-5 sm:flex">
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
                      ? 'font-semibold text-amber-400'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        <div className="border-b border-white/[0.08] pb-8">
          <p className="font-mono text-xs font-medium tracking-[0.14em] text-amber-400">
            {eyebrow}
          </p>
          <h1 className="mt-3 text-balance text-3xl font-semibold tracking-[-0.03em] text-[#F8FAFC] sm:text-4xl">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#A1A1AA]">
            {subtitle}
          </p>
        </div>

        <article className="mt-10 space-y-10 text-[15px] leading-relaxed text-[#CBD5E1]">
          {children}
        </article>
      </main>

      <footer className="border-t border-white/[0.08] py-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-[#94A3B8]">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap px-1.5 transition hover:text-[#F8FAFC]"
            >
              Home
            </a>
            {LEGAL_NAV_LINKS.map((item) => (
              <a
                key={item.path}
                href={item.path}
                onClick={(e) => handleLinkClick(e, item.path)}
                className={`inline-flex min-h-[44px] items-center whitespace-nowrap transition ${
                  item.path === activeRoute
                    ? 'font-semibold text-amber-400'
                    : 'hover:text-[#F8FAFC]'
                }`}
              >
                {item.label}
              </a>
            ))}
            <a
              href="/withdraw?mode=cancel"
              onClick={(e) => handleLinkClick(e, '/withdraw?mode=cancel')}
              className="inline-flex min-h-[44px] items-center whitespace-nowrap transition hover:text-[#F8FAFC]"
            >
              Cancel subscription
            </a>
            <a
              href={`mailto:${LEGAL_ENTITY.supportEmail}`}
              className="inline-flex min-h-[44px] items-center whitespace-nowrap transition hover:text-[#F8FAFC]"
            >
              {LEGAL_ENTITY.supportEmail}
            </a>
          </div>
          <p className="font-mono text-xs text-[#71717A]">
            © {LEGAL_ENTITY.lastUpdated} {LEGAL_ENTITY.brandName}
          </p>
        </div>
      </footer>
    </div>
  );
};
