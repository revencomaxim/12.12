import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Database,
  Image as ImageIcon,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useBillingWallet } from '../contexts/BillingWalletContext';
import { getSupabaseAccessToken } from '../lib/supabaseClient';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';

export interface GlobalVaultGrowthStatsView {
  totalCachedReels: number;
  totalTrackedCreators: number;
  thumbCachedReels: number;
  r2ThumbnailCoveragePct: number;
  newReelsLast24h: number;
  checkedAt: string;
}

export function formatVaultGrowthStatCount(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return '0';
  }
  return Math.round(value).toLocaleString();
}

export function formatVaultCoverageLabel(pct: number | null | undefined): string {
  if (typeof pct !== 'number' || !Number.isFinite(pct) || pct <= 0) {
    return '0%';
  }
  const bounded = Math.min(100, Math.max(0, pct));
  return Number.isInteger(bounded) ? `${bounded}%` : `${bounded.toFixed(1)}%`;
}

export const AdminVaultGrowthCard: React.FC = () => {
  useRequireNamespace('workspace');
  const { t, language } = useLanguage();
  const wallet = useBillingWallet();
  const [stats, setStats] = useState<GlobalVaultGrowthStatsView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadVaultStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        throw new Error('Sign in as owner to inspect shared Vault growth counters.');
      }
      const res = await fetch('/api/system/vault-stats', {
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
            : `Failed to load Vault growth stats (${res.status})`
        );
      }
      const data = (await res.json()) as GlobalVaultGrowthStatsView;
      setStats({
        totalCachedReels: Number(data.totalCachedReels ?? 0) || 0,
        totalTrackedCreators: Number(data.totalTrackedCreators ?? 0) || 0,
        thumbCachedReels: Number(data.thumbCachedReels ?? 0) || 0,
        r2ThumbnailCoveragePct: Number(data.r2ThumbnailCoveragePct ?? 0) || 0,
        newReelsLast24h: Number(data.newReelsLast24h ?? 0) || 0,
        checkedAt: typeof data.checkedAt === 'string' ? data.checkedAt : new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Vault growth stats.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!wallet.isUnlimitedOwner) return;
    void loadVaultStats();
  }, [wallet.isUnlimitedOwner, loadVaultStats]);

  if (!wallet.isUnlimitedOwner) {
    return null;
  }

  return (
    <section
      data-testid="admin-vault-growth-card"
      className="rounded-3xl border border-white/[0.09] bg-[#111215] p-5 md:p-6 space-y-5 overflow-x-hidden"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#8a8f98]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
            <span>{t('workspace:adminVaultGrowth.sharedDiscoveryVaultExactSupabase')}</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold tracking-[-0.02em] text-[#f7f8f8] mt-0.5">{t('workspace:adminVaultGrowth.globalVaultGrowthAmpR2')}</h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="admin-vault-growth-refresh-btn"
            disabled={loading}
            onClick={() => void loadVaultStats()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-full border border-white/[0.1] bg-[#191a1f] hover:border-white/[0.22] text-xs font-medium text-[#f7f8f8] cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#d0d6e0] ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : t('workspace:adminAiLab.refresh')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-[#ef4444]/35 bg-[#ef4444]/12 px-4 py-3 text-xs text-[#fecaca] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[#ef4444] shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          data-testid="vault-stat-total-reels"
          className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
            <span>{t('workspace:adminVaultGrowth.totalCachedReels')}</span>
            <Database className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
            {loading && !stats ? '…' : formatVaultGrowthStatCount(stats?.totalCachedReels)}
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">{t('workspace:adminVaultGrowth.globalReelsPermanentIndex')}</div>
        </div>

        <div
          data-testid="vault-stat-total-creators"
          className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
            <span>{t('workspace:adminVaultGrowth.totalTrackedCreators')}</span>
            <Users className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
            {loading && !stats ? '…' : formatVaultGrowthStatCount(stats?.totalTrackedCreators)}
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">{t('workspace:adminVaultGrowth.globalCreatorsNumericPk')}</div>
        </div>

        <div
          data-testid="vault-stat-thumb-coverage"
          className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
            <span>{t('workspace:adminVaultGrowth.r2ThumbnailCoverage')}</span>
            <ImageIcon className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#22c55e]">
            {loading && !stats ? '…' : formatVaultCoverageLabel(stats?.r2ThumbnailCoveragePct)}
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">
            {stats
              ? t('workspace:auto.thumbsMp4OnDemand', { v1: formatVaultGrowthStatCount(stats.thumbCachedReels) })
              : t('workspace:auto.permanentR2PostersMp4On')}
          </div>
        </div>

        <div
          data-testid="vault-stat-new-24h"
          className="rounded-2xl border border-white/[0.09] bg-[#08090a] p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#8a8f98]">
            <span>{t('workspace:adminVaultGrowth.newReelsLast24h')}</span>
            <Clock className="w-3.5 h-3.5 text-[#d0d6e0] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#f7f8f8]">
            {loading && !stats ? '…' : `+${formatVaultGrowthStatCount(stats?.newReelsLast24h)}`}
          </div>
          <div className="text-[11px] text-[#8a8f98] truncate">
            {stats?.checkedAt
              ? t('workspace:adminVaultGrowth.updatedAtTime', { time: new Date(stats.checkedAt).toLocaleTimeString(getIntlLocale(language)) })
              : t('workspace:auto.headOnlyExactCount')}
          </div>
        </div>
      </div>
    </section>
  );
};
