import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  KeyRound,
  Radar,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  MaskedScrapeCreatorsKeyMetrics,
  OverallSystemStatus,
  ScrapeCreatorsSyncResult,
  SystemHealthSnapshot,
} from '../hooks/useSystemHealth';
import { AdminAiLearningLab } from './AdminAiLearningLab';
import { AdminBillingTelemetryCard } from './AdminBillingTelemetryCard';
import { AdminVaultGrowthCard } from './AdminVaultGrowthCard';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';

interface SystemStatusViewProps {
  health: SystemHealthSnapshot | null;
  loading: boolean;
  syncingKeys?: boolean;
  checkingKeys?: boolean;
  pruningKeys?: boolean;
  error: string | null;
  status: OverallSystemStatus;
  onRefresh: () => void;
  onSyncScrapeCreatorsKeys?: () => Promise<ScrapeCreatorsSyncResult> | void;
  onCheckScrapeCreatorsKeys?: () => Promise<ScrapeCreatorsSyncResult> | void;
  onPruneDeadScrapeCreatorsKeys?: () => Promise<ScrapeCreatorsSyncResult> | void;
  activeProfileId?: string;
  defaultNiche?: string;
}

function formatCompactKeyLabel(rawLabel: string): string {
  const upper = String(rawLabel || 'KEY').trim().toUpperCase();
  if (upper === 'SCRAPECREATORS_API_KEY' || upper === 'SCRAPECREATORS_KEY') return 'KEY';
  if (upper.startsWith('SCRAPECREATORS_API_')) {
    return upper.slice('SCRAPECREATORS_API_'.length);
  }
  if (upper.startsWith('SCRAPECREATORS_')) {
    return upper.slice('SCRAPECREATORS_'.length);
  }
  if (upper.startsWith('SCRAPE_CREATORS_API_')) {
    return upper.slice('SCRAPE_CREATORS_API_'.length);
  }
  return upper;
}

function formatPoolCountsSummary(
  pool: NonNullable<SystemHealthSnapshot['scrapeCreatorsPool']>
): string {
  const coolingDown = pool.coolingDownKeys ?? pool.rateLimitedKeys;
  const skippedExhausted = pool.skippedExhaustedKeys ?? pool.exhaustedKeys;
  const prunedList = pool.recentlyPrunedKeys ?? [];
  const prunedCount = pool.prunedDeadKeysCount ?? prunedList.length;
  const dopplerDeletedCount = prunedList.filter((item) => item.dopplerDeleted).length;

  const parts: string[] = [];
  if (pool.totalKeys === 0) {
    parts.push('0 keys active');
  } else {
    parts.push(`${pool.activeKeys}/${pool.totalKeys} keys active`);
  }
  if (coolingDown > 0) parts.push(`${coolingDown} cooling down`);
  if (skippedExhausted > 0) parts.push(`${skippedExhausted} skipped/exhausted`);
  if (prunedCount > 0) {
    parts.push(
      dopplerDeletedCount > 0
        ? `${dopplerDeletedCount} dead ${dopplerDeletedCount === 1 ? 'key' : 'keys'} auto-pruned from Doppler`
        : `${prunedCount} dead ${prunedCount === 1 ? 'key' : 'keys'} evicted`
    );
  }
  return parts.join(' · ');
}

function getKeyBadgeStyle(status: MaskedScrapeCreatorsKeyMetrics['status']): {
  container: string;
  dot: string;
  label: string;
} {
  if (status === 'active') {
    return {
      container: 'bg-[#22c55e]/12 border-[#22c55e]/35 text-[#22c55e]',
      dot: 'bg-[#22c55e]',
      label: 'Active',
    };
  }
  if (status === 'rate_limited') {
    return {
      container: 'bg-[#f43f5e]/12 border-[#f43f5e]/30 text-[#fb7185]',
      dot: 'bg-[#fb7185]',
      label: 'Cooling Down',
    };
  }
  return {
    container: 'bg-[#ef4444]/12 border-[#ef4444]/40 text-[#fecaca]',
    dot: 'bg-[#ef4444]',
    label: 'Skipped / Exhausted',
  };
}

export const SystemStatusView: React.FC<SystemStatusViewProps> = ({
  health,
  loading,
  syncingKeys = false,
  checkingKeys = false,
  pruningKeys = false,
  error,
  status,
  onRefresh,
  onSyncScrapeCreatorsKeys,
  onCheckScrapeCreatorsKeys,
  onPruneDeadScrapeCreatorsKeys,
  activeProfileId,
  defaultNiche,
}) => {
  useRequireNamespace('workspace');
  const { t, language } = useLanguage();
  const [syncNotice, setSyncNotice] = useState<{
    tone: 'success' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const pool = health?.scrapeCreatorsPool ?? null;
  const anyKeyActionBusy = syncingKeys || checkingKeys || pruningKeys;

  const handleSyncKeysClick = async () => {
    if (!onSyncScrapeCreatorsKeys || anyKeyActionBusy) return;
    setSyncNotice(null);
    const result = await onSyncScrapeCreatorsKeys();
    if (!result) return;
    if (!result.ok) {
      setSyncNotice({
        tone: 'error',
        text: result.error || 'Could not sync ScrapeCreators keys.',
      });
      return;
    }
    const summaryText = result.summary
      ? formatPoolCountsSummary(result.summary)
      : 'Pool refreshed';
    const deltaParts: string[] = [];
    if (result.addedCount > 0) deltaParts.push(`+${result.addedCount} added`);
    if (result.prunedCount > 0) deltaParts.push(`-${result.prunedCount} removed`);
    if (result.resetCount > 0) deltaParts.push(`${result.resetCount} reset`);
    const suffix = deltaParts.length > 0 ? ` (${deltaParts.join(', ')})` : '';

    if (result.error) {
      setSyncNotice({
        tone: 'warn',
        text: `Env synced · ${summaryText}${suffix} · Doppler note: ${result.error}`,
      });
      return;
    }

    setSyncNotice({
      tone: 'success',
      text: `${result.syncedFromDoppler ? 'Doppler synced' : 'Env synced'} · ${summaryText}${suffix}`,
    });
  };

  const handleCheckKeysClick = async () => {
    if (!onCheckScrapeCreatorsKeys || anyKeyActionBusy) return;
    setSyncNotice(null);
    const result = await onCheckScrapeCreatorsKeys();
    if (!result) return;
    if (!result.ok) {
      setSyncNotice({
        tone: 'error',
        text: result.error || 'Could not verify ScrapeCreators keys.',
      });
      return;
    }
    const summaryText = result.summary
      ? formatPoolCountsSummary(result.summary)
      : 'Keys checked';
    const recoveredNote = result.resetCount > 0 ? ` (${result.resetCount} recovered)` : '';
    const hasHealthy = Boolean(
      result.summary &&
        result.summary.totalKeys > 0 &&
        (result.summary.activeKeys > 0 || result.summary.rateLimitedKeys > 0)
    );
    setSyncNotice({
      tone: result.error ? 'warn' : hasHealthy ? 'success' : 'error',
      text: `Live check complete · ${summaryText}${recoveredNote}${result.error ? ` · Doppler: ${result.error}` : ''}`,
    });
  };

  const handlePruneDeadKeysClick = async () => {
    if (!onPruneDeadScrapeCreatorsKeys || anyKeyActionBusy) return;
    setSyncNotice(null);
    const result = await onPruneDeadScrapeCreatorsKeys();
    if (!result) return;
    if (!result.ok) {
      setSyncNotice({
        tone: 'error',
        text: result.error || 'Could not prune dead ScrapeCreators keys.',
      });
      return;
    }
    const summaryText = result.summary
      ? formatPoolCountsSummary(result.summary)
      : 'Dead keys pruned';
    const prunedDead = result.prunedDeadCount ?? 0;
    const deletedDoppler = result.dopplerDeletedCount ?? 0;
    const writeWarn = result.summary?.dopplerWriteWarning;
    const pruneNote =
      prunedDead > 0
        ? `Pruned ${prunedDead} dead ${prunedDead === 1 ? 'key' : 'keys'}${
            deletedDoppler > 0 ? ` (${deletedDoppler} deleted in Doppler)` : ''
          }`
        : 'No dead keys found';
    setSyncNotice({
      tone: writeWarn || result.error ? 'warn' : 'success',
      text: `${pruneNote} · ${summaryText}${writeWarn ? ` · ${writeWarn}` : result.error ? ` · Doppler: ${result.error}` : ''}`,
    });
  };

  const scrapeCreatorsDetail = (() => {
    const telemetryPart = health?.scrapeCreatorsTelemetry
      ? `${health.scrapeCreatorsTelemetry.api_calls_made} live calls · ${health.scrapeCreatorsTelemetry.cache_hits_count} cache hits · ~${health.scrapeCreatorsTelemetry.credits_saved_est} credits saved`
      : null;

    if (pool && pool.totalKeys > 0) {
      const poolText = formatPoolCountsSummary(pool);
      return telemetryPart ? `${poolText} · ${telemetryPart}` : poolText;
    }
    if (health?.scrapeCreatorsOk) {
      return telemetryPart ? `Ready · ${telemetryPart}` : 'API credentials configured & ready';
    }
    return 'SCRAPECREATORS_API_KEY missing or all keys exhausted';
  })();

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
      subtitle: 'Auto-rotating multi-key pool · Search, Reels & Sounds',
      ok: Boolean(health?.scrapeCreatorsOk),
      icon: Radar,
      detail: scrapeCreatorsDetail,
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
      ? 'bg-[#22c55e]/12 border-[#22c55e]/35 text-[#22c55e]'
      : status === 'degraded' || status === 'auth-required'
        ? 'bg-[#38bdf8]/12 border-[#38bdf8]/30 text-[#38bdf8]'
        : 'bg-[#f43f5e]/12 border-[#f43f5e]/35 text-[#fb7185]';

  return (
    <main
      data-testid="system-status-view"
      className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 bg-[#08090a] text-[#f7f8f8]"
    >
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.09]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-[#22c55e]" />
            <span className="font-label text-[12px] font-bold uppercase tracking-[0.08em] text-[#8a8f98]">{t('workspace:systemStatus.infrastructureDiagnostics')}</span>
          </div>
          <h1 className="font-title text-[22px] font-semibold tracking-[-0.02em] text-[#f7f8f8]">{t('workspace:systemStatus.systemStatus')}</h1>
          <p className="text-[13px] text-[#8a8f98]">{t('workspace:systemStatus.liveProbeOfDatabaseCloudflare')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-testid="system-status-overall-badge"
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[6px] border font-mono text-[11px] font-semibold ${badgeColor}`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status === 'healthy'
                  ? 'bg-[#22c55e]'
                  : status === 'degraded'
                    ? 'bg-[#38bdf8]'
                    : 'bg-[#fb7185]'
              }`}
            />
            {badgeLabel}
          </span>

          <button
            type="button"
            data-testid="system-status-refresh-btn"
            disabled={loading}
            onClick={() => {
              setSyncNotice(null);
              onRefresh();
            }}
            className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] text-[12px] font-semibold disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Testing...' : t('workspace:auto.runHealthCheck')}</span>
          </button>
        </div>
      </header>

      {status === 'auth-required' && (
        <div className="bg-[#111215] border border-white/[0.12] rounded-xl px-4 py-3 text-[13px] text-[#d0d6e0]">{t('workspace:systemStatus.diagnosticsRequireAnActiveStudio')}</div>
      )}

      {error && (
        <div className="bg-[#ef4444]/10 border border-[#ef4444]/35 rounded-xl px-4 py-3 text-[13px] text-[#fecaca]">{t('workspace:systemStatus.healthCheckError')}{error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const isScrapeCreatorsCard = card.id === 'scrapecreators';
          return (
            <section
              key={card.id}
              data-testid={`health-card-${card.id}`}
              className="bg-[#111215] border border-white/[0.09] hover:border-white/[0.16] transition-colors duration-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#191a1f] border border-white/[0.1] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[#d0d6e0]" />
                  </div>
                  <div className="space-y-0.5">
                    <h2 className="text-[14px] font-semibold text-[#f7f8f8]">
                      {card.title}
                    </h2>
                    <p className="text-[12px] text-[#8a8f98]">{card.subtitle}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                  {isScrapeCreatorsCard && onPruneDeadScrapeCreatorsKeys && (
                    <button
                      type="button"
                      data-testid="system-status-prune-dead-keys-btn"
                      disabled={anyKeyActionBusy || status === 'auth-required'}
                      onClick={() => void handlePruneDeadKeysClick()}
                      title={t('workspace:systemStatus.probeAllScrapecreatorsKeysAnd')}
                      className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fecaca] hover:bg-[#ef4444] hover:text-[#08090a] font-mono text-[11px] font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className={`w-3 h-3 ${pruningKeys ? 'animate-pulse' : ''}`} />
                      <span>{pruningKeys ? 'Pruning...' : t('workspace:auto.pruneDeadKeys')}</span>
                    </button>
                  )}

                  {isScrapeCreatorsCard && onSyncScrapeCreatorsKeys && (
                    <button
                      type="button"
                      data-testid="system-status-sync-keys-btn"
                      disabled={anyKeyActionBusy || status === 'auth-required'}
                      onClick={() => void handleSyncKeysClick()}
                      title={t('workspace:systemStatus.rePollDopplerForNew')}
                      className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#ffffff] hover:bg-[#e7e9ee] text-[#08090a] font-mono text-[11px] font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingKeys ? 'animate-spin' : ''}`} />
                      <span>{syncingKeys ? 'Syncing...' : t('workspace:auto.syncKeys')}</span>
                    </button>
                  )}

                  {isScrapeCreatorsCard && onCheckScrapeCreatorsKeys ? (
                    <button
                      type="button"
                      data-testid="system-status-check-keys-btn"
                      disabled={anyKeyActionBusy || status === 'auth-required'}
                      onClick={() => void handleCheckKeysClick()}
                      title={t('workspace:systemStatus.probeEveryScrapecreatorsKeyAgainst')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border font-mono text-[11px] shrink-0 transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer ${
                        card.ok
                          ? 'bg-[#22c55e]/12 border-[#22c55e]/35 text-[#22c55e]'
                          : 'bg-[#ef4444]/12 border-[#ef4444]/40 text-[#fecaca]'
                      }`}
                    >
                      {checkingKeys ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : card.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{checkingKeys ? 'CHECKING...' : card.ok ? 'ONLINE' : 'CHECK'}</span>
                    </button>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border font-mono text-[11px] shrink-0 ${
                        card.ok
                          ? 'bg-[#22c55e]/12 border-[#22c55e]/35 text-[#22c55e]'
                          : 'bg-[#ef4444]/12 border-[#ef4444]/40 text-[#fecaca]'
                      }`}
                    >
                      {card.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{card.ok ? 'ONLINE' : 'CHECK'}</span>
                    </span>
                  )}
                </div>
              </div>

              {isScrapeCreatorsCard && pool && (
                <div
                  data-testid="scrapecreators-key-pool-panel"
                  className="flex flex-col gap-2.5 pt-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#8a8f98]">
                    <span className="inline-flex items-center gap-1.5 text-[#d0d6e0]">
                      <KeyRound className="w-3.5 h-3.5 text-[#8a8f98] shrink-0" />
                      <span>{formatPoolCountsSummary(pool)}</span>
                    </span>
                    {pool.lastDopplerSyncAt && (
                      <span className="text-[10px] text-[#8a8f98]">{t('workspace:systemStatus.dopplerSync')}{new Date(pool.lastDopplerSyncAt).toLocaleTimeString(getIntlLocale(language))}
                      </span>
                    )}
                  </div>

                  {pool.keys.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {pool.keys.map((entry) => {
                        const style = getKeyBadgeStyle(entry.status);
                        const creditsBadge =
                          typeof entry.remainingCredits === 'number'
                            ? ` · ${entry.remainingCredits.toLocaleString()} cr`
                            : '';
                        const workingTag =
                          entry.status === 'active' && entry.verifiedWorking
                            ? `Verified${creditsBadge}`
                            : style.label;
                        const tooltip = [
                          `${entry.label} (${entry.maskedKey})`,
                          `Status: ${workingTag}`,
                          `OK: ${entry.successCount} · Fail: ${entry.failCount}`,
                          entry.lastVerifiedWorkingAt
                            ? `Remembered working: ${new Date(entry.lastVerifiedWorkingAt).toLocaleString()}`
                            : null,
                          entry.lastError ? `Last error: ${entry.lastError}` : null,
                        ]
                          .filter(Boolean)
                          .join('\n');
                        return (
                          <span
                            key={`${entry.label}-${entry.maskedKey}`}
                            data-testid="scrapecreators-key-badge"
                            title={tooltip}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-[5px] border font-mono text-[10.5px] leading-none max-w-full ${style.container}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
                            <span className="text-[#F3F5F7]/90 font-semibold truncate">
                              {formatCompactKeyLabel(entry.label)}
                            </span>
                            <span className="text-[#8D99A6]">·</span>
                            <span>{entry.maskedKey}</span>
                            <span className="opacity-85">[{workingTag}]</span>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-[11px] font-mono text-[#38bdf8]">{t('workspace:systemStatus.addScrapecreatorsApiKey1')}</div>
                  )}

                  <div
                    data-testid="scrapecreators-pool-diagnostics"
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono text-[#7C8896] break-all"
                  >
                    <span>{t('workspace:systemStatus.vars')}{' '}
                      {pool.matchedEnvVarNames && pool.matchedEnvVarNames.length > 0
                        ? pool.matchedEnvVarNames.join(', ')
                        : t('workspace:auto.noneDetected')}
                    </span>
                    {pool.dopplerSync && (
                      <span
                        data-testid="scrapecreators-doppler-status"
                        className={
                          pool.dopplerSync.ok
                            ? 'text-[#38B27A]'
                            : pool.dopplerSync.attempted
                              ? 'text-[#F8B4B4] break-words'
                              : 'text-[#7C8896]'
                        }
                      >
                        {pool.dopplerSync.ok
                          ? `Doppler: OK${
                              pool.dopplerSync.project && pool.dopplerSync.config
                                ? ` (${pool.dopplerSync.project}/${pool.dopplerSync.config})`
                                : ''
                            }${pool.dopplerSync.reason ? ` (${pool.dopplerSync.reason})` : ''}${
                              pool.dopplerSync.lastSyncedAt || pool.lastDopplerSyncAt
                                ? ` · ${new Date(
                                    (pool.dopplerSync.lastSyncedAt || pool.lastDopplerSyncAt) as string
                                  ).toLocaleTimeString(getIntlLocale(language))}`
                                : ''
                            }`
                          : pool.dopplerSync.attempted
                            ? t('workspace:auto.dopplerFailed', { v1: pool.dopplerSync.reason || 'Error' })
                            : pool.dopplerSync.reason
                              ? `Doppler: ${pool.dopplerSync.reason}`
                              : t('workspace:auto.dopplerPending')}
                      </span>
                    )}
                  </div>

                  {pool.recentlyPrunedKeys && pool.recentlyPrunedKeys.length > 0 && (
                    <div
                      data-testid="scrapecreators-pruned-keys-list"
                      className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-[#8D99A6]"
                    >
                      <span className="text-[#7C8896]">{t('workspace:systemStatus.autoPruned')}</span>
                      {pool.recentlyPrunedKeys.slice(0, 6).map((item) => (
                        <span
                          key={`${item.varName}-${item.maskedKey}-${item.prunedAt}`}
                          title={t('workspace:auto.reasonDoppler', { v1: item.varName, v2: item.maskedKey, v3: item.reason, v4: item.dopplerNote || (item.dopplerDeleted ? 'Deleted' : 'Not deleted') })}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] border ${
                            item.dopplerDeleted
                              ? 'bg-[#191a1f] border-white/[0.09] text-[#8a8f98]'
                              : 'bg-[#f43f5e]/12 border-[#f43f5e]/30 text-[#fb7185]'
                          }`}
                        >
                          <span>{formatCompactKeyLabel(item.varName)}</span>
                          <span>·</span>
                          <span>{item.maskedKey}</span>
                          <span>[{item.dopplerDeleted ? t('workspace:auto.pruned') : t('workspace:auto.evicted')}]</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {pool.dopplerWriteWarning && (
                    <div
                      data-testid="scrapecreators-doppler-write-warning"
                      className="text-[11px] font-mono px-2.5 py-1.5 rounded-[6px] border bg-[#f43f5e]/12 border-[#f43f5e]/30 text-[#fb7185]"
                    >
                      {pool.dopplerWriteWarning}
                    </div>
                  )}

                  {syncNotice && (
                    <div
                      data-testid="scrapecreators-sync-notice"
                      className={`text-[11px] font-mono px-2.5 py-1.5 rounded-[6px] border ${
                        syncNotice.tone === 'success'
                          ? 'bg-[#10262B] border-[#1D4D57] text-[#38B27A]'
                          : syncNotice.tone === 'warn'
                            ? 'bg-[#38bdf8]/12 border-[#38bdf8]/30 text-[#38bdf8]'
                            : 'bg-[#2A1416] border-[#E04F4F]/45 text-[#F8B4B4]'
                      }`}
                    >
                      {syncNotice.text}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-white/[0.08] font-mono text-[11px] text-[#8a8f98] break-all">
                {card.detail}
              </div>
            </section>
          );
        })}
      </div>

      {health?.checkedAt && (
        <div className="text-[11px] font-mono text-[#5B6773]">{t('workspace:systemStatus.lastChecked')}{new Date(health.checkedAt).toLocaleString()}
          {health.r2PublicBaseUrl ? ` · CDN: ${health.r2PublicBaseUrl}` : ''}
        </div>
      )}

      <AdminVaultGrowthCard />

      <AdminBillingTelemetryCard />

      <AdminAiLearningLab
        activeProfileId={activeProfileId}
        defaultNiche={defaultNiche}
      />
    </main>
  );
};
