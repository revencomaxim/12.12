import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';
import { getSupabaseAccessToken } from '../lib/supabaseClient';
import {
  subscribeBillingEvents,
  type BillingInterval,
  type BillingPlanTier,
  type BillingSubscriptionStatus,
  type UpgradeModalTrigger,
} from '../utils/billingEvents';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface BillingLedgerEntry {
  id: string;
  actionKey: string;
  status: 'reserved' | 'settled' | 'refunded' | 'grant';
  creditsDelta: number;
  monthlyDelta: number;
  topupDelta: number;
  createdAt: string;
}

export interface BillingWalletState {
  monthlyCredits: number;
  topupCredits: number;
  totalCredits: number;
  monthlyCreditCap: number;
  planTier: BillingPlanTier;
  effectivePlanTier: BillingPlanTier;
  isReverseTrial: boolean;
  trialEndsAt: string | null;
  trialDaysRemaining: number;
  billingInterval: BillingInterval;
  subscriptionStatus: BillingSubscriptionStatus;
  currentPeriodEnd: string | null;
  nextCreditResetAt: string | null;
  isUnlimitedOwner: boolean;
  brainMaxToolSteps: number;
  hasStripeCustomer: boolean;
  hasActiveSubscription: boolean;
  recentLedger: BillingLedgerEntry[];
  stripeConfigured: boolean;
  starterGrantThrottled: boolean;
  starterGrantNotice: string | null;
  emailVerificationRequired: boolean;
  emailVerificationMessage: string | null;
  billingStatusLoaded: boolean;
  loading: boolean;
  error: string | null;
  upgradeModalOpen: boolean;
  upgradeModalTrigger: UpgradeModalTrigger | null;
  refreshWallet: () => Promise<void>;
  openUpgradeModal: (trigger?: UpgradeModalTrigger) => void;
  closeUpgradeModal: () => void;
  clearEmailVerificationRequired: () => void;
}

const DEFAULT_WALLET_STATE: Omit<
  BillingWalletState,
  'refreshWallet' | 'openUpgradeModal' | 'closeUpgradeModal' | 'clearEmailVerificationRequired'
> = {
  monthlyCredits: 0,
  topupCredits: 30,
  totalCredits: 30,
  monthlyCreditCap: 0,
  planTier: 'free',
  effectivePlanTier: 'free',
  isReverseTrial: false,
  trialEndsAt: null,
  trialDaysRemaining: 0,
  billingInterval: 'none',
  subscriptionStatus: 'none',
  currentPeriodEnd: null,
  nextCreditResetAt: null,
  isUnlimitedOwner: false,
  brainMaxToolSteps: 1,
  hasStripeCustomer: false,
  hasActiveSubscription: false,
  recentLedger: [],
  stripeConfigured: true,
  starterGrantThrottled: false,
  starterGrantNotice: null,
  emailVerificationRequired: false,
  emailVerificationMessage: null,
  billingStatusLoaded: false,
  loading: false,
  error: null,
  upgradeModalOpen: false,
  upgradeModalTrigger: null,
};

const BillingWalletContext = createContext<BillingWalletState | null>(null);

export interface BillingWalletProviderProps {
  userId?: string | null;
  children: React.ReactNode;
}

export const BillingWalletProvider: React.FC<BillingWalletProviderProps> = ({
  userId,
  children,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [state, setState] = useState(DEFAULT_WALLET_STATE);
  const [checkoutToast, setCheckoutToast] = useState<{
    tone: 'success' | 'neutral';
    message: string;
  } | null>(null);
  const bgSyncTimerRef = useRef<number | null>(null);
  const postCheckoutRetryTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const refreshWallet = useCallback(async () => {
    if (!userId) {
      setState((prev) => ({
        ...DEFAULT_WALLET_STATE,
        billingStatusLoaded: true,
        upgradeModalOpen: prev.upgradeModalOpen,
        upgradeModalTrigger: prev.upgradeModalTrigger,
      }));
      return;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const token = await getSupabaseAccessToken();
      if (!token) {
        setState((prev) => ({ ...prev, loading: false, billingStatusLoaded: true }));
        return;
      }

      const res = await fetch('/api/billing/status', {
        method: 'GET',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'fetch',
        },
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          typeof errJson?.error === 'string'
            ? errJson.error
            : `Failed to load billing status (${res.status})`
        );
      }

      const data = (await res.json()) as {
        wallet?: Partial<BillingWalletState>;
        recentLedger?: BillingLedgerEntry[];
        stripeConfigured?: boolean;
        starterGrantThrottled?: boolean;
        starterGrantNotice?: string | null;
        emailVerified?: boolean;
      };
      const w = data.wallet || {};
      const monthlyCredits = Math.max(0, Number(w.monthlyCredits ?? 0) || 0);
      const topupCredits = Math.max(0, Number(w.topupCredits ?? 0) || 0);

      setState((prev) => ({
        ...prev,
        monthlyCredits,
        topupCredits,
        totalCredits:
          typeof w.totalCredits === 'number'
            ? Math.max(0, w.totalCredits)
            : monthlyCredits + topupCredits,
        monthlyCreditCap: Math.max(0, Number(w.monthlyCreditCap ?? 0) || 0),
        planTier: (w.planTier as BillingPlanTier) || 'free',
        effectivePlanTier:
          (w.effectivePlanTier as BillingPlanTier) || (w.planTier as BillingPlanTier) || 'free',
        isReverseTrial: Boolean(w.isReverseTrial),
        trialEndsAt: typeof w.trialEndsAt === 'string' ? w.trialEndsAt : null,
        trialDaysRemaining: Math.max(0, Number(w.trialDaysRemaining ?? 0) || 0),
        billingInterval: (w.billingInterval as BillingInterval) || 'none',
        subscriptionStatus: (w.subscriptionStatus as BillingSubscriptionStatus) || 'none',
        currentPeriodEnd: typeof w.currentPeriodEnd === 'string' ? w.currentPeriodEnd : null,
        nextCreditResetAt: typeof w.nextCreditResetAt === 'string' ? w.nextCreditResetAt : null,
        isUnlimitedOwner: Boolean(w.isUnlimitedOwner),
        brainMaxToolSteps: Math.max(1, Number(w.brainMaxToolSteps ?? 1) || 1),
        hasStripeCustomer: Boolean(w.hasStripeCustomer),
        hasActiveSubscription: Boolean(w.hasActiveSubscription),
        recentLedger: Array.isArray(data.recentLedger) ? data.recentLedger : [],
        stripeConfigured: data.stripeConfigured !== false,
        starterGrantThrottled: Boolean(data.starterGrantThrottled),
        starterGrantNotice:
          typeof data.starterGrantNotice === 'string' ? data.starterGrantNotice : null,
        emailVerificationRequired:
          data.emailVerified === true ? false : prev.emailVerificationRequired,
        emailVerificationMessage:
          data.emailVerified === true ? null : prev.emailVerificationMessage,
        billingStatusLoaded: true,
        loading: false,
        error: null,
      }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        billingStatusLoaded: true,
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to load wallet status.',
      }));
    }
  }, [userId]);

  // Fetch once on authenticated boot (zero timer polling!)
  useEffect(() => {
    void refreshWallet();
  }, [refreshWallet]);

  // Subscribe to 0ms response header sync and global 402/403 triggers
  useEffect(() => {
    return subscribeBillingEvents((event) => {
      if (event.type === 'headers_sync') {
        let shouldBackgroundSync = false;
        setState((prev) => {
          const nextPlanTier = event.planTier ?? prev.planTier;
          const nextTotal =
            event.remainingCredits !== undefined ? event.remainingCredits : prev.totalCredits;
          const deducted = event.deductedCredits ?? 0;

          if (
            nextPlanTier !== prev.planTier ||
            deducted > 0 ||
            event.refunded === true ||
            (event.remainingCredits !== undefined && event.remainingCredits !== prev.totalCredits)
          ) {
            shouldBackgroundSync = true;
          }

          // Optimistically drain monthly first, then topup, for instant 0ms UI fidelity
          let nextMonthly = prev.monthlyCredits;
          let nextTopup = prev.topupCredits;
          if (event.refunded === true && event.remainingCredits !== undefined && !prev.isUnlimitedOwner) {
            const deltaBack = event.remainingCredits - prev.totalCredits;
            if (deltaBack > 0) {
              nextTopup = Math.max(0, nextTopup + deltaBack);
            }
          } else if (deducted > 0 && !prev.isUnlimitedOwner) {
            const monthlyDrain = Math.min(nextMonthly, deducted);
            const topupDrain = deducted - monthlyDrain;
            nextMonthly = Math.max(0, nextMonthly - monthlyDrain);
            nextTopup = Math.max(0, nextTopup - topupDrain);
          }

          return {
            ...prev,
            planTier: nextPlanTier,
            totalCredits: nextTotal,
            monthlyCredits: nextMonthly,
            topupCredits: nextTopup,
          };
        });

        // Smooth single debounced background wallet reconciliation when buckets or tier changed
        if (shouldBackgroundSync && userId && typeof window !== 'undefined') {
          if (bgSyncTimerRef.current) {
            window.clearTimeout(bgSyncTimerRef.current);
          }
          bgSyncTimerRef.current = window.setTimeout(() => {
            bgSyncTimerRef.current = null;
            void refreshWallet();
          }, 350);
        }
        return;
      }

      if (event.type === 'email_verification_required') {
        setState((prev) => ({
          ...prev,
          emailVerificationRequired: true,
          emailVerificationMessage: event.message,
        }));
        return;
      }

      if (event.type === 'insufficient_credits' || event.type === 'plan_upgrade_required') {
        setState((prev) => ({
          ...prev,
          ...(event.type === 'insufficient_credits'
            ? {
                totalCredits: event.remainingCredits,
                planTier: event.planTier,
                nextCreditResetAt: event.nextResetAt ?? prev.nextCreditResetAt,
              }
            : {}),
          upgradeModalOpen: true,
          upgradeModalTrigger: event,
        }));
      }
    });
  }, [refreshWallet, userId]);

  // Post-Stripe checkout return handling (`?checkout=success` / `?billing=success` / `canceled`)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const statusParam = url.searchParams.get('checkout') || url.searchParams.get('billing');
    if (statusParam !== 'success' && statusParam !== 'canceled') return;

    url.searchParams.delete('checkout');
    url.searchParams.delete('billing');
    url.searchParams.delete('session_id');
    try {
      window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore restricted history API
    }

    if (statusParam === 'success') {
      void refreshWallet();
      // Single 2s retry in case the Stripe webhook is still settling
      postCheckoutRetryTimerRef.current = window.setTimeout(() => {
        postCheckoutRetryTimerRef.current = null;
        void refreshWallet();
      }, 2_000);
      setCheckoutToast({
        tone: 'success',
        message: 'Credits updated — your plan is live!',
      });
    } else {
      setCheckoutToast({
        tone: 'neutral',
        message: 'Checkout canceled — no charge was made',
      });
    }

    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setCheckoutToast(null);
    }, 6_000);
  }, [refreshWallet]);

  useEffect(() => {
    return () => {
      if (bgSyncTimerRef.current) window.clearTimeout(bgSyncTimerRef.current);
      if (postCheckoutRetryTimerRef.current) window.clearTimeout(postCheckoutRetryTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openUpgradeModal = useCallback((trigger?: UpgradeModalTrigger) => {
    setState((prev) => ({
      ...prev,
      upgradeModalOpen: true,
      upgradeModalTrigger: trigger ?? { type: 'manual' },
    }));
  }, []);

  const closeUpgradeModal = useCallback(() => {
    setState((prev) => ({
      ...prev,
      upgradeModalOpen: false,
    }));
  }, []);

  const clearEmailVerificationRequired = useCallback(() => {
    setState((prev) => ({
      ...prev,
      emailVerificationRequired: false,
      emailVerificationMessage: null,
    }));
  }, []);

  const value = useMemo<BillingWalletState>(
    () => ({
      ...state,
      refreshWallet,
      openUpgradeModal,
      closeUpgradeModal,
      clearEmailVerificationRequired,
    }),
    [state, refreshWallet, openUpgradeModal, closeUpgradeModal, clearEmailVerificationRequired]
  );

  return (
    <BillingWalletContext.Provider value={value}>
      {children}
      {checkoutToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="billing-checkout-toast"
          className="fixed bottom-20 md:bottom-6 right-4 z-[95] max-w-[calc(100vw-2rem)] sm:max-w-sm"
        >
          <div
            className={`rounded-2xl border backdrop-blur-xl px-4 py-3 shadow-[0_18px_48px_rgba(0,0,0,0.55)] flex items-center gap-2.5 text-xs sm:text-sm ${
              checkoutToast.tone === 'success'
                ? 'border-emerald-400/40 bg-[#0D1614]/95 text-emerald-100'
                : 'border-white/[0.14] bg-[#11151C]/95 text-[#E2E8F0]'
            }`}
          >
            {checkoutToast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-sky-300 shrink-0" />
            )}
            <span className="min-w-0 flex-1 leading-snug">{checkoutToast.message}</span>
            <button
              type="button"
              onClick={() => setCheckoutToast(null)}
              aria-label={t('workspace:billing.dismissNotification')}
              className="inline-flex items-center justify-center min-w-[32px] min-h-[32px] rounded-full hover:bg-white/[0.08] text-current/70 hover:text-current cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </BillingWalletContext.Provider>
  );
};

export function useBillingWallet(): BillingWalletState {
  const ctx = useContext(BillingWalletContext);
  if (!ctx) {
    return {
      ...DEFAULT_WALLET_STATE,
      refreshWallet: async () => {},
      openUpgradeModal: () => {},
      closeUpgradeModal: () => {},
      clearEmailVerificationRequired: () => {},
    };
  }
  return ctx;
}
