-- ============================================================================
-- YouTuMax Billing Polish Migration 0003:
-- 1) Bump Free Starter Lifetime Credits from 15 cr -> 30 cr
-- 2) Update billing_get_or_reset_wallet RPC to initialize new free wallets with 30 cr
-- 3) Preserve real token / USD cost telemetry on refunded ledger rows
-- 4) Safely & idempotently top up existing free-tier wallets currently below 30 cr
-- Safe & idempotent to re-run in Supabase SQL Editor or standard PostgreSQL.
-- ============================================================================

-- 1. Column default -> 30 starter lifetime topup_credits
ALTER TABLE public.user_credit_wallets
  ALTER COLUMN topup_credits SET DEFAULT 30;

-- 2. Update billing_get_or_reset_wallet so newly initialized wallets explicitly start at 30 cr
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
    topup_credits,
    is_unlimited_owner,
    updated_at
  )
  VALUES (
    p_user_id,
    30,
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

-- 3. Update billing_refund_credits to accept optional real API cost telemetry
--    (defaulted so existing 2-arg callers remain 100% compatible)
DROP FUNCTION IF EXISTS public.billing_refund_credits(UUID, TEXT);

CREATE OR REPLACE FUNCTION public.billing_refund_credits(
  p_ledger_id UUID,
  p_reason TEXT DEFAULT NULL,
  p_model_id TEXT DEFAULT NULL,
  p_input_tokens INTEGER DEFAULT NULL,
  p_output_tokens INTEGER DEFAULT NULL,
  p_cached_tokens INTEGER DEFAULT NULL,
  p_scrapecreators_calls INTEGER DEFAULT NULL,
  p_estimated_usd_cost DOUBLE PRECISION DEFAULT NULL,
  p_metadata JSONB DEFAULT NULL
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
      model_id = COALESCE(p_model_id, model_id),
      input_tokens = COALESCE(p_input_tokens, input_tokens),
      output_tokens = COALESCE(p_output_tokens, output_tokens),
      cached_tokens = COALESCE(p_cached_tokens, cached_tokens),
      scrapecreators_calls = COALESCE(p_scrapecreators_calls, scrapecreators_calls),
      estimated_usd_cost = COALESCE(p_estimated_usd_cost, estimated_usd_cost),
      metadata_json = metadata_json
        || COALESCE(p_metadata, '{}'::jsonb)
        || jsonb_build_object('refund_reason', COALESCE(p_reason, 'executor_error'))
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

REVOKE ALL ON FUNCTION public.billing_get_or_reset_wallet(TEXT, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_get_or_reset_wallet(TEXT, BOOLEAN, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.billing_refund_credits(UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, DOUBLE PRECISION, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_refund_credits(UUID, TEXT, TEXT, INTEGER, INTEGER, INTEGER, INTEGER, DOUBLE PRECISION, JSONB) TO service_role;

-- 4. Safely & idempotently top up existing Free-tier wallets currently below 30 cr
--    (Active / trialing / paid subscribers are left completely untouched)
UPDATE public.user_credit_wallets
SET topup_credits = 30,
    updated_at = NOW()
WHERE plan_tier = 'free'
  AND subscription_status = 'none'
  AND topup_credits < 30;
