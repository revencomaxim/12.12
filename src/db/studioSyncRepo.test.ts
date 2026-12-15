import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_STUDIO_COLLECTIONS,
  extractClientUpdatedAt,
  isAllowedStudioCollection,
  sanitizeRecordId,
} from './studioSyncRepo.ts';
import { formatPgErrorMessage, handleIdlePoolError } from './index.ts';

test('isAllowedStudioCollection accepts all supported studio collections and rejects unknown ones', () => {
  for (const col of ALLOWED_STUDIO_COLLECTIONS) {
    assert.equal(isAllowedStudioCollection(col), true);
  }
  assert.equal(isAllowedStudioCollection('scripts'), true);
  assert.equal(isAllowedStudioCollection('aiBoards'), true);
  assert.equal(isAllowedStudioCollection('users'), false);
  assert.equal(isAllowedStudioCollection('../etc/passwd'), false);
  assert.equal(isAllowedStudioCollection(''), false);
  assert.equal(isAllowedStudioCollection(null), false);
});

test('sanitizeRecordId preserves safe IDs and sanitizes unsafe characters', () => {
  assert.equal(sanitizeRecordId('script-123_abc.v1', 'scripts'), 'script-123_abc.v1');
  assert.equal(sanitizeRecordId('  bad/id?here!  ', 'notes'), 'bad_id_here_');
  const fallback = sanitizeRecordId('', 'notes');
  assert.ok(fallback.startsWith('notes_'));
  assert.equal(sanitizeRecordId('x'.repeat(200), 'scripts').length, 140);
});

test('extractClientUpdatedAt prefers updatedAt, then analyzedAt, completedAt, createdAt', () => {
  assert.equal(
    extractClientUpdatedAt({
      updatedAt: '2026-12-03T10:00:00.000Z',
      createdAt: '2026-12-01T10:00:00.000Z',
    }),
    '2026-12-03T10:00:00.000Z'
  );
  assert.equal(
    extractClientUpdatedAt({
      analyzedAt: '2026-12-02T09:00:00.000Z',
    }),
    '2026-12-02T09:00:00.000Z'
  );
  assert.equal(
    extractClientUpdatedAt({
      completedAt: '2026-12-02T08:00:00.000Z',
    }),
    '2026-12-02T08:00:00.000Z'
  );
  const isoFallback = extractClientUpdatedAt({});
  assert.match(isoFallback, /^\d{4}-\d{2}-\d{2}T/);
});

test('handleIdlePoolError logs transient idle disconnects as string warnings without console.error or raw object dumps', () => {
  const errCalls: unknown[][] = [];
  const warnCalls: unknown[][] = [];
  const origError = console.error;
  const origWarn = console.warn;
  console.error = (...args: unknown[]) => {
    errCalls.push(args);
  };
  console.warn = (...args: unknown[]) => {
    warnCalls.push(args);
  };

  try {
    const simulatedIdleErr = Object.assign(new Error('Connection terminated unexpectedly'), {
      _events: Object.assign(Object.create(null), { error: () => {} }),
      _connectionError: false,
    });

    handleIdlePoolError(simulatedIdleErr);
    assert.equal(errCalls.length, 0);
    assert.equal(warnCalls.length, 1);
    assert.equal(warnCalls[0].length, 1);
    assert.equal(typeof warnCalls[0][0], 'string');
    assert.ok(String(warnCalls[0][0]).includes('Connection terminated unexpectedly'));
    assert.equal(String(warnCalls[0][0]).includes('_events'), false);
    assert.equal(String(warnCalls[0][0]).includes('_connectionError'), false);

    // Non-transient pool error should still log string-only via console.error
    const fatalErr = Object.assign(new Error('password authentication failed'), {
      code: '28P01',
      _events: {},
    });
    handleIdlePoolError(fatalErr);
    assert.equal(errCalls.length, 1);
    assert.equal(typeof errCalls[0][0], 'string');
    assert.equal(formatPgErrorMessage(fatalErr), 'password authentication failed (28P01)');
  } finally {
    console.error = origError;
    console.warn = origWarn;
  }
});
