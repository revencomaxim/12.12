-- ============================================================================
-- YouTuMax Billing, Stripe Webhooks & Atomic Credit Ledger Migration
-- Idempotent & safe to re-run in Supabase SQL Editor or standard PostgreSQL.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. user_credit_wallets (Multi-tenant per-user wallet & Stripe billing state)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.user_credit_wallets (
  user_id TEXT PRIMARY KEY,
  plan_tier TEXT NOT NULL DEFAULT 'free'
    CHECK (plan_tier IN ('free', 'starter', 'pro', 'studio')),
  billing_interval TEXT NOT NULL DEFAULT 'none'
    CHECK (billing_interval IN ('none', 'monthly', 'yearly')),
  subscription_status TEXT NOT NULL DEFAULT 'none'
    CHECK (subscription_status IN ('none', 'active', 'trialing', 'past_due', 'canceled')),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  monthly_credits INTEGER NOT NULL DEFAULT 0 CHECK (monthly_credits >= 0),
  monthly_credit_cap INTEGER NOT NULL DEFAULT 0 CHECK (monthly_credit_cap >= 0),
  topup_credits INTEGER NOT NULL DEFAULT 15 CHECK (topup_credits >= 0),
  current_period_end TIMESTAMPTZ,
  next_credit_reset_at TIMESTAMPTZ,
  is_unlimited_owner BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_credit_wallets_stripe_customer_unique
  ON public.user_credit_wallets (stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_credit_wallets_stripe_subscription_unique
  ON public.user_credit_wallets (stripe_subscription_id)
  WHERE stripe_subscription_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_credit_wallets_plan_status
  ON public.user_credit_wallets (plan_tier, subscription_status);

-- ----------------------------------------------------------------------------
-- 2. credit_ledger_events (Immutable audit + telemetry ledger)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.credit_ledger_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  action_key TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('reserved', 'settled', 'refunded', 'grant')),
  credits_delta INTEGER NOT NULL,
  monthly_delta INTEGER NOT NULL DEFAULT 0,
  topup_delta INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  model_id TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  scrapecreators_calls INTEGER NOT NULL DEFAULT 0,
  estimated_usd_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_events_user_created
  ON public.credit_ledger_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_events_action_status
  ON public.credit_ledger_events (action_key, status);

-- ----------------------------------------------------------------------------
-- 3. stripe_webhook_events (Idempotent webhook deduplication log)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processed',
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stripe_webhook_events_processed
  ON public.stripe_webhook_events (processed_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Strict Row Level Security (Authenticated SELECT own rows only; 0 client writes)
-- ----------------------------------------------------------------------------

ALTER TABLE public.user_credit_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_ledger_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_credit_wallets_select_own" ON public.user_credit_wallets;
CREATE POLICY "user_credit_wallets_select_own"
  ON public.user_credit_wallets
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid())::text = user_id);

DROP POLICY IF EXISTS "credit_ledger_events_select_own" ON public.credit_ledger_events;
CREATE POLICY "credit_ledger_events_select_own"
  ON public.credit_ledger_events
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid())::text = user_id);

-- stripe_webhook_events intentionally has NO client policies (service_role / backend only)

-- ----------------------------------------------------------------------------
-- 5. Atomic PostgreSQL Row-Locked Helpers (FOR UPDATE transactions for Supabase RPC)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.billing_get_or_reset_wallet(
  p_user_id TEXT,
  p_owner_unlimited BOOLEAN DEFAULT FALSE,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS public.user_credit_wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.user_credit_wallets;
  v_next_reset TIMESTAMPTZ;
  v_prev_monthly INTEGER;
  v_reset_delta INTEGER;
  v_reset_key TEXT;
BEGIN
  INSERT INTO public.user_credit_wallets (
    user_id,
    is_unlimited_owner,
    updated_at
  )
  VALUES (
    p_user_id,
    COALESCE(p_owner_unlimited, FALSE),
    p_now
  )
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.user_credit_wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_owner_unlimited AND NOT v_wallet.is_unlimited_owner THEN
    UPDATE public.user_credit_wallets
    SET is_unlimited_owner = TRUE,
        updated_at = p_now
    WHERE user_id = p_user_id
    RETURNING * INTO v_wallet;
  END IF;

  -- Lazy monthly reset for active subscriptions (especially yearly subscribers)
  IF v_wallet.subscription_status = 'active'
     AND v_wallet.monthly_credit_cap > 0
     AND v_wallet.next_credit_reset_at IS NOT NULL
     AND v_wallet.next_credit_reset_at <= p_now
     AND (v_wallet.current_period_end IS NULL OR p_now < v_wallet.current_period_end)
  THEN
    v_next_reset := v_wallet.next_credit_reset_at;
    WHILE v_next_reset <= p_now LOOP
      v_next_reset := v_next_reset + INTERVAL '1 month';
      IF v_wallet.current_period_end IS NOT NULL AND v_next_reset >= v_wallet.current_period_end THEN
        v_next_reset := v_wallet.current_period_end;
        EXIT;
      END IF;
    END LOOP;

    v_prev_monthly := v_wallet.monthly_credits;
    v_reset_delta := GREATEST(v_wallet.monthly_credit_cap - v_prev_monthly, 0);
    v_reset_key := 'lazy_monthly_reset:' || p_user_id || ':' || to_char(v_next_reset AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

    UPDATE public.user_credit_wallets
    SET monthly_credits = v_wallet.monthly_credit_cap,
        next_credit_reset_at = v_next_reset,
        updated_at = p_now
    WHERE user_id = p_user_id
    RETURNING * INTO v_wallet;

    INSERT INTO public.credit_ledger_events (
      user_id,
      action_key,
      status,
      credits_delta,
      monthly_delta,
      topup_delta,
      idempotency_key,
      metadata_json,
      created_at
    )
    VALUES (
      p_user_id,
      'monthly_credit_reset',
      'grant',
      v_reset_delta,
      v_reset_delta,
      0,
      v_reset_key,
      jsonb_build_object(
        'reason', 'lazy_monthly_reset',
        'previous_monthly_credits', v_prev_monthly,
        'monthly_credit_cap', v_wallet.monthly_credit_cap,
        'next_credit_reset_at', v_next_reset
      ),
      p_now
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN v_wallet;
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_reserve_credits(
  p_user_id TEXT,
  p_action_key TEXT,
  p_required_credits INTEGER,
  p_idempotency_key TEXT,
  p_owner_unlimited BOOLEAN DEFAULT FALSE,
  p_metadata JSONB DEFAULT '{}'::jsonb,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.user_credit_wallets;
  v_existing public.credit_ledger_events;
  v_ledger public.credit_ledger_events;
  v_monthly_drain INTEGER := 0;
  v_topup_drain INTEGER := 0;
  v_total_available INTEGER := 0;
  v_is_owner BOOLEAN := FALSE;
BEGIN
  IF p_required_credits < 0 THEN
    RAISE EXCEPTION 'p_required_credits must be >= 0';
  END IF;

  v_wallet := public.billing_get_or_reset_wallet(p_user_id, p_owner_unlimited, p_now);

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_existing
    FROM public.credit_ledger_events
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'ok', TRUE,
        'duplicate', TRUE,
        'ledger_id', v_existing.id,
        'monthly_delta', v_existing.monthly_delta,
        'topup_delta', v_existing.topup_delta,
        'credits_delta', v_existing.credits_delta,
        'owner_bypass', (v_wallet.is_unlimited_owner OR p_owner_unlimited),
        'wallet', to_jsonb(v_wallet)
      );
    END IF;
  END IF;

  v_is_owner := COALESCE(v_wallet.is_unlimited_owner, FALSE) OR COALESCE(p_owner_unlimited, FALSE);
  v_total_available := v_wallet.monthly_credits + v_wallet.topup_credits;

  IF v_is_owner THEN
    INSERT INTO public.credit_ledger_events (
      user_id,
      action_key,
      status,
      credits_delta,
      monthly_delta,
      topup_delta,
      idempotency_key,
      metadata_json,
      created_at
    )
    VALUES (
      p_user_id,
      p_action_key,
      'reserved',
      0,
      0,
      0,
      NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
      COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object('owner_bypass', TRUE, 'nominal_credits', p_required_credits),
      p_now
    )
    RETURNING * INTO v_ledger;

    RETURN jsonb_build_object(
      'ok', TRUE,
      'duplicate', FALSE,
      'ledger_id', v_ledger.id,
      'monthly_delta', 0,
      'topup_delta', 0,
      'credits_delta', 0,
      'owner_bypass', TRUE,
      'wallet', to_jsonb(v_wallet)
    );
  END IF;

  IF v_total_available < p_required_credits THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INSUFFICIENT_CREDITS',
      'required_credits', p_required_credits,
      'remaining_credits', v_total_available,
      'wallet', to_jsonb(v_wallet)
    );
  END IF;

  -- Two-bucket drain order: monthly_credits FIRST, topup_credits SECOND
  v_monthly_drain := LEAST(v_wallet.monthly_credits, p_required_credits);
  v_topup_drain := p_required_credits - v_monthly_drain;

  UPDATE public.user_credit_wallets
  SET monthly_credits = monthly_credits - v_monthly_drain,
      topup_credits = topup_credits - v_topup_drain,
      updated_at = p_now
  WHERE user_id = p_user_id
  RETURNING * INTO v_wallet;

  INSERT INTO public.credit_ledger_events (
    user_id,
    action_key,
    status,
    credits_delta,
    monthly_delta,
    topup_delta,
    idempotency_key,
    metadata_json,
    created_at
  )
  VALUES (
    p_user_id,
    p_action_key,
    'reserved',
    -p_required_credits,
    -v_monthly_drain,
    -v_topup_drain,
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    COALESCE(p_metadata, '{}'::jsonb),
    p_now
  )
  RETURNING * INTO v_ledger;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'duplicate', FALSE,
    'ledger_id', v_ledger.id,
    'monthly_delta', v_ledger.monthly_delta,
    'topup_delta', v_ledger.topup_delta,
    'credits_delta', v_ledger.credits_delta,
    'owner_bypass', FALSE,
    'wallet', to_jsonb(v_wallet)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_settle_credits(
  p_ledger_id UUID,
  p_model_id TEXT DEFAULT NULL,
  p_input_tokens INTEGER DEFAULT 0,
  p_output_tokens INTEGER DEFAULT 0,
  p_cached_tokens INTEGER DEFAULT 0,
  p_scrapecreators_calls INTEGER DEFAULT 0,
  p_estimated_usd_cost DOUBLE PRECISION DEFAULT 0,
  p_metadata JSONB DEFAULT NULL
)
RETURNS public.credit_ledger_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ledger public.credit_ledger_events;
BEGIN
  UPDATE public.credit_ledger_events
  SET status = 'settled',
      model_id = COALESCE(p_model_id, model_id),
      input_tokens = COALESCE(p_input_tokens, input_tokens),
      output_tokens = COALESCE(p_output_tokens, output_tokens),
      cached_tokens = COALESCE(p_cached_tokens, cached_tokens),
      scrapecreators_calls = COALESCE(p_scrapecreators_calls, scrapecreators_calls),
      estimated_usd_cost = COALESCE(p_estimated_usd_cost, estimated_usd_cost),
      metadata_json = CASE
        WHEN p_metadata IS NULL THEN metadata_json
        ELSE metadata_json || p_metadata
      END
  WHERE id = p_ledger_id
    AND status IN ('reserved', 'settled')
  RETURNING * INTO v_ledger;

  RETURN v_ledger;
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_refund_credits(
  p_ledger_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ledger public.credit_ledger_events;
  v_wallet public.user_credit_wallets;
BEGIN
  SELECT * INTO v_ledger
  FROM public.credit_ledger_events
  WHERE id = p_ledger_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'ledger_not_found');
  END IF;

  IF v_ledger.status = 'refunded' THEN
    SELECT * INTO v_wallet
    FROM public.user_credit_wallets
    WHERE user_id = v_ledger.user_id;
    RETURN jsonb_build_object('ok', TRUE, 'already_refunded', TRUE, 'wallet', to_jsonb(v_wallet));
  END IF;

  SELECT * INTO v_wallet
  FROM public.user_credit_wallets
  WHERE user_id = v_ledger.user_id
  FOR UPDATE;

  UPDATE public.user_credit_wallets
  SET monthly_credits = monthly_credits + ABS(LEAST(v_ledger.monthly_delta, 0)),
      topup_credits = topup_credits + ABS(LEAST(v_ledger.topup_delta, 0)),
      updated_at = NOW()
  WHERE user_id = v_ledger.user_id
  RETURNING * INTO v_wallet;

  UPDATE public.credit_ledger_events
  SET status = 'refunded',
      metadata_json = metadata_json || jsonb_build_object('refund_reason', COALESCE(p_reason, 'executor_error'))
  WHERE id = p_ledger_id
  RETURNING * INTO v_ledger;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'already_refunded', FALSE,
    'ledger_id', v_ledger.id,
    'wallet', to_jsonb(v_wallet)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_claim_stripe_webhook_event(
  p_event_id TEXT,
  p_event_type TEXT,
  p_status TEXT DEFAULT 'processing'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted TEXT;
BEGIN
  INSERT INTO public.stripe_webhook_events (event_id, event_type, status, processed_at)
  VALUES (p_event_id, p_event_type, COALESCE(p_status, 'processing'), NOW())
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id INTO v_inserted;

  RETURN v_inserted IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_grant_topup_credits(
  p_user_id TEXT,
  p_credits INTEGER,
  p_idempotency_key TEXT,
  p_stripe_customer_id TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.user_credit_wallets;
  v_existing UUID;
BEGIN
  INSERT INTO public.user_credit_wallets (user_id, stripe_customer_id, updated_at)
  VALUES (p_user_id, p_stripe_customer_id, NOW())
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.user_credit_wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT id INTO v_existing
    FROM public.credit_ledger_events
    WHERE idempotency_key = p_idempotency_key;

    IF FOUND THEN
      RETURN jsonb_build_object('ok', TRUE, 'duplicate', TRUE, 'wallet', to_jsonb(v_wallet));
    END IF;
  END IF;

  UPDATE public.user_credit_wallets
  SET topup_credits = topup_credits + GREATEST(p_credits, 0),
      stripe_customer_id = COALESCE(p_stripe_customer_id, stripe_customer_id),
      updated_at = NOW()
  WHERE user_id = p_user_id
  RETURNING * INTO v_wallet;

  INSERT INTO public.credit_ledger_events (
    user_id,
    action_key,
    status,
    credits_delta,
    monthly_delta,
    topup_delta,
    idempotency_key,
    metadata_json,
    created_at
  )
  VALUES (
    p_user_id,
    'stripe_topup_grant',
    'grant',
    GREATEST(p_credits, 0),
    0,
    GREATEST(p_credits, 0),
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    COALESCE(p_metadata, '{}'::jsonb),
    NOW()
  );

  RETURN jsonb_build_object('ok', TRUE, 'duplicate', FALSE, 'wallet', to_jsonb(v_wallet));
END;
$$;

CREATE OR REPLACE FUNCTION public.billing_apply_subscription_state(
  p_user_id TEXT,
  p_plan_tier TEXT,
  p_billing_interval TEXT,
  p_subscription_status TEXT,
  p_monthly_credit_cap INTEGER,
  p_stripe_customer_id TEXT,
  p_stripe_subscription_id TEXT,
  p_current_period_end TIMESTAMPTZ,
  p_next_credit_reset_at TIMESTAMPTZ,
  p_reset_monthly_credits BOOLEAN DEFAULT FALSE,
  p_zero_monthly_credits BOOLEAN DEFAULT FALSE,
  p_idempotency_key TEXT DEFAULT NULL,
  p_action_key TEXT DEFAULT 'subscription_sync',
  p_metadata JSONB DEFAULT '{}'::jsonb,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.user_credit_wallets;
  v_new_monthly INTEGER;
  v_delta INTEGER;
BEGIN
  INSERT INTO public.user_credit_wallets (user_id, updated_at)
  VALUES (p_user_id, p_now)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.user_credit_wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_zero_monthly_credits THEN
    v_new_monthly := 0;
  ELSIF p_reset_monthly_credits THEN
    v_new_monthly := GREATEST(p_monthly_credit_cap, 0);
  ELSE
    v_new_monthly := LEAST(v_wallet.monthly_credits, GREATEST(p_monthly_credit_cap, 0));
    IF p_monthly_credit_cap > v_wallet.monthly_credit_cap AND p_subscription_status = 'active' THEN
      v_new_monthly := v_wallet.monthly_credits + (p_monthly_credit_cap - v_wallet.monthly_credit_cap);
    END IF;
  END IF;

  v_delta := v_new_monthly - v_wallet.monthly_credits;

  UPDATE public.user_credit_wallets
  SET plan_tier = p_plan_tier,
      billing_interval = p_billing_interval,
      subscription_status = p_subscription_status,
      monthly_credit_cap = GREATEST(p_monthly_credit_cap, 0),
      monthly_credits = GREATEST(v_new_monthly, 0),
      stripe_customer_id = COALESCE(p_stripe_customer_id, stripe_customer_id),
      stripe_subscription_id = CASE
        WHEN p_subscription_status = 'canceled' AND p_plan_tier = 'free' THEN NULL
        ELSE COALESCE(p_stripe_subscription_id, stripe_subscription_id)
      END,
      current_period_end = p_current_period_end,
      next_credit_reset_at = p_next_credit_reset_at,
      updated_at = p_now
  WHERE user_id = p_user_id
  RETURNING * INTO v_wallet;

  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    INSERT INTO public.credit_ledger_events (
      user_id,
      action_key,
      status,
      credits_delta,
      monthly_delta,
      topup_delta,
      idempotency_key,
      metadata_json,
      created_at
    )
    VALUES (
      p_user_id,
      COALESCE(p_action_key, 'subscription_sync'),
      'grant',
      v_delta,
      v_delta,
      0,
      p_idempotency_key,
      COALESCE(p_metadata, '{}'::jsonb),
      p_now
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'wallet', to_jsonb(v_wallet));
END;
$$;

-- Restrict RPC execution strictly to service_role (never anon or authenticated clients)
REVOKE ALL ON FUNCTION public.billing_get_or_reset_wallet(TEXT, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_reserve_credits(TEXT, TEXT, INTEGER, TEXT, BOOLEAN, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_settle_credits(UUID, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, DOUBLE PRECISION, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_refund_credits(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_claim_stripe_webhook_event(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_grant_topup_credits(TEXT, INTEGER, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.billing_apply_subscription_state(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, BOOLEAN, TEXT, TEXT, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.billing_get_or_reset_wallet(TEXT, BOOLEAN, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_reserve_credits(TEXT, TEXT, INTEGER, TEXT, BOOLEAN, JSONB, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_settle_credits(UUID, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, DOUBLE PRECISION, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_refund_credits(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_claim_stripe_webhook_event(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_grant_topup_credits(TEXT, INTEGER, TEXT, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.billing_apply_subscription_state(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, BOOLEAN, TEXT, TEXT, JSONB, TIMESTAMPTZ) TO service_role;
