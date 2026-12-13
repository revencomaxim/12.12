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
      className="max-w-[1160px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-amber-400 mb-1">
            Creator DNA · Workspace
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            Plan &amp; Usage
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Workspace inventory, cloud sync health, and account access controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-white/[0.1] bg-[#111419] hover:border-amber-500/50 text-xs font-medium text-[#F8FAFC] cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            <span>Studio Settings</span>
          </button>
          <button
            type="button"
            onClick={onDownloadBackup}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-white/[0.1] bg-[#111419] hover:border-white/[0.2] text-xs font-medium text-[#D4D4D8] cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#A1A1AA]" />
            <span>Backup (.json)</span>
          </button>
        </div>
      </div>

      {/* Plan Card + Account Card */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-white/[0.08] bg-[#111419] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-amber-400">
                <CreditCard className="w-3.5 h-3.5" />
                Active Tier
              </span>
              <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-full border border-amber-500/35 bg-amber-500/12 text-amber-300">
                {activePlan.name} · {priceLabel}
              </span>
            </div>

            <div>
              <h2 className="text-lg font-semibold text-[#F8FAFC]">
                YouTuMax {activePlan.name}
              </h2>
              <p className="text-xs text-[#A1A1AA] mt-1 leading-relaxed">
                {activePlan.tagline}
              </p>
            </div>

            <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
                {billingLabel}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                {blueprintsCount} reference blueprints unlocked
              </span>
            </div>
          </div>

          {canViewSystemStatus && onOpenSystemStatus && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenSystemStatus}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg border border-white/[0.08] bg-[#0B0D10] hover:border-white/[0.2] text-xs font-medium text-[#D4D4D8] cursor-pointer transition-colors"
              >
                View System Health
              </button>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-white/[0.08] bg-[#111419] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.1em] text-[#A1A1AA]">
                <Cloud className="w-3.5 h-3.5 text-amber-400" />
                Account &amp; Sync
              </span>
              <span
                className={`font-mono text-[11px] px-2.5 py-0.5 rounded-full border ${
                  cloudSynced
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-white/[0.1] bg-white/[0.04] text-[#A1A1AA]'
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
              <p className="text-xs text-[#A1A1AA] mt-0.5 truncate">
                {user?.email ||
                  (isGuestSession
                    ? 'Sign in with Google or email to sync your scripts, carousels, and Creator DNA across devices.'
                    : 'Workspace is saved locally in your browser.')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/15 text-xs font-semibold text-red-300 cursor-pointer transition-colors"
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
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg bg-[#F59E0B] hover:bg-amber-400 text-xs font-semibold text-[#0B0D10] cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{isSigningIn ? 'Signing in...' : 'Sign In to Sync'}</span>
                </button>
                {isGuestSession && (
                  <button
                    type="button"
                    onClick={onExitGuest}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-lg border border-white/[0.1] bg-[#0B0D10] hover:border-white/[0.2] text-xs font-medium text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer transition-colors"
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
        <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717A]">
          Workspace Inventory
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {usageStats.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="rounded-xl border border-white/[0.08] bg-[#111419] p-4 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#A1A1AA]">{stat.label}</span>
                  <Icon className="w-4 h-4 text-amber-400/80" />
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
