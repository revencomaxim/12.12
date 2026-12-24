import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Euro,
  Percent,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { getSupabaseAccessToken } from '../lib/supabaseClient';
import { formatAdminMarginDisplay } from '../utils/billingEvents';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface AdminTelemetryReport {
  periodDays: number;
  usdToEurRate: number;
  activeSubscriptions: {
    starterMonthly: number;
    starterYearly: number;
    proMonthly: number;
    proYearly: number;
    studioMonthly: number;
    studioYearly: number;
    freeUsers: number;
  };
  estimatedActiveMrrEur: number;
  totalEstimatedApiCostUsd: number;
  totalEstimatedApiCostEur: number;
  estimatedStripeFeesEur: number;
  liveGrossMarginPct: number;
  spendByAction: Array<{
    actionKey: string;
    calls: number;
    creditsBurned: number;
    estimatedUsdCost: number;
  }>;
  spendByModel: Array<{
    modelId: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    estimatedUsdCost: number;
  }>;
  topCostUsers: Array<{
    userId: string;
    planTier: string;
    creditsBurned: number;
    estimatedUsdCost: number;
  }>;
}

function maskUserId(raw: string): string {
  const clean = String(raw || '').trim();
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
}

function formatCompactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export const AdminBillingTelemetryCard: React.FC = () => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const wallet = useBillingWallet();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<AdminTelemetryReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTelemetry = useCallback(async (targetDays: 7 | 30 | 90) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Sign in as owner to load live margin telemetry.');
      }
      const res = await fetch(`/api/admin/billing-telemetry?days=${targetDays}`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'fetch',
        },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(
          typeof errBody?.error === 'string'
            ? errBody.error
            : `Failed to load margin telemetry (${res.status})`
        );
      }
      const data = (await res.json()) as AdminTelemetryReport;
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch billing telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!wallet.isUnlimitedOwner) return;
    void loadTelemetry(days);
  }, [wallet.isUnlimitedOwner, days, loadTelemetry]);

  // STRICTLY hidden unless verified owner
  if (!wallet.isUnlimitedOwner) {
    return null;
  }

  const display = formatAdminMarginDisplay(report || {});
  const subs = report?.activeSubscriptions;
  const totalPaidSubs = subs
    ? subs.starterMonthly +
      subs.starterYearly +
      subs.proMonthly +
      subs.proYearly +
      subs.studioMonthly +
      subs.studioYearly
    : 0;

  const marginColorClass =
    display.grossMarginTone === 'emerald'
      ? 'text-emerald-300'
      : display.grossMarginTone === 'amber'
        ? 'text-sky-300'
        : display.grossMarginTone === 'rose'
          ? 'text-rose-300'
          : 'text-[#d0d6e0]';

  return (
    <section
      data-testid="admin-billing-telemetry-card"
      className="rounded-3xl border border-white/[0.09] bg-[#111215] p-5 md:p-6 space-y-5 overflow-x-hidden"
    >
      {/* Header + Period Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#8a8f98]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#22c55e]" />
            <span>{t('workspace:adminBilling.ownerOnlyLiveUnitEconomics')}</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold tracking-[-0.02em] text-[#f7f8f8] mt-0.5">{t('workspace:adminBilling.liveMarginAmpApiCost')}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-full border border-white/[0.09] bg-[#08090a] p-0.5">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-full font-mono text-xs font-semibold cursor-pointer transition-colors ${
                  days === d
                    ? 'bg-[#ffffff] text-[#08090a]'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadTelemetry(days)}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#d0d6e0] ${loading ? 'animate-spin' : ''}`} />
            <span>{t('workspace:adminBilling.refresh')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>{t('workspace:adminBilling.estActiveMrr')}</span>
            <Euro className="w-3.5 h-3.5 text-[#34d399]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.mrrLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">
            {totalPaidSubs > 0
              ? t('workspace:auto.paidFree', { v1: totalPaidSubs, v2: subs?.freeUsers ?? 0 })
              : t('workspace:auto.noPaidSubscribersYetFree', { v1: subs?.freeUsers ?? 0 })}
          </div>
          {subs && totalPaidSubs > 0 && (
            <div className="text-[10px] font-mono text-[#64748B] truncate">
              S:{subs.starterMonthly}m/{subs.starterYearly}{t('workspace:adminBilling.yP')}{subs.proMonthly}m/{subs.proYearly}{t('workspace:adminBilling.ySt')}{subs.studioMonthly}m/{subs.studioYearly}y
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>{t('workspace:adminBilling.totalApiSpend')}{days}d)</span>
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.apiCostEurLabel}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
            {display.apiCostUsdLabel}{t('workspace:adminBilling.usdVertexScrapecreators')}</div>
        </div>

        <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>{t('workspace:adminBilling.estStripeFees')}</span>
            <Activity className="w-3.5 h-3.5 text-[#38bdf8]" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.stripeFeesLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">{t('workspace:adminBilling.k29025Mo')}</div>
        </div>

        <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>{t('workspace:adminBilling.liveGrossMargin')}</span>
            <Percent className="w-3.5 h-3.5 text-emerald-300" />
          </div>
          <div className={`text-xl font-semibold font-mono tabular-nums ${marginColorClass}`}>
            {display.grossMarginLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">
            {display.hasRevenue ? t('workspace:auto.target40Emerald') : t('workspace:auto.k000SpendNoPaid')}
          </div>
        </div>
      </div>

      {/* Empty-State Notice */}
      {report && display.isEmptySpend && (report.spendByAction ?? []).length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-xs text-[#94A3B8]">{t('workspace:adminBilling.k000SpendNoPaid')}{days}{t('workspace:adminBilling.daysYet')}</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Table 1: Spend by Tool / Action */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5 min-w-0">
            <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">{t('workspace:adminBilling.spendByToolAction')}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[320px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">{t('workspace:adminBilling.action')}</th>
                    <th className="py-1.5 px-2 font-medium text-right">{t('workspace:adminBilling.calls')}</th>
                    <th className="py-1.5 px-2 font-medium text-right">{t('workspace:adminBilling.credits')}</th>
                    <th className="py-1.5 pl-2 font-medium text-right">{t('workspace:adminBilling.estUsd')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {(report?.spendByAction || []).slice(0, 8).map((row) => (
                    <tr key={row.actionKey} className="text-[#E2E8F0]">
                      <td className="py-1.5 pr-2 truncate max-w-[160px]">{row.actionKey}</td>
                      <td className="py-1.5 px-2 text-right text-[#94A3B8]">{row.calls}</td>
                      <td className="py-1.5 px-2 text-right text-[#d0d6e0]">{row.creditsBurned}</td>
                      <td className="py-1.5 pl-2 text-right text-cyan-200">
                        ${row.estimatedUsdCost.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                  {(!report || (report.spendByAction ?? []).length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">{t('workspace:adminBilling.noMeteredActionsYet')}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 2: Spend by AI Model */}
          <div className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5 min-w-0">
            <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">{t('workspace:adminBilling.spendByAiModel')}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[340px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">{t('workspace:adminBilling.model')}</th>
                    <th className="py-1.5 px-2 font-medium text-right">{t('workspace:adminBilling.calls')}</th>
                    <th className="py-1.5 px-2 font-medium text-right">{t('workspace:adminBilling.inCacheOut')}</th>
                    <th className="py-1.5 pl-2 font-medium text-right">{t('workspace:adminBilling.estUsd')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {(report?.spendByModel || []).slice(0, 8).map((row) => (
                    <tr key={row.modelId} className="text-[#E2E8F0]">
                      <td className="py-1.5 pr-2 truncate max-w-[150px]">{row.modelId}</td>
                      <td className="py-1.5 px-2 text-right text-[#94A3B8]">{row.calls}</td>
                      <td className="py-1.5 px-2 text-right text-[11px] text-[#94A3B8]">
                        {formatCompactTokens(row.inputTokens)}/{formatCompactTokens(row.cachedTokens)}/
                        {formatCompactTokens(row.outputTokens)}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-cyan-200">
                        ${row.estimatedUsdCost.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                  {(!report || (report.spendByModel ?? []).length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">{t('workspace:adminBilling.noModelTelemetryYet')}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 3: Top Cost Users */}
          <div className="lg:col-span-2 rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-2.5 min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">
              <Users className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{t('workspace:adminBilling.topCostUsers')}{days}d)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[340px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">{t('workspace:adminBilling.user')}</th>
                    <th className="py-1.5 px-2 font-medium">{t('workspace:adminBilling.plan')}</th>
                    <th className="py-1.5 px-2 font-medium text-right">{t('workspace:adminBilling.creditsBurned')}</th>
                    <th className="py-1.5 pl-2 font-medium text-right">{t('workspace:adminBilling.estUsd')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {(report?.topCostUsers || []).slice(0, 10).map((row) => (
                    <tr key={row.userId} className="text-[#E2E8F0]">
                      <td className="py-1.5 pr-2">{maskUserId(row.userId)}</td>
                      <td className="py-1.5 px-2 uppercase text-[10.5px] text-[#38bdf8]">
                        {row.planTier}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#CBD5E1]">{row.creditsBurned}</td>
                      <td className="py-1.5 pl-2 text-right text-cyan-200">
                        ${row.estimatedUsdCost.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                  {(!report || (report.topCostUsers ?? []).length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">{t('workspace:adminBilling.noUserSpendRecordedYet')}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
