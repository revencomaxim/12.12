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
        ? 'text-amber-300'
        : display.grossMarginTone === 'rose'
          ? 'text-rose-300'
          : 'text-[#CBD5E1]';

  return (
    <section
      data-testid="admin-billing-telemetry-card"
      className="rounded-3xl border border-cyan-400/25 bg-[#0D1117]/92 backdrop-blur-xl p-5 md:p-6 space-y-5 shadow-[0_20px_54px_rgba(0,0,0,0.45)] overflow-x-hidden"
    >
      {/* Header + Period Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-cyan-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Owner Only · Live Unit Economics</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC] mt-0.5">
            Live Margin &amp; API Cost Telemetry
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center rounded-full border border-white/[0.1] bg-[#090C10] p-0.5">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-full font-mono text-xs font-semibold cursor-pointer transition-colors ${
                  days === d
                    ? 'bg-cyan-400 text-[#090B0E]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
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
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.04] hover:border-cyan-400/45 text-xs font-medium text-[#E2E8F0] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-300 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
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
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Est. Active MRR</span>
            <Euro className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.mrrLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">
            {totalPaidSubs > 0
              ? `${totalPaidSubs} paid · ${subs?.freeUsers ?? 0} free`
              : `No paid subscribers yet · ${subs?.freeUsers ?? 0} free`}
          </div>
          {subs && totalPaidSubs > 0 && (
            <div className="text-[10px] font-mono text-[#64748B] truncate">
              S:{subs.starterMonthly}m/{subs.starterYearly}y · P:{subs.proMonthly}m/{subs.proYearly}y ·
              St:{subs.studioMonthly}m/{subs.studioYearly}y
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Total API Spend ({days}d)</span>
            <Cpu className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.apiCostEurLabel}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
            {display.apiCostUsdLabel} USD (Vertex + ScrapeCreators)
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Est. Stripe Fees</span>
            <Activity className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {display.stripeFeesLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">2.9% + €0.25/mo est.</div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Live Gross Margin</span>
            <Percent className="w-3.5 h-3.5 text-emerald-300" />
          </div>
          <div className={`text-xl font-semibold font-mono tabular-nums ${marginColorClass}`}>
            {display.grossMarginLabel}
          </div>
          <div className="text-[11px] text-[#94A3B8]">
            {display.hasRevenue ? 'Target >= 40% (emerald)' : '€0.00 spend · No paid MRR yet'}
          </div>
        </div>
      </div>

      {/* Empty-State Notice */}
      {report && display.isEmptySpend && report.spendByAction.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-xs text-[#94A3B8]">
          €0.00 spend · No paid subscribers or metered API events recorded in the last {days} days yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Table 1: Spend by Tool / Action */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-2.5 min-w-0">
            <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">
              Spend by Tool / Action
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[320px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">Action</th>
                    <th className="py-1.5 px-2 font-medium text-right">Calls</th>
                    <th className="py-1.5 px-2 font-medium text-right">Credits</th>
                    <th className="py-1.5 pl-2 font-medium text-right">Est. USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {(report?.spendByAction || []).slice(0, 8).map((row) => (
                    <tr key={row.actionKey} className="text-[#E2E8F0]">
                      <td className="py-1.5 pr-2 truncate max-w-[160px]">{row.actionKey}</td>
                      <td className="py-1.5 px-2 text-right text-[#94A3B8]">{row.calls}</td>
                      <td className="py-1.5 px-2 text-right text-amber-200">{row.creditsBurned}</td>
                      <td className="py-1.5 pl-2 text-right text-cyan-200">
                        ${row.estimatedUsdCost.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                  {(!report || report.spendByAction.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">
                        No metered actions yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 2: Spend by AI Model */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-2.5 min-w-0">
            <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">
              Spend by AI Model
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[340px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">Model</th>
                    <th className="py-1.5 px-2 font-medium text-right">Calls</th>
                    <th className="py-1.5 px-2 font-medium text-right">In / Cache / Out</th>
                    <th className="py-1.5 pl-2 font-medium text-right">Est. USD</th>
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
                  {(!report || report.spendByModel.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">
                        No model telemetry yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Table 3: Top Cost Users */}
          <div className="lg:col-span-2 rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-2.5 min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#94A3B8]">
              <Users className="w-3.5 h-3.5 text-amber-400" />
              <span>Top Cost Users ({days}d)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[340px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10.5px] font-mono text-[#64748B]">
                    <th className="py-1.5 pr-2 font-medium">User</th>
                    <th className="py-1.5 px-2 font-medium">Plan</th>
                    <th className="py-1.5 px-2 font-medium text-right">Credits Burned</th>
                    <th className="py-1.5 pl-2 font-medium text-right">Est. USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {(report?.topCostUsers || []).slice(0, 10).map((row) => (
                    <tr key={row.userId} className="text-[#E2E8F0]">
                      <td className="py-1.5 pr-2">{maskUserId(row.userId)}</td>
                      <td className="py-1.5 px-2 uppercase text-[10.5px] text-amber-200">
                        {row.planTier}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#CBD5E1]">{row.creditsBurned}</td>
                      <td className="py-1.5 pl-2 text-right text-cyan-200">
                        ${row.estimatedUsdCost.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                  {(!report || report.topCostUsers.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[#64748B]">
                        No user spend recorded yet
                      </td>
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
