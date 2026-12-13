import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PAIRING_STATUS_POLL_INTERVAL_MS,
  buildInstagramDmBaseUrl,
  buildInstagramPairingQrUrl,
  canViewAdminInstagramCredentials,
  createInstagramPairingPoller,
  generateLocalQrSvgModel,
  isValidFourDigitPairingCode,
  isValidInstagramDmUrl,
  normalizeInstagramBotHandle,
} from './instagramPairingUtils.ts';
import {
  LIBRARY_SUB_TABS,
  formatMobileLocationTitle,
  isLibrarySubTab,
  resolveMobileBackTarget,
} from './mobileNavUtils.ts';
import { InstagramDmBotIntegrationsPanel } from '../components/InstagramDmBotSettingsPanel.tsx';
import { InstagramDmInboxView } from '../components/InstagramDmInboxView.tsx';

test('QR link builder constructs strict https://ig.me/m/<handle> URL without @ prefixes and validates 4-digit codes', () => {
  assert.equal(normalizeInstagramBotHandle('@youtumax'), 'youtumax');
  assert.equal(normalizeInstagramBotHandle('@@youtumax  '), 'youtumax');
  assert.equal(normalizeInstagramBotHandle('   '), 'youtumaxapp');

  assert.equal(buildInstagramDmBaseUrl('@youtumax'), 'https://ig.me/m/youtumax');
  assert.equal(buildInstagramDmBaseUrl('@@studio_bot'), 'https://ig.me/m/studio_bot');
  assert.equal(buildInstagramPairingQrUrl('@youtumaxapp'), 'https://ig.me/m/youtumaxapp');
  assert.equal(buildInstagramPairingQrUrl('   '), 'https://ig.me/m/youtumaxapp');

  // Strict URL & 4-digit code validators
  assert.equal(isValidInstagramDmUrl('https://ig.me/m/youtumaxapp'), true);
  assert.equal(isValidInstagramDmUrl(''), false);
  assert.equal(isValidInstagramDmUrl(undefined), false);
  assert.equal(isValidInstagramDmUrl('https://ig.me/m/'), false);
  assert.equal(isValidFourDigitPairingCode('4829'), true);
  assert.equal(isValidFourDigitPairingCode('1000'), true);
  assert.equal(isValidFourDigitPairingCode('LINK-7K4Q'), false);
  assert.equal(isValidFourDigitPairingCode('123'), false);

  // Generates a real local QR SVG path with white quiet-zone framing (no external API)
  const qr = generateLocalQrSvgModel(buildInstagramPairingQrUrl('@youtumaxapp'));
  assert.ok(qr.size >= 21, `Expected standard QR version >= 21x21, got ${qr.size}`);
  assert.equal(qr.quietZone, 4);
  assert.equal(qr.totalSize, qr.size + 8);
  assert.equal(qr.viewBox, `0 0 ${qr.totalSize} ${qr.totalSize}`);
  assert.ok(qr.svgPath.startsWith('M') && qr.svgPath.includes('h') && qr.svgPath.includes('v1'));
  assert.equal(qr.encodedText, 'https://ig.me/m/youtumaxapp');
});

test('Auto-polling runs every 2500ms and stops immediately once paired === true', async () => {
  let scheduledCallback: (() => void) | null = null;
  let scheduledMs = 0;
  let clearedCount = 0;
  let pollCalls = 0;
  let pairedNotifications = 0;
  const nowMs = 1_700_000_000_000;

  const poller = createInstagramPairingPoller({
    expiresAtMs: nowMs + 15 * 60 * 1000,
    now: () => nowMs,
    setIntervalFn: (cb, ms) => {
      scheduledCallback = cb;
      scheduledMs = ms;
      return 42 as unknown as ReturnType<typeof setInterval>;
    },
    clearIntervalFn: () => {
      clearedCount += 1;
    },
    fetchStatus: async () => {
      pollCalls += 1;
      if (pollCalls < 2) {
        return { paired: false, botHandle: 'youtumaxapp' };
      }
      return { paired: true, botHandle: 'youtumaxapp', igUsernameHint: 'creator_handle' };
    },
    onPaired: () => {
      pairedNotifications += 1;
    },
  });

  assert.equal(scheduledMs, PAIRING_STATUS_POLL_INTERVAL_MS);
  assert.equal(scheduledMs, 2500);
  assert.equal(poller.isActive(), true);
  assert.ok(scheduledCallback);

  // Tick 1: still unpaired -> keeps polling
  await poller.tick();
  assert.equal(pollCalls, 1);
  assert.equal(pairedNotifications, 0);
  assert.equal(poller.isActive(), true);
  assert.equal(clearedCount, 0);

  // Tick 2: paired === true -> immediately stops polling and fires onPaired once
  await poller.tick();
  assert.equal(pollCalls, 2);
  assert.equal(pairedNotifications, 1);
  assert.equal(poller.isActive(), false);
  assert.equal(clearedCount, 1);

  // Subsequent ticks must be complete no-ops
  await poller.tick();
  assert.equal(pollCalls, 2);
  assert.equal(pairedNotifications, 1);
});

test('Auto-polling stops immediately on code expiry and on unmount/stop()', async () => {
  // 1. Code expiry case
  let currentNow = 1_700_000_000_000;
  let expiredCalled = 0;
  let clearedForExpiry = 0;
  let fetchCallsAfterExpiry = 0;

  const expiryPoller = createInstagramPairingPoller({
    expiresAtMs: currentNow + 10_000,
    now: () => currentNow,
    setIntervalFn: () => 101 as unknown as ReturnType<typeof setInterval>,
    clearIntervalFn: () => {
      clearedForExpiry += 1;
    },
    fetchStatus: async () => {
      fetchCallsAfterExpiry += 1;
      return { paired: false };
    },
    onPaired: () => {},
    onExpired: () => {
      expiredCalled += 1;
    },
  });

  assert.equal(expiryPoller.isActive(), true);
  currentNow += 15_000; // Past expiry
  await expiryPoller.tick();
  assert.equal(expiryPoller.isActive(), false);
  assert.equal(clearedForExpiry, 1);
  assert.equal(expiredCalled, 1);
  assert.equal(fetchCallsAfterExpiry, 0, 'Must not fetch once pairing code has expired');

  // 2. Unmount / explicit stop() case
  let clearedForUnmount = 0;
  let fetchCallsAfterStop = 0;
  const unmountPoller = createInstagramPairingPoller({
    expiresAtMs: currentNow + 60_000,
    now: () => currentNow,
    setIntervalFn: () => 202 as unknown as ReturnType<typeof setInterval>,
    clearIntervalFn: () => {
      clearedForUnmount += 1;
    },
    fetchStatus: async () => {
      fetchCallsAfterStop += 1;
      return { paired: false };
    },
    onPaired: () => {},
  });

  assert.equal(unmountPoller.isActive(), true);
  unmountPoller.stop();
  assert.equal(unmountPoller.isActive(), false);
  assert.equal(clearedForUnmount, 1);

  await unmountPoller.tick();
  assert.equal(fetchCallsAfterStop, 0);
});

test('Admin-only credential isolation prevents non-admin and guest users from rendering API tokens, App Secrets, or webhook URL inputs', () => {
  // Pure helper checks
  assert.equal(canViewAdminInstagramCredentials({ isAdmin: false, isGuestSession: false }), false);
  assert.equal(canViewAdminInstagramCredentials({ isAdmin: true, isGuestSession: true }), false);
  assert.equal(canViewAdminInstagramCredentials({ isAdmin: true, isGuestSession: false }), true);

  // SSR render check for standard non-admin user: MUST NOT contain credential form or webhook URL
  const standardUserHtml = renderToStaticMarkup(
    React.createElement(InstagramDmBotIntegrationsPanel, {
      isAdmin: false,
      isGuestSession: false,
    })
  );
  assert.ok(standardUserHtml.includes('ig-bot-standard-user-pairing-hint'));
  assert.equal(standardUserHtml.includes('ig-bot-admin-credentials-form'), false);
  assert.equal(standardUserHtml.includes('ig-bot-access-token-input'), false);
  assert.equal(standardUserHtml.includes('ig-bot-app-secret-input'), false);
  assert.equal(standardUserHtml.includes('ig-bot-verify-token-input'), false);
  assert.equal(standardUserHtml.includes('ig-bot-webhook-card'), false);
  assert.equal(standardUserHtml.includes('ig-bot-webhook-logs-card'), false);
  assert.equal(standardUserHtml.includes('ig-bot-live-webhook-diagnostics-card'), false);

  // SSR render check for guest session even if isAdmin prop were accidentally true
  const guestHtml = renderToStaticMarkup(
    React.createElement(InstagramDmBotIntegrationsPanel, {
      isAdmin: true,
      isGuestSession: true,
    })
  );
  assert.equal(guestHtml.includes('ig-bot-admin-credentials-form'), false);
  assert.equal(guestHtml.includes('ig-bot-access-token-input'), false);
  assert.equal(guestHtml.includes('ig-bot-app-secret-input'), false);
  assert.equal(guestHtml.includes('ig-bot-webhook-card'), false);
  assert.equal(guestHtml.includes('ig-bot-webhook-logs-card'), false);
  assert.equal(guestHtml.includes('ig-bot-live-webhook-diagnostics-card'), false);

  // SSR render check for verified admin: DOES render credential form, webhook card, & Live Webhook Diagnostics
  const adminHtml = renderToStaticMarkup(
    React.createElement(InstagramDmBotIntegrationsPanel, {
      isAdmin: true,
      isGuestSession: false,
    })
  );
  assert.ok(adminHtml.includes('ig-bot-admin-credentials-form'));
  assert.ok(adminHtml.includes('ig-bot-access-token-input'));
  assert.ok(adminHtml.includes('EAA... (Unified Login) or IGAA...'));
  assert.ok(adminHtml.includes('ig-bot-login-config-id-input'));
  assert.ok(adminHtml.includes('1888120895693987'));
  assert.ok(adminHtml.includes('17841475114186248'));
  assert.ok(adminHtml.includes('ig-bot-app-secret-input'));
  assert.ok(adminHtml.includes('ig-bot-webhook-card'));
  assert.ok(adminHtml.includes('ig-bot-webhook-logs-card'));
  assert.ok(adminHtml.includes('ig-bot-live-webhook-diagnostics-card'));
  assert.ok(adminHtml.includes('ig-bot-refresh-webhook-logs-btn'));
  assert.ok(adminHtml.includes('Recent Webhook Activity'));
  assert.ok(adminHtml.includes('Live Webhook Diagnostics'));
});

test('DM Inbox sub-tab navigation and Open DM Inbox button wiring validate dm-inbox cleanly', () => {
  for (const subTab of LIBRARY_SUB_TABS) {
    assert.equal(isLibrarySubTab(subTab), true);
  }
  assert.equal(isLibrarySubTab('dm-inbox'), true);
  assert.equal(isLibrarySubTab('unknown-tab'), false);
  assert.equal(
    formatMobileLocationTitle({ tab: 'library', subView: 'dm-inbox' }),
    'DM Inbox'
  );
  const backFromDmInbox = resolveMobileBackTarget([], { tab: 'library', subView: 'dm-inbox' });
  assert.equal(backFromDmInbox.canGoBack, true);
  assert.deepEqual(backFromDmInbox.target, { tab: 'library', subView: 'vault' });

  const withCallbackHtml = renderToStaticMarkup(
    React.createElement(InstagramDmBotIntegrationsPanel, {
      isAdmin: false,
      isGuestSession: false,
      onOpenDmInbox: () => {},
    })
  );
  assert.ok(withCallbackHtml.includes('settings-open-dm-inbox-btn'));
  assert.ok(withCallbackHtml.includes('Open DM Inbox'));
});

test('InstagramDmInboxView hides QR code, placeholder code, and Waiting indicator until Generate Code is clicked', () => {
  const html = renderToStaticMarkup(
    React.createElement(InstagramDmInboxView, {
      userId: 'unlinked-user',
      onSendConceptToBoard: () => {},
      onOpenConceptInStudio: () => {},
    })
  );
  assert.ok(html.includes('instagram-dm-inbox-view'));
  assert.ok(html.includes('ig-dm-unpaired-badge'));
  assert.ok(html.includes('ig-dm-pairing-onboarding-card'));
  assert.ok(html.includes('ig-dm-onboarding-generate-code-btn'));
  assert.ok(html.includes('Generate Code'));
  // Strictly hidden until Generate Code returns a valid 4-digit code
  assert.equal(html.includes('ig-dm-qr-svg'), false);
  assert.equal(html.includes('ig-dm-qr-container'), false);
  assert.equal(html.includes('ig-dm-waiting-indicator'), false);
  assert.equal(html.includes('Waiting for DM...'), false);
  assert.equal(html.includes('LINK-XXXX'), false);
});
