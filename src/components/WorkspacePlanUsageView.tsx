import React from 'react';
import type { AuthUser as User } from '../types/auth';
import {
  CheckCircle2,
  Cloud,
  CreditCard,
  Download,
  FileText,
  Layers,
  LogIn,
  LogOut,
  NotebookPen,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { SelectedPlanPayload } from './landing/LandingPage';

export interface WorkspacePlanUsageViewProps {
  user: User | null;
  isGuestSession: boolean;
  isSigningIn: boolean;
  selectedPlan: SelectedPlanPayload | null;
  scriptsCount: number;
  carouselsCount: number;
  notesCount: number;
  boardsCount: number;
  blueprintsCount: number;
  cloudSynced: boolean;
  pendingCloudSyncCount: number;
  onSignIn: () => void;
  onSignOut: () => void;
  onExitGuest: () => void;
  onOpenSettings: () => void;
  onDownloadBackup: () => void;
  onOpenSystemStatus?: () => void;
  canViewSystemStatus?: boolean;
}

const PLAN_DETAILS: Record<
  SelectedPlanPayload['tier'],
  { name: string; monthly: string; yearly: string; tagline: string }
> = {
  creator: {
    name: 'Creator',
    monthly: '$9.99/mo',
    yearly: '$7/mo',
    tagline: 'For solo creators posting weekly — VideoRadar, Vault, Script Studio & Pipeline.',
  },
  pro: {
    name: 'Pro',
    monthly: '$19.99/mo',
    yearly: '$16.99/mo',
    tagline: 'For growing creators publishing consistently — AI Agent Board, Carousels & Creator DNA.',
  },
  studio: {
    name: 'Studio',
    monthly: '$49.99/mo',
    yearly: '$39.99/mo',
    tagline: 'For daily creators & high-volume production — multi-brand studio & priority AI.',
  },
};

export const WorkspacePlanUsageView: React.FC<WorkspacePlanUsageViewProps> = ({
  user,
  isGuestSession,
  isSigningIn,
  selectedPlan,
  scriptsCount,
  carouselsCount,
  notesCount,
  boardsCount,
  blueprintsCount,
  cloudSynced,
  pendingCloudSyncCount,
  onSignIn,
  onSignOut,
  onExitGuest,
  onOpenSettings,
  onDownloadBackup,
  onOpenSystemStatus,
  canViewSystemStatus = false,
}) => {
  const activePlan = selectedPlan ? PLAN_DETAILS[selectedPlan.tier] : PLAN_DETAILS.pro;
  const billingLabel =
    selectedPlan?.billingCycle === 'monthly' ? 'Monthly billing' : 'Yearly billing';
  const priceLabel =
    selectedPlan?.billingCycle === 'monthly' ? activePlan.monthly : activePlan.yearly;

  const usageStats = [
    { label: 'Scripts', value: scriptsCount, icon: FileText },
    { label: 'Carousels', value: carouselsCount, icon: Layers },
    { label: 'Quick Notes', value: notesCount, icon: NotebookPen },
    { label: 'AI Agent Boards', value: boardsCount, icon: Sparkles },
  ];

  return (
    <div
      data-testid="workspace-plan-usage-view"
      className="relative max-w-5xl w-full mx-auto px-4 sm:px-6 md:pl-36 md:pr-6 xl:px-36 py-6 md:py-8 space-y-6"
    >
      {/* Subtle ambient glow matching Creator DNA */}
      <div className="pointer-events-none fixed inset-x-0 top-12 flex justify-center overflow-hidden opacity-30 -z-10">
        <div className="h-52 w-[40rem] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.14)_0%,rgba(34,211,238,0.08)_45%,transparent_72%)] blur-3xl" />
      </div>

      {/* Header */}
      <header className="rounded-3xl bg-[#0D1117]/88 backdrop-blur-xl border border-white/[0.08] p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        <div className="min-w-0">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-amber-400 mb-1">
            Creator DNA · Workspace
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            Plan &amp; Usage
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8] mt-1">
            Workspace inventory, cloud sync state, backup export, and account controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full border border-white/[0.1] bg-white/[0.04] hover:border-amber-400/50 text-xs font-medium text-[#F8FAFC] cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            <span>Studio Settings</span>
          </button>
          <button
            type="button"
            onClick={onDownloadBackup}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full border border-white/[0.1] bg-white/[0.04] hover:border-cyan-400/40 text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Backup (.json)</span>
          </button>
        </div>
      </header>

      {/* Plan Card + Account Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-3xl border border-white/[0.08] bg-[#0D1117]/88 backdrop-blur-xl p-5 md:p-6 flex flex-col justify-between gap-4 shadow-[0_18px_48px_rgba(0,0,0,0.38)]">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-amber-400">
                <CreditCard className="w-3.5 h-3.5" />
                Active Tier
              </span>
              <span className="font-mono text-[11px] px-3 py-1 rounded-full border border-amber-500/35 bg-amber-500/15 text-amber-200">
                {activePlan.name} · {priceLabel}
              </span>
            </div>

            <div>
              <h2 className="text-lg font-semibold text-[#F8FAFC]">
                YouTuMax {activePlan.name}
              </h2>
              <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                {activePlan.tagline}
              </p>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                {billingLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                {blueprintsCount} reference blueprints unlocked
              </span>
            </div>
          </div>

          {canViewSystemStatus && onOpenSystemStatus && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenSystemStatus}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-4 rounded-full border border-white/[0.1] bg-white/[0.04] hover:border-amber-400/50 text-xs font-medium text-[#E2E8F0] cursor-pointer transition-colors"
              >
                View System Status (Admin)
              </button>
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-white/[0.08] bg-[#0D1117]/88 backdrop-blur-xl p-5 md:p-6 flex flex-col justify-between gap-4 shadow-[0_18px_48px_rgba(0,0,0,0.38)]">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-[#94A3B8]">
                <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                Account &amp; Sync
              </span>
              <span
                className={`font-mono text-[11px] px-3 py-1 rounded-full border ${
                  cloudSynced
                    ? 'border-cyan-500/35 bg-cyan-500/12 text-cyan-200'
                    : 'border-white/[0.1] bg-white/[0.04] text-[#94A3B8]'
                }`}
              >
                {cloudSynced
                  ? pendingCloudSyncCount > 0
                    ? `Syncing (${pendingCloudSyncCount} queued)`
                    : 'Cloud Synced'
                  : 'Local Session'}
              </span>
            </div>

            <div>
              <h2 className="text-base font-semibold text-[#F8FAFC] truncate">
                {user?.displayName || user?.email || (isGuestSession ? 'Guest Session' : 'Local Creator')}
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5 truncate">
                {user?.email ||
                  (isGuestSession
                    ? 'Sign in with Google or email to sync your scripts, carousels, and Creator DNA across devices.'
                    : 'Workspace is saved locally in your browser.')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.06]">
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-200 cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={onSignIn}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full bg-amber-500 hover:bg-amber-400 text-xs font-semibold text-[#090B0E] cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isSigningIn ? 'Signing in...' : 'Sign In to Sync'}</span>
                </button>
                {isGuestSession && (
                  <button
                    type="button"
                    onClick={onExitGuest}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full border border-white/[0.1] bg-white/[0.03] hover:border-white/[0.2] text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Exit Guest</span>
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </div>

      {/* Real Workspace Inventory Counts */}
      <section className="space-y-3">
        <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748B] px-1">
          Workspace Inventory
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {usageStats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="rounded-3xl border border-white/[0.08] bg-[#0D1117]/88 backdrop-blur-xl p-4 sm:p-5 flex flex-col gap-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.3)]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#94A3B8]">{stat.label}</span>
                  <Icon className="w-4 h-4 text-amber-400/85" />
                </div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-[#F8FAFC]">
                  {stat.value}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
