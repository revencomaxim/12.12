import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  ExternalLink,
  Flame,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { stripMarkdownPlainText } from '../utils/markdownDisplay';
import {
  formatCompactCount,
  formatSubtypeLabel,
} from '../utils/personalWinnersUtils';
import {
  toSafeExternalUrl,
  type NicheLearningItemRow,
  type NicheLearningJobRow,
  type UserNichePlaybookRow,
} from '../types/nicheLearning';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getIntlLocale } from '../i18n/formatters.ts';

interface AdminSummaryCounts {
  totalGlobalPatterns: number;
  activeRunningJobs: number;
  completedPlaybooks: number;
}

interface AdminAiLearningLabProps {
  activeProfileId?: string;
  defaultNiche?: string;
}

type InspectorTab = 'videos' | 'playbook';
type ItemFilter = 'all' | 'completed' | 'cached' | 'skipped' | 'excluded';

function cleanText(val: string | null | undefined, fallback = '—'): string {
  const cleaned = stripMarkdownPlainText(val || '');
  return cleaned || fallback;
}

function isMeaningfulSubtitleText(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const cleaned = stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  if (cleaned.toUpperCase() === 'NONE') return false;
  if (/^unverified\b/i.test(cleaned)) return false;
  return true;
}

export function getAiLearningItemSubtitle(item: NicheLearningItemRow): string {
  const mech = item.mechanics_json;
  const directTitle = (item as unknown as { skeleton_title?: string | null }).skeleton_title;

  const candidates: unknown[] = [
    directTitle,
    mech?.skeleton_title,
    mech?.hook_breakdown?.spoken_line_pattern,
    mech?.hook_breakdown?.on_screen_text_pattern,
    mech?.why_it_worked,
  ];

  for (const candidate of candidates) {
    if (isMeaningfulSubtitleText(candidate)) {
      return cleanText(candidate);
    }
  }

  if (item.skip_reason && isMeaningfulSubtitleText(item.skip_reason)) {
    return `Skipped: ${cleanText(item.skip_reason)}`;
  }

  if (item.status === 'completed' || mech) {
    const subtype = item.format_subtype || mech?.format_subtype;
    if (isMeaningfulSubtitleText(subtype)) {
      return formatSubtypeLabel(subtype);
    }
    return 'Analyzed Viral Pattern';
  }

  if (isMeaningfulSubtitleText(item.raw_caption)) {
    return cleanText(item.raw_caption);
  }

  return 'Queued for dissection';
}

function getJobErrorText(job: NicheLearningJobRow | null | undefined): string | null {
  if (!job) return null;
  const extended = job as NicheLearningJobRow & { last_error?: string | null };
  return extended.last_error || extended.error_message || null;
}

function getJobStatusStyle(status: NicheLearningJobRow['status']): {
  badge: string;
  label: string;
} {
  switch (status) {
    case 'running':
      return {
        badge: 'bg-sky-500/15 border-sky-400/45 text-sky-300',
        label: 'RUNNING',
      };
    case 'queued':
      return {
        badge: 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300',
        label: 'QUEUED',
      };
    case 'paused':
      return {
        badge: 'bg-white/[0.06] border-white/[0.14] text-[#CBD5E1]',
        label: 'PAUSED',
      };
    case 'completed':
      return {
        badge: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
        label: 'COMPLETED',
      };
    case 'failed':
      return {
        badge: 'bg-red-500/15 border-red-400/40 text-red-300',
        label: 'FAILED',
      };
  }
}

export const AdminAiLearningLab: React.FC<AdminAiLearningLabProps> = ({
  activeProfileId = 'profile-primary',
  defaultNiche = '',
}) => {
  useRequireNamespace('workspace');
  const { t, language } = useLanguage();
  // Backend capability verification (never trust client-only flag)
  const [adminAuthorized, setAdminAuthorized] = useState<boolean | null>(null);
  const [supabaseConfigured, setSupabaseConfigured] = useState(true);
  const [summary, setSummary] = useState<AdminSummaryCounts>({
    totalGlobalPatterns: 0,
    activeRunningJobs: 0,
    completedPlaybooks: 0,
  });
  const [jobs, setJobs] = useState<NicheLearningJobRow[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<NicheLearningJobRow | null>(null);
  const [jobItems, setJobItems] = useState<NicheLearningItemRow[]>([]);
  const [jobPlaybook, setJobPlaybook] = useState<UserNichePlaybookRow | null>(null);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('videos');
  const [itemFilter, setItemFilter] = useState<ItemFilter>('all');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);

  const [loadingJobs, setLoadingJobs] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Manual trigger state
  const [triggerNiche, setTriggerNiche] = useState(defaultNiche);
  const [triggerForceFresh, setTriggerForceFresh] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [triggerNotice, setTriggerNotice] = useState<string | null>(null);

  const selectedJobIdRef = useRef<string | null>(null);
  selectedJobIdRef.current = selectedJobId;

  useEffect(() => {
    if (!triggerNiche && defaultNiche) {
      setTriggerNiche(defaultNiche);
    }
  }, [defaultNiche, triggerNiche]);

  const fetchJobDetail = useCallback(async (jobId: string, silent = false) => {
    if (!jobId) return;
    if (!silent) setLoadingDetail(true);
    try {
      const resp = await aiFetch(`/api/admin/niche-learning/jobs/${encodeURIComponent(jobId)}`, {
        method: 'GET',
      });
      if (resp.status === 401 || resp.status === 403) {
        setAdminAuthorized(false);
        return;
      }
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        setSelectedJob(data.job || null);
        setJobItems(Array.isArray(data.items) ? data.items : []);
        setJobPlaybook(data.playbook || null);
      }
    } catch {
      // Non-fatal detail fetch failure
    } finally {
      if (!silent) setLoadingDetail(false);
    }
  }, []);

  const fetchJobs = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingJobs(true);
      try {
        const resp = await aiFetch('/api/admin/niche-learning/jobs', { method: 'GET' });
        if (resp.status === 401 || resp.status === 403) {
          setAdminAuthorized(false);
          return;
        }
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data?.ok) {
          setErrorBanner(data?.error || 'Could not load AI Learning Lab status.');
          return;
        }
        setAdminAuthorized(true);
        setSupabaseConfigured(data.supabaseConfigured !== false);
        setErrorBanner(null);
        if (data.summary) {
          setSummary(data.summary);
        }
        const nextJobs = Array.isArray(data.jobs) ? (data.jobs as NicheLearningJobRow[]) : [];
        setJobs(nextJobs);
        setLastUpdatedAt(new Date().toISOString());

        const currentSelected = selectedJobIdRef.current;
        const targetId =
          currentSelected && nextJobs.some((j) => j.id === currentSelected)
            ? currentSelected
            : nextJobs[0]?.id || null;
        if (targetId) {
          setSelectedJobId(targetId);
          void fetchJobDetail(targetId, silent);
        } else {
          setSelectedJob(null);
          setJobItems([]);
          setJobPlaybook(null);
        }
      } catch (err) {
        if (!silent) {
          setErrorBanner(
            err instanceof Error ? err.message : 'Network error loading AI Learning Lab.'
          );
        }
      } finally {
        if (!silent) setLoadingJobs(false);
      }
    },
    [fetchJobDetail]
  );

  // Initial backend capability verification & load
  useEffect(() => {
    void fetchJobs(false);
  }, [fetchJobs]);

  // Real-time 5-second live polling ONLY while at least one job is queued or running
  const hasLiveJobs = useMemo(
    () => jobs.some((j) => j.status === 'queued' || j.status === 'running'),
    [jobs]
  );

  useEffect(() => {
    if (!adminAuthorized || !hasLiveJobs) return;
    const interval = window.setInterval(() => {
      void fetchJobs(true);
    }, 5000);
    return () => {
      window.clearInterval(interval);
    };
  }, [adminAuthorized, hasLiveJobs, fetchJobs]);

  const handleSelectJob = (jobId: string) => {
    setSelectedJobId(jobId);
    setExpandedItemId(null);
    void fetchJobDetail(jobId, false);
  };

  const handleJobControl = async (
    jobId: string,
    action: 'pause' | 'resume' | 're_synthesize' | 'run_now' | 'delete'
  ) => {
    setActionBusyId(`job:${jobId}:${action}`);
    setErrorBanner(null);
    try {
      const resp = await aiFetch(
        `/api/admin/niche-learning/jobs/${encodeURIComponent(jobId)}/control`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        setErrorBanner(data?.error || `Action "${action}" failed.`);
      } else {
        if (action === 'delete' && selectedJobIdRef.current === jobId) {
          setSelectedJobId(null);
          setSelectedJob(null);
          setJobItems([]);
          setJobPlaybook(null);
        }
        await fetchJobs(true);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Control request failed.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleItemControl = async (
    itemId: string,
    action: 'exclude' | 'restore' | 'reanalyze'
  ) => {
    setActionBusyId(`item:${itemId}:${action}`);
    setErrorBanner(null);
    try {
      const resp = await aiFetch(
        `/api/admin/niche-learning/items/${encodeURIComponent(itemId)}/control`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok) {
        setErrorBanner(data?.error || `Item action "${action}" failed.`);
      } else if (selectedJobIdRef.current) {
        await fetchJobDetail(selectedJobIdRef.current, true);
        await fetchJobs(true);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Item action failed.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleManualTrigger = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNiche = triggerNiche.trim();
    if (!cleanNiche || triggering) return;
    setTriggering(true);
    setTriggerNotice(null);
    setErrorBanner(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 20_000);

    try {
      const resp = await aiFetch('/api/admin/niche-learning/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          profileId: activeProfileId,
          nicheLabel: cleanNiche,
          forceRefresh: triggerForceFresh,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data?.job?.id) {
        setSelectedJobId(data.job.id);
      }
      if (!resp.ok || !data?.ok) {
        setErrorBanner(data?.error || data?.reason || 'Could not start niche learning job.');
      } else {
        const returnedError =
          data.job?.last_error || data.job?.error_message || data.reason || null;
        if (data.job?.status === 'failed') {
          setTriggerNotice(null);
          setErrorBanner(
            cleanText(returnedError, 'Could not discover verifiable candidates for this niche.')
          );
        } else {
          setTriggerNotice(
            data.deduplicated
              ? `Active job already running for "${cleanNiche}".`
              : data.cachedHits || data.queuedCandidates
                ? `Started job for "${cleanNiche}" (${data.cachedHits || 0} cached · ${data.queuedCandidates || 0} queued).`
                : `Started job for "${cleanNiche}" — discovering candidate videos...`
          );
        }
        await fetchJobs(true);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setErrorBanner('Start request timed out after 20s — refreshing job status...');
        void fetchJobs(true);
      } else {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to start job.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setTriggering(false);
    }
  };

  const filteredItems = useMemo(() => {
    return jobItems.filter((item) => {
      if (itemFilter === 'all') return true;
      if (itemFilter === 'completed') return item.status === 'completed';
      if (itemFilter === 'cached') return item.from_cache === true;
      if (itemFilter === 'skipped') return item.status === 'skipped';
      if (itemFilter === 'excluded') return item.status === 'excluded_by_admin';
      return true;
    });
  }, [jobItems, itemFilter]);

  // Never render for unverified / non-admin users
  if (adminAuthorized !== true) {
    return null;
  }

  return (
    <section
      data-testid="admin-ai-learning-lab"
      className="hidden md:block pt-4 border-t border-white/[0.08] space-y-5"
    >
      {/* Header + Live Status + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-4 h-4 text-[#38bdf8]" />
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#38bdf8]">{t('workspace:adminAiLab.adminDeveloperMode')}</span>
            {hasLiveJobs ? (
              <span
                data-testid="learning-lab-live-badge"
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/45 text-[10px] font-mono font-semibold text-sky-300"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />{t('workspace:adminAiLab.live5s')}</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[10px] font-mono text-[#94A3B8]">{t('workspace:adminAiLab.idle')}</span>
            )}
          </div>
          <h2 className="text-[18px] font-semibold text-[#F8FAFC]">{t('workspace:adminAiLab.aiLearningLab30Video')}</h2>
          <p className="text-xs text-[#94A3B8]">{t('workspace:adminAiLab.inspectLiveBackgroundDissections60')}</p>
        </div>

        <div className="flex items-center gap-3">
          {lastUpdatedAt && (
            <span className="text-[11px] font-mono text-[#64748B]">{t('workspace:adminAiLab.updated')}{new Date(lastUpdatedAt).toLocaleTimeString(getIntlLocale(language))}
            </span>
          )}
          <button
            type="button"
            data-testid="learning-lab-refresh-btn"
            disabled={loadingJobs}
            onClick={() => void fetchJobs(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] disabled:opacity-50 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingJobs ? 'animate-spin' : ''}`} />
            <span>{t('workspace:adminAiLab.refresh')}</span>
          </button>
        </div>
      </div>

      {!supabaseConfigured && (
        <div className="rounded-2xl bg-[#191a1f]/80 border border-sky-400/35 px-4 py-3 text-xs text-sky-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-sky-400" />
          <span>{t('workspace:adminAiLab.supabaseServiceRoleDatabaseIs')}</span>
        </div>
      )}

      {errorBanner && (
        <div className="rounded-2xl bg-[#2A1416] border border-red-400/40 px-4 py-2.5 text-xs text-red-200">
          {errorBanner}
        </div>
      )}

      {/* Top Stats + Manual Trigger Bar */}
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-5 grid grid-cols-3 gap-3">
          <div className="rounded-2xl bg-[#111419]/90 border border-white/[0.08] p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#94A3B8]">
              <Database className="w-3 h-3 text-sky-400" />
              <span>{t('workspace:adminAiLab.globalCached')}</span>
            </div>
            <div className="text-xl font-semibold text-[#F8FAFC] font-mono">
              {summary.totalGlobalPatterns}
            </div>
          </div>
          <div className="rounded-2xl bg-[#111419]/90 border border-white/[0.08] p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#94A3B8]">
              <Zap className="w-3 h-3 text-cyan-400" />
              <span>{t('workspace:adminAiLab.activeJobs')}</span>
            </div>
            <div className="text-xl font-semibold text-[#F8FAFC] font-mono">
              {summary.activeRunningJobs}
            </div>
          </div>
          <div className="rounded-2xl bg-[#111419]/90 border border-white/[0.08] p-3.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#94A3B8]">
              <BookOpen className="w-3 h-3 text-emerald-400" />
              <span>{t('workspace:adminAiLab.playbooks')}</span>
            </div>
            <div className="text-xl font-semibold text-[#F8FAFC] font-mono">
              {summary.completedPlaybooks}
            </div>
          </div>
        </div>

        {/* Manual Trigger Form */}
        <form
          onSubmit={(e) => void handleManualTrigger(e)}
          className="col-span-7 rounded-2xl bg-[#111419]/90 border border-white/[0.08] p-3.5 flex flex-col justify-between gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">{t('workspace:adminAiLab.runNicheLearningJobManual')}</span>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={triggerForceFresh}
                onChange={(e) => setTriggerForceFresh(e.target.checked)}
                className="accent-sky-500 rounded"
              />
              <span>{t('workspace:adminAiLab.forceFreshScan')}</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              data-testid="learning-lab-niche-input"
              value={triggerNiche}
              onChange={(e) => setTriggerNiche(e.target.value)}
              placeholder={t('workspace:adminAiLab.eGSoloFilmmakingColor')}
              className="flex-1 min-w-0 h-9 rounded-xl bg-[#191a1f] border border-white/[0.12] focus:border-[#7c3aed] focus:outline-none px-3 text-base md:text-xs text-[#f7f8f8] placeholder:text-[#8a8f98]"
            />
            <button
              type="submit"
              data-testid="learning-lab-trigger-btn"
              disabled={!triggerNiche.trim() || triggering}
              className="h-9 px-4 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{triggering ? 'Starting...' : t('workspace:auto.runJob')}</span>
            </button>
          </div>
          {triggerNotice && (
            <div className="text-[11px] font-mono text-[#22c55e]">{triggerNotice}</div>
          )}
        </form>
      </div>

      {/* Jobs Table */}
      <div className="rounded-2xl bg-[#111215] border border-white/[0.09] overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <span className="text-xs font-semibold text-[#F8FAFC]">{t('workspace:adminAiLab.learningJobs')}{jobs.length})
          </span>
          <span className="text-[11px] font-mono text-[#64748B]">{t('workspace:adminAiLab.clickAJobToInspect')}</span>
        </div>

        {jobs.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#64748B]">{t('workspace:adminAiLab.noNicheLearningJobsRecorded')}</div>
        ) : (
          <div className="divide-y divide-white/[0.06] max-h-[300px] overflow-y-auto">
            {jobs.map((job) => {
              const st = getJobStatusStyle(job.status);
              const pct = Math.min(
                100,
                Math.round(((job.completed_videos || 0) / Math.max(1, job.target_videos || 30)) * 100)
              );
              const isSelected = job.id === selectedJobId;
              return (
                <div
                  key={job.id}
                  onClick={() => handleSelectJob(job.id)}
                  className={`px-4 py-3 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                    isSelected ? 'bg-sky-500/[0.08]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold ${st.badge}`}
                      >
                        {st.label}
                      </span>
                      <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                        {cleanText(job.niche_label)}
                      </span>
                      <span className="text-[11px] font-mono text-[#94A3B8] truncate">
                        {job.user_email || job.user_id.slice(0, 8)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="w-40 h-1.5 rounded-full bg-white/[0.08] overflow-hidden shrink-0">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#38bdf8] to-sky-300 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono text-[#CBD5E1]">
                        {job.completed_videos || 0} / {job.target_videos || 30}{' '}{t('workspace:adminAiLab.analyzed')}{' '}
                        {job.cached_hits || 0}{' '}{t('workspace:adminAiLab.cached')}{' '}{job.skipped_videos || 0}{t('workspace:adminAiLab.skipped')}</span>
                    </div>

                    <div className="text-[11px] text-[#94A3B8] truncate">
                      {cleanText(job.current_step)}
                      {job.updated_at && (
                        <span className="text-[#64748B] ml-2 font-mono">
                          · {new Date(job.updated_at).toLocaleTimeString(getIntlLocale(language))}
                        </span>
                      )}
                    </div>
                    {getJobErrorText(job) && (
                      <div
                        data-testid={`learning-job-error-${job.id}`}
                        className="text-[11px] text-red-300 truncate"
                      >{t('workspace:adminAiLab.error')}{cleanText(getJobErrorText(job))}
                      </div>
                    )}
                  </div>

                  {/* Inline Controls */}
                  <div
                    className="flex items-center gap-1.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {(job.status === 'running' || job.status === 'queued') && (
                      <>
                        <button
                          type="button"
                          data-testid={`learning-job-run-now-${job.id}`}
                          disabled={actionBusyId === `job:${job.id}:run_now`}
                          onClick={() => void handleJobControl(job.id, 'run_now')}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] text-sky-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Zap className="w-3 h-3" />
                          <span>{t('workspace:adminAiLab.runNow')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === `job:${job.id}:pause`}
                          onClick={() => void handleJobControl(job.id, 'pause')}
                          className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Pause className="w-3 h-3" />
                          <span>{t('workspace:adminAiLab.pause')}</span>
                        </button>
                      </>
                    )}
                    {(job.status === 'paused' || job.status === 'failed') && (
                      <button
                        type="button"
                        disabled={actionBusyId === `job:${job.id}:resume`}
                        onClick={() => void handleJobControl(job.id, 'resume')}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] text-sky-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Play className="w-3 h-3" />
                        <span>{t('workspace:adminAiLab.resume')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionBusyId === `job:${job.id}:re_synthesize`}
                      onClick={() => void handleJobControl(job.id, 're_synthesize')}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[11px] text-[#CBD5E1] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3 text-violet-400" />
                      <span>{t('workspace:adminAiLab.reSynthesize')}</span>
                    </button>
                    {(job.status === 'failed' ||
                      job.status === 'paused' ||
                      job.status === 'completed') && (
                      <button
                        type="button"
                        data-testid={`learning-job-delete-${job.id}`}
                        disabled={actionBusyId === `job:${job.id}:delete`}
                        onClick={() => void handleJobControl(job.id, 'delete')}
                        className="px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-400/30 text-[11px] text-red-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t('workspace:adminAiLab.delete')}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Deep Video-by-Video Inspector + Playbook Preview */}
      {selectedJob && (
        <div
          data-testid="learning-lab-inspector"
          className="rounded-2xl bg-[#0D1117]/95 border border-white/[0.08] overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInspectorTab('videos')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  inspectorTab === 'videos'
                    ? 'bg-[#38bdf8] text-[#090B0E]'
                    : 'bg-white/[0.04] text-[#CBD5E1] hover:bg-white/[0.08]'
                }`}
              >{t('workspace:adminAiLab.analyzedVideos')}{selectedJob.completed_videos || 0}/{selectedJob.target_videos || 30})
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab('playbook')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  inspectorTab === 'playbook'
                    ? 'bg-[#38bdf8] text-[#090B0E]'
                    : 'bg-white/[0.04] text-[#CBD5E1] hover:bg-white/[0.08]'
                }`}
              >{t('workspace:adminAiLab.synthesizedPlaybook')}</button>
            </div>

            {inspectorTab === 'videos' && (
              <div className="flex items-center gap-1.5">
                {(['all', 'completed', 'cached', 'skipped', 'excluded'] as ItemFilter[]).map(
                  (filterKey) => (
                    <button
                      key={filterKey}
                      type="button"
                      onClick={() => setItemFilter(filterKey)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono capitalize cursor-pointer border transition-colors ${
                        itemFilter === filterKey
                          ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                          : 'bg-transparent border-white/[0.08] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {filterKey}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {getJobErrorText(selectedJob) && (
            <div
              data-testid="learning-lab-inspector-error"
              className="mx-4 mt-3 rounded-xl bg-red-500/10 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{cleanText(getJobErrorText(selectedJob))}</span>
            </div>
          )}

          {loadingDetail ? (
            <div className="p-8 text-center text-xs text-[#94A3B8]">{t('workspace:adminAiLab.loadingJobInspectionData')}</div>
          ) : inspectorTab === 'videos' ? (
            <div className="divide-y divide-white/[0.06] max-h-[620px] overflow-y-auto">
              {filteredItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B]">{t('workspace:adminAiLab.noItemsMatchThisFilter')}</div>
              ) : (
                filteredItems.map((item) => {
                  const expanded = expandedItemId === item.id;
                  const mech = item.mechanics_json;
                  const safeThumb = toSafeExternalUrl(item.thumbnail_url);
                  const safeReelUrl = toSafeExternalUrl(item.source_url);
                  return (
                    <div key={item.id} className="p-4 space-y-3">
                      {/* Row Summary */}
                      <div className="flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setExpandedItemId(expanded ? null : item.id)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="w-11 h-14 rounded-lg bg-[#07090D] border border-white/[0.08] overflow-hidden shrink-0 flex items-center justify-center">
                            {safeThumb ? (
                              <img
                                src={safeThumb}
                                alt=""
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <Layers className="w-4 h-4 text-[#475569]" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-[#F8FAFC]">
                                {item.creator_handle ? `@${item.creator_handle.replace(/^@+/, '')}` : t('workspace:auto.creator')}
                              </span>
                              {item.views !== null && (
                                <span className="text-[11px] font-mono text-[#CBD5E1]">
                                  {formatCompactCount(item.views)}{t('workspace:adminAiLab.views')}</span>
                              )}
                              {item.outlier_score !== null && item.outlier_score > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 font-mono text-[10px] font-semibold text-sky-300">
                                  {item.outlier_score}{t('workspace:adminAiLab.xOutlier')}</span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                                  item.from_cache
                                    ? 'bg-cyan-500/10 border-cyan-400/35 text-cyan-300'
                                    : 'bg-white/[0.04] border-white/[0.1] text-[#CBD5E1]'
                                }`}
                              >
                                {item.from_cache ? t('workspace:auto.cached') : t('workspace:auto.fresh')}
                              </span>
                              {item.format_subtype && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[10px] text-[#CBD5E1]">
                                  {formatSubtypeLabel(item.format_subtype)}
                                </span>
                              )}
                              {item.analysis_source && (
                                <span className="text-[10px] font-mono text-[#64748B]">
                                  {cleanText(item.analysis_source)}
                                </span>
                              )}
                              {item.quality_score !== null && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 font-mono text-[10px] font-semibold text-emerald-300">
                                  {item.quality_score}/10
                                </span>
                              )}
                              {item.status !== 'completed' && (
                                <span className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-400/35 font-mono text-[10px] uppercase text-red-200">
                                  {item.status.replace(/_/g, ' ')}
                                </span>
                              )}
                            </div>

                            <div className="text-xs text-[#94A3B8] truncate">
                              {getAiLearningItemSubtitle(item)}
                            </div>
                          </div>

                          {expanded ? (
                            <ChevronUp className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                          )}
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {safeReelUrl && (
                            <a
                              href={safeReelUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[#94A3B8] hover:text-white"
                              title={t('workspace:adminAiLab.openOriginalReel')}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}

                          {item.status === 'excluded_by_admin' ? (
                            <button
                              type="button"
                              disabled={actionBusyId === `item:${item.id}:restore`}
                              onClick={() => void handleItemControl(item.id, 'restore')}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-[11px] text-emerald-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t('workspace:adminAiLab.restore')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusyId === `item:${item.id}:exclude`}
                              onClick={() => void handleItemControl(item.id, 'exclude')}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-red-500/15 border border-white/[0.1] hover:border-red-400/40 text-[11px] text-[#CBD5E1] hover:text-red-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Ban className="w-3 h-3" />
                              <span>{t('workspace:adminAiLab.excludeFromAi')}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={actionBusyId === `item:${item.id}:reanalyze`}
                            onClick={() => void handleItemControl(item.id, 'reanalyze')}
                            className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] text-sky-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{t('workspace:adminAiLab.reAnalyze')}</span>
                          </button>
                        </div>
                      </div>

                      {/* Expanded Deep Dissection Cards */}
                      {expanded && (
                        <div className="pt-2 space-y-3">
                          {item.skip_reason && (
                            <div className="rounded-xl bg-red-500/10 border border-red-400/35 px-3.5 py-2.5 text-xs text-red-200">
                              <span className="font-mono uppercase text-[10px] mr-2 text-red-300">{t('workspace:adminAiLab.skipReason')}</span>
                              {cleanText(item.skip_reason)}
                            </div>
                          )}

                          {mech && (
                            <div className="grid grid-cols-2 gap-3">
                              {/* 0-3s Hook Breakdown */}
                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-1.5">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400">{t('workspace:adminAiLab.k03sHookBreakdown')}{cleanText(mech.hook_type)})
                                </div>
                                <div className="text-xs text-[#E2E8F0]">
                                  <span className="text-[#94A3B8]">{t('workspace:adminAiLab.spoken')}{' '}</span>
                                  {cleanText(mech.hook_breakdown?.spoken_line_pattern)}
                                </div>
                                <div className="text-xs text-[#E2E8F0]">
                                  <span className="text-[#94A3B8]">{t('workspace:adminAiLab.onScreenText')}{' '}</span>
                                  {cleanText(mech.hook_breakdown?.on_screen_text_pattern)}
                                </div>
                                <div className="text-xs text-[#E2E8F0]">
                                  <span className="text-[#94A3B8]">{t('workspace:adminAiLab.visualInterrupt')}{' '}</span>
                                  {cleanText(mech.hook_breakdown?.visual_interrupt)}
                                </div>
                              </div>

                              {/* Retention Loops & Payoff Time */}
                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-1.5">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">{t('workspace:adminAiLab.retentionLoopsAmpPayoff')}</span>
                                  <span className="text-[10px] font-mono text-[#CBD5E1]">{t('workspace:adminAiLab.payoff')}{cleanText(mech.payoff_timestamp)}
                                  </span>
                                </div>
                                <ul className="space-y-1 text-xs text-[#E2E8F0]">
                                  {(mech.retention_loops || []).map((loop, idx) => (
                                    <li key={idx}>• {cleanText(loop)}</li>
                                  ))}
                                </ul>
                              </div>

                              {/* Timestamped Niche-Stripped Beats */}
                              <div className="col-span-2 rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-2">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400">{t('workspace:adminAiLab.timestampedNicheStrippedBeats')}</div>
                                <div className="grid grid-cols-1 gap-1.5">
                                  {(mech.beats_json || []).map((b, idx) => (
                                    <div
                                      key={idx}
                                      className="rounded-lg bg-[#07090D] border border-white/[0.06] px-3 py-2 text-xs grid grid-cols-12 gap-2"
                                    >
                                      <span className="col-span-2 font-mono text-sky-300">
                                        #{b.beat} · {cleanText(b.time)}
                                      </span>
                                      <span className="col-span-2 font-semibold text-[#F8FAFC]">
                                        {cleanText(b.role)}
                                      </span>
                                      <span className="col-span-5 text-[#E2E8F0]">
                                        {cleanText(b.mechanic)}
                                      </span>
                                      <span className="col-span-3 text-[#94A3B8]">
                                        {cleanText(b.visual_cue)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              {/* Visuals / Fonts / Colors / Lighting */}
                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-1 text-xs text-[#E2E8F0]">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1">{t('workspace:adminAiLab.visualsFontsColorsLighting')}</div>
                                <div><span className="text-[#94A3B8]">{t('workspace:adminAiLab.framing')}{' '}</span>{cleanText(mech.visual_packaging?.framing)}</div>
                                <div><span className="text-[#94A3B8]">{t('workspace:adminAiLab.camera')}{' '}</span>{cleanText(mech.visual_packaging?.camera_movement)}</div>
                                <div><span className="text-[#94A3B8]">{t('workspace:adminAiLab.bRollRatio')}{' '}</span>{cleanText(mech.visual_packaging?.broll_ratio)}</div>
                                <div><span className="text-[#94A3B8]">{t('workspace:adminAiLab.colorAmpLight')}{' '}</span>{cleanText(mech.visual_packaging?.color_and_lighting)}</div>
                                <div><span className="text-[#94A3B8]">{t('workspace:adminAiLab.textAmpFont')}{' '}</span>{cleanText(mech.visual_packaging?.text_and_font_style)}</div>
                              </div>

                              {/* Spoken Delivery & Audio/SFX + CTA */}
                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-2 text-xs text-[#E2E8F0]">
                                <div>
                                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1">{t('workspace:adminAiLab.spokenDeliveryAmpWpm')}</div>
                                  <div>
                                    {mech.spoken_delivery?.has_speech ? t('workspace:analyzingBadge.spoken') : 'Silent/Text'}
                                    {mech.spoken_delivery?.wpm ? ` · ${mech.spoken_delivery.wpm} WPM` : ''}
                                    {mech.spoken_delivery?.avg_sentence_words
                                      ? t('workspace:auto.wordsSentence', { v1: mech.spoken_delivery.avg_sentence_words })
                                      : ''}
                                  </div>
                                  <div className="text-[#94A3B8]">{t('workspace:adminAiLab.tone')}{cleanText(mech.spoken_delivery?.tone)} · {cleanText(mech.spoken_delivery?.cadence_notes)}
                                  </div>
                                </div>
                                <div className="pt-2 border-t border-white/[0.06]">
                                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#94A3B8] mb-1">{t('workspace:adminAiLab.audioSfxAmpCtaMechanic')}</div>
                                  <div>
                                    <span className="text-[#94A3B8]">{t('workspace:adminAiLab.musicSfx')}{' '}</span>
                                    {cleanText(mech.audio_and_sfx?.music_vibe)} ({(mech.audio_and_sfx?.sfx_cues || []).map((c) => cleanText(c)).join(', ')})
                                  </div>
                                  <div>
                                    <span className="text-[#94A3B8]">{t('workspace:adminAiLab.cta')}{cleanText(mech.cta_mechanic?.type)} · {cleanText(mech.cta_mechanic?.timing)}): </span>
                                    {cleanText(mech.cta_mechanic?.cta_pattern)}
                                    {mech.cta_mechanic?.loop_to_start ? t('workspace:auto.loopsToStart') : ''}
                                  </div>
                                </div>
                              </div>

                              {/* Why It Worked & How to Adapt */}
                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-1 text-xs text-[#E2E8F0]">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">{t('workspace:adminAiLab.whyItWorked')}</div>
                                <p className="leading-relaxed">{cleanText(mech.why_it_worked)}</p>
                              </div>

                              <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-3.5 space-y-1 text-xs text-[#E2E8F0]">
                                <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400">{t('workspace:adminAiLab.howToAdaptToAny')}</div>
                                <p className="leading-relaxed">{cleanText(mech.how_to_adapt_to_any_niche)}</p>
                              </div>
                            </div>
                          )}

                          {/* Raw Transcript & Caption */}
                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-xl bg-[#07090D] border border-white/[0.08] p-3 space-y-1">
                              <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B]">{t('workspace:adminAiLab.rawTranscript')}</div>
                              <p className="text-[11px] text-[#CBD5E1] leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap">
                                {cleanText(item.raw_transcript, 'No spoken transcript extracted.')}
                              </p>
                            </div>
                            <div className="rounded-xl bg-[#07090D] border border-white/[0.08] p-3 space-y-1">
                              <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B]">{t('workspace:adminAiLab.rawCaption')}</div>
                              <p className="text-[11px] text-[#CBD5E1] leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap">
                                {cleanText(item.raw_caption, 'No caption available.')}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* Synthesized Playbook Preview */
            <div className="p-5 space-y-4">
              {!jobPlaybook ? (
                <div className="py-8 text-center space-y-2">
                  <Flame className="w-6 h-6 text-[#64748B] mx-auto" />
                  <p className="text-xs text-[#94A3B8]">{t('workspace:adminAiLab.playbookHasNotBeenSynthesized')}<span className="text-violet-300 font-medium">{t('workspace:adminAiLab.reSynthesize')}</span>{t('workspace:adminAiLab.onceCompletedVideosAreAvailable')}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-[#94A3B8] pb-2 border-b border-white/[0.08]">
                    <span>{t('workspace:adminAiLab.playbookFor')}<strong className="text-[#F8FAFC]">{cleanText(jobPlaybook.niche_label)}</strong> ·{' '}
                      {jobPlaybook.videos_analyzed}{' '}{t('workspace:adminAiLab.videosAnalyzed')}{' '}{jobPlaybook.personal_winners_count}{t('workspace:adminAiLab.personalWinners')}</span>
                    <span className="font-mono text-[11px]">
                      {(jobPlaybook.synthesized_at || jobPlaybook.updated_at)
                        ? `Synthesized ${new Date(
                            String(jobPlaybook.synthesized_at || jobPlaybook.updated_at || '')
                          ).toLocaleString()}`
                        : t('workspace:auto.synthesized')}
                    </span>
                  </div>

                  {Array.isArray(jobPlaybook.pillar_breakdowns) &&
                    jobPlaybook.pillar_breakdowns.length > 0 && (
                      <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">{t('workspace:adminAiLab.multiNichePillarBreakdowns')}{jobPlaybook.pillar_breakdowns.length})
                          </div>
                          {jobPlaybook.niche_allocation_mode && (
                            <span className="font-mono text-[10px] uppercase text-[#94A3B8]">{t('workspace:adminAiLab.split')}{jobPlaybook.niche_allocation_mode}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {jobPlaybook.pillar_breakdowns.map((pillar, idx) => (
                            <div
                              key={`${pillar.niche}-${idx}`}
                              className="rounded-lg bg-[#07090D] border border-white/[0.06] p-3 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#F8FAFC]">
                                  {cleanText(pillar.niche)}
                                </span>
                                <span className="font-mono text-[10px] text-sky-300">
                                  {pillar.videoCount}{t('workspace:adminAiLab.videos')}</span>
                              </div>
                              {pillar.topFormats?.length > 0 && (
                                <div className="text-[#94A3B8]">{t('workspace:adminAiLab.formats')}{pillar.topFormats.map((f) => cleanText(f)).join(', ')}
                                </div>
                              )}
                              {pillar.winningHooks?.length > 0 && (
                                <div className="text-[#CBD5E1]">{t('workspace:adminAiLab.hooks')}{pillar.winningHooks.slice(0, 2).map((h) => cleanText(h)).join(' · ')}
                                </div>
                              )}
                              {pillar.angleNotes && (
                                <div className="text-[#64748B]">{cleanText(pillar.angleNotes)}</div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  <div className="grid grid-cols-2 gap-4">
                    {/* Top Formats */}
                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">{t('workspace:adminAiLab.topFormats')}</div>
                      {(jobPlaybook.top_formats || []).map((f, i) => (
                        <div key={i} className="rounded-lg bg-[#07090D] p-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#F8FAFC]">
                              {formatSubtypeLabel(f.format_subtype)}
                            </span>
                            <span className="font-mono text-[10px] text-sky-300">{cleanText(f.share_label)}</span>
                          </div>
                          <div className="text-[#CBD5E1]">{cleanText(f.why_it_wins)}</div>
                          <div className="text-[#64748B]">{t('workspace:adminAiLab.bestWhen')}{' '}{cleanText(f.best_when)}</div>
                        </div>
                      ))}
                    </div>

                    {/* Winning Hook Patterns */}
                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">{t('workspace:adminAiLab.winningHookPatterns')}</div>
                      {(jobPlaybook.winning_hook_patterns || []).map((h, i) => (
                        <div key={i} className="rounded-lg bg-[#07090D] p-2.5 text-xs space-y-0.5">
                          <div className="font-mono text-[10px] uppercase text-cyan-300">
                            {cleanText(h.hook_type)}
                          </div>
                          <div className="text-[#F8FAFC]">{cleanText(h.spoken_template)}</div>
                          <div className="text-[#94A3B8]">{t('workspace:adminAiLab.text')}{cleanText(h.on_screen_text_template)}{' '}{t('workspace:adminAiLab.visual')}{' '}{cleanText(h.visual_interrupt)}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Retention Rules & Visual Rules */}
                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-400">{t('workspace:adminAiLab.retentionRules')}</div>
                      <ul className="space-y-1 text-xs text-[#E2E8F0]">
                        {(jobPlaybook.retention_rules || []).map((r, i) => (
                          <li key={i}>• {cleanText(r)}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">{t('workspace:adminAiLab.visualAmpTextRules')}</div>
                      <ul className="space-y-1 text-xs text-[#E2E8F0]">
                        {(jobPlaybook.visual_and_text_rules || []).map((r, i) => (
                          <li key={i}>• {cleanText(r)}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Personalized Script Structure */}
                    <div className="col-span-2 rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">{t('workspace:adminAiLab.personalizedScriptStructure')}</div>
                      <div className="grid grid-cols-2 gap-2">
                        {(jobPlaybook.personalized_script_structure || []).map((s, i) => (
                          <div key={i} className="rounded-lg bg-[#07090D] p-2.5 text-xs space-y-0.5">
                            <div className="font-mono text-[10px] text-sky-300">{t('workspace:adminAiLab.step')}{s.step} · {cleanText(s.time_window)} · {cleanText(s.role)}
                            </div>
                            <div className="text-[#E2E8F0]">{cleanText(s.instruction)}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* CTA Playbook & Anti-Patterns */}
                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-400">{t('workspace:adminAiLab.ctaPlaybook')}</div>
                      {(jobPlaybook.cta_playbook || []).map((c, i) => (
                        <div key={i} className="rounded-lg bg-[#07090D] p-2.5 text-xs">
                          <span className="font-mono text-[10px] uppercase text-cyan-300 mr-2">
                            {cleanText(c.cta_type)} ({cleanText(c.timing)})
                          </span>
                          <span className="text-[#E2E8F0]">{cleanText(c.pattern)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-xl bg-[#111419] border border-white/[0.08] p-4 space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-red-400">{t('workspace:adminAiLab.antiPatternsToAvoid')}</div>
                      <ul className="space-y-1 text-xs text-red-200/90">
                        {(jobPlaybook.anti_patterns || []).map((a, i) => (
                          <li key={i}>• {cleanText(a)}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
