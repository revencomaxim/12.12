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
      className="rounded-3xl border border-[#E89D3C]/25 bg-[#111419]/90 backdrop-blur-xl p-5 md:p-6 space-y-5 shadow-[0_20px_54px_rgba(0,0,0,0.45)] overflow-x-hidden"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#E89D3C]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Shared Discovery Vault · Exact Supabase Counts</span>
          </div>
          <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC] mt-0.5">
            Global Vault Growth &amp; R2 Media Coverage
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="admin-vault-growth-refresh-btn"
            disabled={loading}
            onClick={() => void loadVaultStats()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-full border border-white/[0.12] bg-white/[0.04] hover:border-[#E89D3C]/50 text-xs font-medium text-[#E2E8F0] cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#E89D3C] ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/35 bg-rose-500/12 px-4 py-3 text-xs text-rose-100 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          data-testid="vault-stat-total-reels"
          className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Total Cached Reels</span>
            <Database className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {loading && !stats ? '…' : formatVaultGrowthStatCount(stats?.totalCachedReels)}
          </div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            global_reels permanent index
          </div>
        </div>

        <div
          data-testid="vault-stat-total-creators"
          className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>Total Tracked Creators</span>
            <Users className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {loading && !stats ? '…' : formatVaultGrowthStatCount(stats?.totalTrackedCreators)}
          </div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            global_creators + numeric pk
          </div>
        </div>

        <div
          data-testid="vault-stat-thumb-coverage"
          className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>R2 Thumbnail Coverage</span>
            <ImageIcon className="w-3.5 h-3.5 text-[#38B27A] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#38B27A]">
            {loading && !stats ? '…' : formatVaultCoverageLabel(stats?.r2ThumbnailCoveragePct)}
          </div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            {stats
              ? `${formatVaultGrowthStatCount(stats.thumbCachedReels)} thumbs · MP4 on-demand`
              : 'Permanent R2 posters · MP4 on-demand'}
          </div>
        </div>

        <div
          data-testid="vault-stat-new-24h"
          className="rounded-2xl border border-white/[0.08] bg-[#090C10]/80 p-4 space-y-1.5 min-w-0"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.08em] text-[#94A3B8]">
            <span>New Reels (Last 24h)</span>
            <Clock className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" />
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
            {loading && !stats ? '…' : `+${formatVaultGrowthStatCount(stats?.newReelsLast24h)}`}
          </div>
          <div className="text-[11px] text-[#94A3B8] truncate">
            {stats?.checkedAt
              ? `Updated ${new Date(stats.checkedAt).toLocaleTimeString()}`
              : 'Head-only exact count'}
          </div>
        </div>
      </div>
    </section>
  );
};
