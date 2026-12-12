import test from 'node:test';
import assert from 'node:assert/strict';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  getSupabasePublicConfig,
  mapSupabaseUserToAuthenticatedUser,
  setSupabaseTokenVerifierForTests,
  verifySupabaseToken,
} from './supabaseAdmin';

test('getSupabasePublicConfig returns only safe public keys and never leaks secret keys', () => {
  const result = getSupabasePublicConfig({
    SUPABASE_URL: 'https://demo.supabase.co///',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_123',
    SUPABASE_ANON_KEY: 'ey_anon_legacy',
    SUPABASE_SECRET_KEY: 'sb_secret_super_private',
    SUPABASE_SERVICE_ROLE_KEY: 'ey_service_role_super_private',
  });

  assert.equal(result.configured, true);
  if (!result.configured) return;

  assert.equal(result.config.supabaseUrl, 'https://demo.supabase.co');
  assert.equal(result.config.supabaseAnonKey, 'sb_publishable_123');
  assert.deepEqual(Object.keys(result.config).sort(), ['supabaseAnonKey', 'supabaseUrl']);

  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('sb_secret_super_private'), false);
  assert.equal(serialized.includes('ey_service_role_super_private'), false);
});

test('getSupabasePublicConfig falls back to SUPABASE_ANON_KEY and errors cleanly when missing', () => {
  const fallbackResult = getSupabasePublicConfig({
    SUPABASE_URL: 'https://demo.supabase.co',
    SUPABASE_ANON_KEY: 'anon_fallback_key',
  });
  assert.equal(fallbackResult.configured, true);
  if (fallbackResult.configured) {
    assert.equal(fallbackResult.config.supabaseAnonKey, 'anon_fallback_key');
  }

  const missingResult = getSupabasePublicConfig({});
  assert.equal(missingResult.configured, false);
  if (!missingResult.configured) {
    assert.match(missingResult.error, /SUPABASE_URL/);
    assert.match(missingResult.error, /SUPABASE_PUBLISHABLE_KEY|SUPABASE_ANON_KEY/);
  }
});

test('mapSupabaseUserToAuthenticatedUser maps id, verification, metadata, and anonymous state', () => {
  const mapped = mapSupabaseUserToAuthenticatedUser({
    id: 'user-uuid-123',
    email: 'creator@example.com',
    email_confirmed_at: '2026-12-01T10:00:00Z',
    is_anonymous: false,
    app_metadata: { provider: 'google' },
    user_metadata: {
      full_name: 'Alex Creator',
      avatar_url: 'https://example.com/avatar.png',
    },
  } as unknown as SupabaseUser);

  assert.equal(mapped.uid, 'user-uuid-123');
  assert.equal(mapped.id, 'user-uuid-123');
  assert.equal(mapped.email, 'creator@example.com');
  assert.equal(mapped.email_verified, true);
  assert.equal(mapped.name, 'Alex Creator');
  assert.equal(mapped.picture, 'https://example.com/avatar.png');
  assert.equal(mapped.is_anonymous, false);
  assert.equal(mapped.provider, 'google');

  const unverifiedAnon = mapSupabaseUserToAuthenticatedUser({
    id: 'anon-1',
    email: null,
    email_confirmed_at: null,
    is_anonymous: true,
    app_metadata: { provider: 'anonymous' },
    user_metadata: {},
  } as unknown as SupabaseUser);
  assert.equal(unverifiedAnon.email_verified, false);
  assert.equal(unverifiedAnon.is_anonymous, true);
});

test('verifySupabaseToken rejects empty tokens and missing config cleanly', async () => {
  await assert.rejects(() => verifySupabaseToken('   ', {}), /Missing Supabase access token/);
  await assert.rejects(() => verifySupabaseToken('valid-looking-token', {}), /not configured/);

  setSupabaseTokenVerifierForTests(async (token) =>
    token === 'good-token'
      ? {
          uid: 'sb-1',
          id: 'sb-1',
          email: 'creator@example.com',
          email_verified: true,
          is_anonymous: false,
          provider: 'email',
        }
      : null
  );

  try {
    const user = await verifySupabaseToken('good-token');
    assert.equal(user.uid, 'sb-1');
    assert.equal(user.email_verified, true);

    await assert.rejects(() => verifySupabaseToken('bad-token'), /Invalid or expired/);
  } finally {
    setSupabaseTokenVerifierForTests(null);
  }
});
