import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiFetch,
  setAiAuthRefreshProvider,
  setAiAuthTokenProvider,
} from './aiClientUtils';

test('aiFetch transparently refreshes expired JWT on 401 and retries once cleanly', async () => {
  let calls = 0;
  let refreshCount = 0;
  const seenAuthHeaders: string[] = [];

  setAiAuthTokenProvider(async () => 'expired-jwt-token');
  setAiAuthRefreshProvider(async () => {
    refreshCount += 1;
    return 'fresh-jwt-token';
  });

  try {
    const res = await aiFetch(
      '/api/scripts/preflight-audit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scriptText: 'Test hook' }),
      },
      {
        disableAutoRetry: true,
        fetchImpl: async (_input, init) => {
          calls += 1;
          const h = new Headers(init?.headers);
          seenAuthHeaders.push(h.get('Authorization') || '');
          if (calls === 1) {
            return new Response(JSON.stringify({ ok: false, error: 'Expired JWT' }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ ok: true, refreshed: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        },
      }
    );

    assert.equal(res.status, 200);
    assert.equal(calls, 2);
    assert.equal(refreshCount, 1);
    assert.deepEqual(seenAuthHeaders, ['Bearer expired-jwt-token', 'Bearer fresh-jwt-token']);
  } finally {
    setAiAuthTokenProvider(null);
    setAiAuthRefreshProvider(null);
  }
});
