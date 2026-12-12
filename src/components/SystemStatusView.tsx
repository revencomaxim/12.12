import React from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Radar,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type {
  OverallSystemStatus,
  SystemHealthSnapshot,
} from '../hooks/useSystemHealth';

interface SystemStatusViewProps {
  health: SystemHealthSnapshot | null;
  loading: boolean;
  error: string | null;
  status: OverallSystemStatus;
  onRefresh: () => void;
}

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({
  health,
  loading,
  error,
  status,
  onRefresh,
}) => {
  const cards = [
    {
      id: 'supabase',
      title: 'Supabase Database',
      subtitle: 'PostgreSQL + Reels, Creators & Strategy Board storage',
      ok: Boolean(health?.supabaseOk),
      icon: Database,
      detail: health?.supabaseOk
        ? 'Connected (service_role active)'
        : health?.supabaseError || 'Not configured or unreachable',
    },
    {
      id: 'r2',
      title: 'Cloudflare R2 Bridge',
      subtitle: 'Permanent 9:16 video & thumbnail media cache',
      ok: Boolean(health?.r2Ok),
      icon: Cloud,
      detail: health?.r2Ok
        ? `${health.r2Mode || 'Worker Bridge'} · ${health.r2Bucket || 'bucket ready'}`
        : health?.r2Error || 'Worker upload ping unavailable',
    },
    {
      id: 'scrapecreators',
      title: 'ScrapeCreators API',
      subtitle: 'Popular Search, Creator Snowballing & live play counts',
      ok: Boolean(health?.scrapeCreatorsOk),
      icon: Radar,
      detail: health?.scrapeCreatorsOk
        ? health.scrapeCreatorsTelemetry
          ? `Ready · ${health.scrapeCreatorsTelemetry.api_calls_made} live calls · ${health.scrapeCreatorsTelemetry.cache_hits_count} cache hits · ~${health.scrapeCreatorsTelemetry.credits_saved_est} credits saved`
          : 'API credentials configured & ready'
        : 'SCRAPECREATORS_API_KEY missing or disabled',
    },
    {
      id: 'agent',
      title: 'AI Agent Runtime',
      subtitle: 'Gemini synthesis, breakdown, & script generation pipeline',
      ok: health ? health.geminiOk !== false : false,
      icon: Cpu,
      detail:
        health && health.geminiOk !== false
          ? 'Streaming & structured synthesis ready'
          : 'Check server health response',
    },
  ];

  const badgeLabel =
    status === 'healthy'
      ? 'ALL SYSTEMS OPERATIONAL'
      : status === 'degraded'
        ? 'PARTIAL DEGRADATION'
        : status === 'auth-required'
          ? 'SIGN IN TO RUN PROBES'
          : status === 'offline'
            ? 'HEALTH CHECK FAILED'
            : 'CHECKING SERVICES';

  const badgeColor =
    status === 'healthy'
      ? 'bg-[#123138] border-[#1D4D57] text-[#38B27A]'
      : status === 'degraded' || status === 'auth-required'
        ? 'bg-[#261D12] border-[#E89D3C]/50 text-[#E89D3C]'
        : 'bg-[#2A1416] border-[#E04F4F]/50 text-[#E04F4F]';

  return (
    <main
      data-testid="system-status-view"
      className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
    >
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#222B35]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-[#E89D3C]" />
            <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">
              INFRASTRUCTURE DIAGNOSTICS
            </span>
          </div>
          <h1 className="font-title text-[22px] font-semibold text-[#F3F5F7]">
            System Status
          </h1>
          <p className="text-[13px] text-[#8D99A6]">
            Live probe of database, Cloudflare R2 media bridge, discovery scraper, and AI runtime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-testid="system-status-overall-badge"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] border font-mono text-[11px] font-semibold ${badgeColor}`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'healthy'
                  ? 'bg-[#38B27A]'
                  : status === 'degraded'
                    ? 'bg-[#E89D3C]'
                    : 'bg-[#E04F4F]'
              }`}
            />
            {badgeLabel}
          </span>

          <button
            type="button"
            data-testid="system-status-refresh-btn"
            disabled={loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[6px] bg-[#E89D3C] text-[#0B0E11] text-[12px] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Testing...' : 'Run Health Check'}</span>
          </button>
        </div>
      </header>

      {status === 'auth-required' && (
        <div className="bg-[#261D12] border border-[#E89D3C]/40 rounded-[10px] px-4 py-3 text-[13px] text-[#F3D2A2]">
          Diagnostics require an active studio session. Sign in with Google or start a guest session in Profile &amp; Brand DNA to test live Supabase, R2, and ScrapeCreators connectivity.
        </div>
      )}

      {error && (
        <div className="bg-[#2A1416] border border-[#E04F4F]/45 rounded-[10px] px-4 py-3 text-[13px] text-[#F8B4B4]">
          Health check error: {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <section
              key={card.id}
              data-testid={`health-card-${card.id}`}
              className="bg-[#13181E]/90 backdrop-blur-md border border-[#222B35] hover:border-[#E89D3C]/45 hover:-translate-y-0.5 transition-all duration-200 rounded-[10px] p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-[6px] bg-[#0B0E11] border border-[#222B35] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[#E89D3C]" />
                  </div>
                  <div className="space-y-0.5">
                    <h2 className="text-[14px] font-semibold text-[#F3F5F7]">
                      {card.title}
                    </h2>
                    <p className="text-[12px] text-[#8D99A6]">{card.subtitle}</p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border font-mono text-[11px] shrink-0 ${
                    card.ok
                      ? 'bg-[#123138] border-[#1D4D57] text-[#38B27A]'
                      : 'bg-[#2A1416] border-[#E04F4F]/45 text-[#E04F4F]'
                  }`}
                >
                  {card.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{card.ok ? 'ONLINE' : 'CHECK'}</span>
                </span>
              </div>

              <div className="pt-3 border-t border-[#222B35] font-mono text-[11px] text-[#8D99A6] break-all">
                {card.detail}
              </div>
            </section>
          );
        })}
      </div>

      {health?.checkedAt && (
        <div className="text-[11px] font-mono text-[#5B6773]">
          Last checked: {new Date(health.checkedAt).toLocaleString()}
          {health.r2PublicBaseUrl ? ` · CDN: ${health.r2PublicBaseUrl}` : ''}
        </div>
      )}
    </main>
  );
};
