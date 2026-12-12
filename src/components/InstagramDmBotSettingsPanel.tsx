import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { canViewAdminInstagramCredentials } from '../utils/instagramPairingUtils';

export interface MaskedAdminIgConfig {
  botHandle: string;
  igAccountId: string;
  loginConfigId?: string;
  accessTokenMasked: string;
  hasAccessToken: boolean;
  tokenApiMode?: 'unified_login' | 'instagram_login' | 'unconfigured';
  graphApiBaseUrl?: string;
  appSecretMasked: string;
  hasAppSecret: boolean;
  webhookVerifyTokenMasked: string;
  hasWebhookVerifyToken: boolean;
  isReadyForWebhook: boolean;
  isReadyForOutboundDm: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface WebhookActivityLogItem {
  id: string;
  received_at: string;
  http_status: number;
  signature_valid: boolean;
  signature_detail: string | null;
  sender_igsid: string | null;
  matched_code: string | null;
  matched_reel_url: string | null;
  action_kind: string | null;
  outbound_reply_status: 'sent' | 'failed' | 'skipped' | 'simulated';
  outbound_reply_error: string | null;
  payload_format: 'messaging' | 'changes' | 'mixed' | 'unknown';
}

const DEFAULT_BOT_HANDLE = 'youtumaxapp';
const DEFAULT_IG_ACCOUNT_ID = '17841475114186248';
const DEFAULT_LOGIN_CONFIG_ID = '1888120895693987';
const DEFAULT_VERIFY_TOKEN_PLACEHOLDER = 'youtumax_verify_2026_9f3a';

export interface InstagramDmBotIntegrationsPanelProps {
  isAdmin: boolean;
  isGuestSession?: boolean;
  onOpenDmInbox?: () => void;
}

function generateRandomVerifyToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const randomValues = new Uint8Array(24);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(randomValues);
  } else {
    for (let i = 0; i < 24; i++) {
      randomValues[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = 'ytm_ig_verify_';
  for (let i = 0; i < randomValues.length; i++) {
    out += chars[randomValues[i] % chars.length];
  }
  return out;
}

export const InstagramDmBotIntegrationsPanel: React.FC<InstagramDmBotIntegrationsPanelProps> = ({
  isAdmin,
  isGuestSession = false,
  onOpenDmInbox,
}) => {
  const [serverDeniedAdmin, setServerDeniedAdmin] = useState(false);
  const canAttemptAdminFetch = canViewAdminInstagramCredentials({
    isAdmin,
    isGuestSession,
  });
  const showAdminCredentials = canAttemptAdminFetch && !serverDeniedAdmin;
  const [botHandle, setBotHandle] = useState(DEFAULT_BOT_HANDLE);
  const [igAccountId, setIgAccountId] = useState(DEFAULT_IG_ACCOUNT_ID);
  const [loginConfigId, setLoginConfigId] = useState(DEFAULT_LOGIN_CONFIG_ID);
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [webhookVerifyToken, setWebhookVerifyToken] = useState('');
  const [maskedMeta, setMaskedMeta] = useState<MaskedAdminIgConfig | null>(null);
  const [userPairedStatus, setUserPairedStatus] = useState<{
    paired: boolean;
    botHandle: string;
    igUsernameHint: string | null;
    isWebhookConfigured: boolean;
  } | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookActivityLogItem[]>([]);
  const [loadingWebhookLogs, setLoadingWebhookLogs] = useState(false);

  const webhookCallbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/instagram`
      : '/api/webhooks/instagram';

  const loadWebhookLogs = useCallback(async () => {
    if (!canAttemptAdminFetch) {
      setWebhookLogs([]);
      return;
    }
    setLoadingWebhookLogs(true);
    try {
      const res = await aiFetch('/api/admin/instagram/webhook-logs?limit=10', {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          logs?: WebhookActivityLogItem[];
        };
        setWebhookLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingWebhookLogs(false);
    }
  }, [canAttemptAdminFetch]);

  const loadConfig = useCallback(async () => {
    try {
      const statusRes = await aiFetch('/api/instagram/status', { cache: 'no-store' });
      if (statusRes.ok) {
        const sData = (await statusRes.json()) as {
          paired: boolean;
          botHandle: string;
          igUsernameHint: string | null;
          isWebhookConfigured: boolean;
        };
        setUserPairedStatus(sData);
        if (sData.botHandle) setBotHandle(sData.botHandle);
      }

      if (canAttemptAdminFetch) {
        const adminRes = await aiFetch('/api/admin/instagram/config', { cache: 'no-store' });
        if (adminRes.status === 401 || adminRes.status === 403) {
          setServerDeniedAdmin(true);
          setMaskedMeta(null);
          setAccessToken('');
          setAppSecret('');
          setWebhookVerifyToken('');
          setWebhookLogs([]);
        } else if (adminRes.ok) {
          setServerDeniedAdmin(false);
          const data = (await adminRes.json()) as { config: MaskedAdminIgConfig };
          if (data.config) {
            setMaskedMeta(data.config);
            setBotHandle(data.config.botHandle || DEFAULT_BOT_HANDLE);
            setIgAccountId(data.config.igAccountId || DEFAULT_IG_ACCOUNT_ID);
            setLoginConfigId(data.config.loginConfigId || DEFAULT_LOGIN_CONFIG_ID);
            setAccessToken(data.config.accessTokenMasked || '');
            setAppSecret(data.config.appSecretMasked || '');
            setWebhookVerifyToken(data.config.webhookVerifyTokenMasked || '');
          }
          void loadWebhookLogs();
        }
      } else {
        setServerDeniedAdmin(false);
        setMaskedMeta(null);
        setAccessToken('');
        setAppSecret('');
        setWebhookVerifyToken('');
        setWebhookLogs([]);
      }
    } catch {
      // ignore
    }
  }, [canAttemptAdminFetch, loadWebhookLogs]);

  useEffect(() => {
    setServerDeniedAdmin(false);
    void loadConfig();
  }, [loadConfig]);

  const handleCopyWebhookUrl = async () => {
    if (!showAdminCredentials) return;
    try {
      await navigator.clipboard.writeText(webhookCallbackUrl);
      setCopiedWebhookUrl(true);
      window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSaveConfig = async () => {
    if (!showAdminCredentials) return;
    setIsSaving(true);
    setNotice(null);
    try {
      const res = await aiFetch('/api/admin/instagram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botHandle: botHandle.replace(/^@+/, '').trim() || DEFAULT_BOT_HANDLE,
          igAccountId: igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID,
          loginConfigId: loginConfigId.trim() || DEFAULT_LOGIN_CONFIG_ID,
          accessToken,
          appSecret,
          webhookVerifyToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        saved?: boolean;
        config?: MaskedAdminIgConfig;
        error?: string;
      };
      if (!res.ok || !data.config) {
        setNotice({
          kind: 'error',
          text: data.error || 'Could not save Instagram DM Bot configuration.',
        });
        return;
      }

      setMaskedMeta(data.config);
      setBotHandle(data.config.botHandle);
      setIgAccountId(data.config.igAccountId);
      setLoginConfigId(data.config.loginConfigId || DEFAULT_LOGIN_CONFIG_ID);
      setAccessToken(data.config.accessTokenMasked);
      setAppSecret(data.config.appSecretMasked);
      setWebhookVerifyToken(data.config.webhookVerifyTokenMasked);
      setNotice({
        kind: 'success',
        text: `Saved Instagram DM Bot configuration (@${data.config.botHandle}). Secrets are stored masked.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to save Instagram configuration.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!showAdminCredentials) return;
    setIsTesting(true);
    setNotice(null);
    try {
      const res = await aiFetch('/api/admin/instagram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken,
          igAccountId: igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        connected?: boolean;
        username?: string;
        igAccountId?: string;
        apiMode?: string;
        apiBaseUrl?: string;
        message?: string;
        error?: string;
      };

      if (data.connected) {
        setNotice({
          kind: 'success',
          text:
            data.message ||
            `Connected as @${data.username || botHandle}${
              data.igAccountId ? ` (IG_ID: ${data.igAccountId})` : ''
            }`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: data.error || 'Instagram API connection test failed.',
        });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Instagram API test failed.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const detectedTokenModeLabel = (() => {
    const trimmed = accessToken.trim();
    if (trimmed.startsWith('EAA')) {
      return `Unified Login · graph.facebook.com/v27.0/${igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID}`;
    }
    if (trimmed.startsWith('IGAA')) {
      return 'Instagram Login · graph.instagram.com/v21.0';
    }
    if (maskedMeta?.tokenApiMode === 'unified_login') {
      return `Unified Login · graph.facebook.com/v27.0/${igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID}`;
    }
    if (maskedMeta?.tokenApiMode === 'instagram_login') {
      return 'Instagram Login · graph.instagram.com/v21.0';
    }
    return 'Auto-routes EAA... -> graph.facebook.com/v27.0 or IGAA... -> graph.instagram.com/v21.0';
  })();

  return (
    <section
      data-testid="settings-instagram-dm-bot-panel"
      className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D6A662]">
              Integrations · Instagram DM Bot
            </span>
            <span
              data-testid="ig-bot-connection-status-pill"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#121417] border border-white/[0.08] text-[11px] font-medium text-zinc-200"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  userPairedStatus?.paired || (showAdminCredentials && maskedMeta?.isReadyForWebhook)
                    ? 'bg-[#D6A662]'
                    : 'bg-zinc-500'
                }`}
              />
              {userPairedStatus?.paired
                ? `Account Paired${
                    userPairedStatus.igUsernameHint ? ` (@${userPairedStatus.igUsernameHint})` : ''
                  }`
                : showAdminCredentials && maskedMeta?.isReadyForWebhook
                  ? `Bot Ready (@${botHandle})`
                  : `Send to @${botHandle}`}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-zinc-100">
            &ldquo;Send to @{botHandle}&rdquo; Official Instagram Messaging API
          </h3>
          <p className="text-xs text-zinc-400">
            Forward any public Reel via Instagram DM to @{botHandle} to automatically extract visual
            mechanics and generate 3 brand-tailored content concepts in your Vault DM Inbox.
          </p>
        </div>

        {onOpenDmInbox && (
          <button
            type="button"
            onClick={onOpenDmInbox}
            data-testid="settings-open-dm-inbox-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121417] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#D6A662] shrink-0 cursor-pointer"
          >
            Open DM Inbox &rarr;
          </button>
        )}
      </div>

      {/* Admin-Only Setup & Credentials Form */}
      {showAdminCredentials ? (
        <div
          data-testid="ig-bot-admin-credentials-form"
          className="space-y-4 pt-3 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Bot Instagram Handle (without @)
              </span>
              <input
                type="text"
                value={botHandle}
                onChange={(e) => setBotHandle(e.target.value.replace(/^@+/, ''))}
                placeholder={DEFAULT_BOT_HANDLE}
                data-testid="ig-bot-handle-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Instagram Account ID (numeric IG_ID · required for EAA Unified Login)
              </span>
              <input
                type="text"
                value={igAccountId}
                onChange={(e) => setIgAccountId(e.target.value)}
                placeholder={DEFAULT_IG_ACCOUNT_ID}
                data-testid="ig-bot-account-id-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Instagram Access Token (EAA... Unified Login or IGAA... · masked)
              </span>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="EAA... (Unified Login) or IGAA..."
                data-testid="ig-bot-access-token-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
              <span
                data-testid="ig-bot-token-routing-hint"
                className="block text-[10px] font-mono text-zinc-400 truncate"
              >
                {detectedTokenModeLabel}
              </span>
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Meta App Secret (X-Hub-Signature-256 · masked)
              </span>
              <input
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder="Meta App Secret"
                data-testid="ig-bot-app-secret-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-300">
                  Webhook Verify Token (hub.verify_token)
                </span>
                <button
                  type="button"
                  onClick={() => setWebhookVerifyToken(generateRandomVerifyToken())}
                  data-testid="ig-bot-generate-verify-token-btn"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D6A662] hover:underline cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" />
                  Generate Random
                </button>
              </div>
              <input
                type="text"
                value={webhookVerifyToken}
                onChange={(e) => setWebhookVerifyToken(e.target.value)}
                placeholder={DEFAULT_VERIFY_TOKEN_PLACEHOLDER}
                data-testid="ig-bot-verify-token-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Unified Login Config ID (INSTAGRAM_LOGIN_CONFIG_ID)
              </span>
              <input
                type="text"
                value={loginConfigId}
                onChange={(e) => setLoginConfigId(e.target.value)}
                placeholder={DEFAULT_LOGIN_CONFIG_ID}
                data-testid="ig-bot-login-config-id-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>
          </div>

          {/* Ready-to-Copy Webhook Card */}
          <div
            data-testid="ig-bot-webhook-card"
            className="bg-[#121417] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                Meta App Dashboard · Webhook Callback URL
              </span>
              <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] font-mono text-[10px] text-[#D6A662]">
                Required subscription field: messages
              </span>
            </div>

            <div className="flex items-center gap-2">
              <code
                data-testid="ig-bot-callback-url"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] font-mono text-xs text-zinc-200 truncate"
              >
                {webhookCallbackUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyWebhookUrl}
                data-testid="ig-bot-copy-webhook-url-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-zinc-100 shrink-0 cursor-pointer"
              >
                {copiedWebhookUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#D6A662]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy URL
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Note: Meta requires a public HTTPS Cloud Run endpoint to deliver live webhook events.
              You can test the full pairing and Reel intake pipeline anytime in preview using the
              Developer Mode simulator below.
            </p>
          </div>

          {notice && (
            <div
              role="status"
              data-testid="ig-bot-config-notice"
              className="px-3.5 py-2.5 rounded-lg bg-[#121417] border border-white/[0.12] text-xs text-zinc-200 flex items-center gap-2"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  notice.kind === 'success' ? 'bg-[#D6A662]' : 'bg-zinc-400'
                }`}
              />
              <span>{notice.text}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 flex-wrap pt-1">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting}
              data-testid="ig-bot-test-connection-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#121417] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isTesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D6A662]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-[#D6A662]" />
              )}
              Test Instagram API Connection
            </button>

            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={isSaving}
              data-testid="ig-bot-save-config-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Save Configuration
            </button>
          </div>

          {/* Compact Recent Webhook Activity Diagnostics (Last 10 POST /api/webhooks/instagram events) */}
          <div
            data-testid="ig-bot-webhook-logs-card"
            className="bg-[#121417] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                  Recent Webhook Activity
                </span>
                <p className="text-[11px] text-zinc-500">
                  Last 10 live POST /api/webhooks/instagram deliveries from Meta.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadWebhookLogs()}
                disabled={loadingWebhookLogs}
                data-testid="ig-bot-refresh-webhook-logs-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${loadingWebhookLogs ? 'animate-spin text-[#D6A662]' : 'text-[#D6A662]'}`}
                />
                Refresh
              </button>
            </div>

            {webhookLogs.length === 0 ? (
              <div
                data-testid="ig-bot-webhook-logs-empty"
                className="px-3 py-4 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-center text-[11px] text-zinc-500"
              >
                No webhook deliveries logged yet. Send a DM to @{botHandle} and click Refresh.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      <th className="py-1.5 px-2.5">Time</th>
                      <th className="py-1.5 px-2.5">HTTP</th>
                      <th className="py-1.5 px-2.5">Signature</th>
                      <th className="py-1.5 px-2.5">Sender / Match</th>
                      <th className="py-1.5 px-2.5">Outbound Reply</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono text-[10px] text-zinc-300">
                    {webhookLogs.slice(0, 10).map((log) => (
                      <tr key={log.id} data-testid="ig-bot-webhook-log-row">
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-zinc-400">
                          {new Date(log.received_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span
                            className={
                              log.http_status >= 200 && log.http_status < 300
                                ? 'text-[#D6A662]'
                                : 'text-zinc-400'
                            }
                          >
                            {log.http_status}
                          </span>
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className={log.signature_valid ? 'text-zinc-200' : 'text-zinc-400'}>
                            {log.signature_valid ? 'PASS' : 'FAIL'}
                          </span>
                          {log.signature_detail && log.signature_detail !== 'verified' && (
                            <span className="ml-1 text-zinc-500">({log.signature_detail})</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 max-w-[220px] truncate">
                          <span className="text-zinc-400">
                            {log.sender_igsid || '—'}
                          </span>
                          {log.matched_code && (
                            <span className="ml-1.5 text-[#D6A662]">code:{log.matched_code}</span>
                          )}
                          {log.matched_reel_url && (
                            <span className="ml-1.5 text-zinc-200" title={log.matched_reel_url}>
                              reel
                            </span>
                          )}
                          {!log.matched_code && !log.matched_reel_url && log.action_kind && (
                            <span className="ml-1.5 text-zinc-500">{log.action_kind}</span>
                          )}
                        </td>
                        <td
                          className="py-1.5 px-2.5 max-w-[220px] truncate"
                          title={log.outbound_reply_error || log.outbound_reply_status}
                        >
                          <span
                            className={
                              log.outbound_reply_status === 'sent'
                                ? 'text-[#D6A662]'
                                : log.outbound_reply_status === 'failed'
                                  ? 'text-zinc-200'
                                  : 'text-zinc-500'
                            }
                          >
                            {log.outbound_reply_status}
                          </span>
                          {log.outbound_reply_error && (
                            <span className="ml-1 text-zinc-400">
                              · {log.outbound_reply_error}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          data-testid="ig-bot-standard-user-pairing-hint"
          className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 flex-wrap text-xs text-zinc-400"
        >
          <span>
            Connect your Instagram account inside{' '}
            <strong className="text-zinc-200">Vault &amp; Docs &rarr; DM Inbox</strong> by clicking{' '}
            <strong className="text-zinc-200">Generate Code</strong> and sending your 4-digit code
            to <span className="text-zinc-200 font-medium">@{botHandle}</span>.
          </span>
        </div>
      )}
    </section>
  );
};

// ============================================================================
// Part 6 — Developer Mode: "Simulate Incoming Reel DM" End-to-End Tester
// ============================================================================

export interface InstagramDmBotSimulatorCardProps {
  onOpenDmInbox?: () => void;
}

interface UsageLedgerRowItem {
  id: string;
  user_id: string;
  workflow_type: string;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  estimated_usd: number;
  created_at: string;
}

interface UsageLedgerSummaryData {
  totalRuns: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedUsd: number;
}

const COMMAND_HELPER_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  badge: string;
  noteText: string;
}> = [
  {
    id: 'default',
    label: 'Default (3 Concepts)',
    badge: 'Mode: Standard',
    noteText:
      'Adapt this fast cut style and contrast lighting for my next solo gym B-roll shoot',
  },
  {
    id: 'hook',
    label: 'hook (5 Hooks + Template)',
    badge: 'Mode: Hook',
    noteText: 'hook: extract 5 silent kinetic hooks for my solo filmmaking reels',
  },
  {
    id: 'lighting',
    label: 'lighting (Look & Gear)',
    badge: 'Mode: Lighting',
    noteText: 'lighting: break down this 45-degree tube key light and contrast ratio for my FX3',
  },
  {
    id: 'board',
    label: 'board (Auto 3-Zone Board)',
    badge: 'Mode: Auto-Board',
    noteText: 'board: build a 3-zone strategy board for this tactile progression setup',
  },
];

export const InstagramDmBotSimulatorCard: React.FC<InstagramDmBotSimulatorCardProps> = ({
  onOpenDmInbox,
}) => {
  const [simTab, setSimTab] = useState<'reel_dm' | 'pair' | 'ledger'>('reel_dm');
  const [pairingCodeInput, setPairingCodeInput] = useState('');
  const [mockIgsid, setMockIgsid] = useState('mock_igsid_creator_01');

  const [sampleReelUrl, setSampleReelUrl] = useState(
    'https://www.instagram.com/reel/C8_SOLO_CINEMATIC_01/'
  );
  const [sampleCaption, setSampleCaption] = useState(
    'Solo night gym filmmaking setup: single tube light at 45 degrees + negative fill, fast 1.2s whip-pan transitions into slow-motion hero frame.'
  );
  const [senderNote, setSenderNote] = useState(
    'Adapt this fast cut style and contrast lighting for my next solo gym B-roll shoot'
  );
  const [uploadedVideoName, setUploadedVideoName] = useState<string | null>(null);
  const [uploadedVideoBase64, setUploadedVideoBase64] = useState<string | null>(null);
  const [uploadedVideoMime, setUploadedVideoMime] = useState<string>('video/mp4');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isSimulating, setIsSimulating] = useState(false);
  const [simResult, setSimResult] = useState<{
    mode: 'pair' | 'reel_dm';
    ok: boolean;
    message: string;
    outboundReplyPreview: string;
    outboundReplyBytes: number;
    createdItemId?: string | null;
    conceptTitles?: string[];
    commandMode?: string;
  } | null>(null);

  // Usage Ledger state (Part 6)
  const [ledgerEntries, setLedgerEntries] = useState<UsageLedgerRowItem[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<UsageLedgerSummaryData | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const fetchUsageLedger = useCallback(async () => {
    setLoadingLedger(true);
    try {
      const res = await aiFetch('/api/admin/instagram/usage-ledger?limit=25');
      if (res.ok) {
        const data = (await res.json()) as {
          entries?: UsageLedgerRowItem[];
          summary?: UsageLedgerSummaryData;
        };
        setLedgerEntries(Array.isArray(data.entries) ? data.entries : []);
        setLedgerSummary(data.summary || null);
      }
    } catch {
      // ignore
    } finally {
      setLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    if (simTab === 'ledger') {
      void fetchUsageLedger();
    }
  }, [simTab, fetchUsageLedger]);

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 12 * 1024 * 1024) {
      setSimResult({
        mode: 'reel_dm',
        ok: false,
        message: 'Video clip exceeds the 12 MB ceiling. Choose a clip <= 12 MB.',
        outboundReplyPreview: '',
        outboundReplyBytes: 0,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const resultStr = typeof reader.result === 'string' ? reader.result : '';
      const base64Clean = resultStr.replace(/^data:[^;]+;base64,/i, '');
      setUploadedVideoName(`${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`);
      setUploadedVideoBase64(base64Clean);
      setUploadedVideoMime(file.type || 'video/mp4');
    };
    reader.readAsDataURL(file);
  };

  const handleSimulatePairing = async () => {
    if (!pairingCodeInput.trim()) return;
    setIsSimulating(true);
    setSimResult(null);
    try {
      const res = await aiFetch('/api/admin/instagram/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'pair',
          code: pairingCodeInput.trim(),
          mockIgsid: mockIgsid.trim() || 'mock_igsid_creator_01',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pairingSuccess?: boolean;
        reason?: string | null;
        outboundReplyPreview?: string;
        outboundReplyBytes?: number;
        error?: string;
      };

      setSimResult({
        mode: 'pair',
        ok: Boolean(data.pairingSuccess),
        message: data.pairingSuccess
          ? `Successfully paired ${mockIgsid} to your YouTuMax account.`
          : `Pairing rejected (${data.reason || data.error || 'invalid code'}).`,
        outboundReplyPreview: data.outboundReplyPreview || '',
        outboundReplyBytes: data.outboundReplyBytes || 0,
      });
    } catch (err) {
      setSimResult({
        mode: 'pair',
        ok: false,
        message: err instanceof Error ? err.message : 'Simulation failed.',
        outboundReplyPreview: '',
        outboundReplyBytes: 0,
      });
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSimulateReelDm = async () => {
    setIsSimulating(true);
    setSimResult(null);
    try {
      const res = await aiFetch('/api/admin/instagram/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'reel_dm',
          mockIgsid: mockIgsid.trim() || 'mock_igsid_creator_01',
          sourceUrl: sampleReelUrl.trim(),
          caption: sampleCaption.trim(),
          senderNote: senderNote.trim(),
          ...(uploadedVideoBase64
            ? {
                videoBase64: uploadedVideoBase64,
                mimeType: uploadedVideoMime,
              }
            : {}),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        item?: {
          id: string;
          status: string;
          command_mode?: string;
          tailored_concepts_json?: Array<{ title: string }>;
        } | null;
        outboundReplyPreview?: string;
        outboundReplyBytes?: number;
        error?: string;
      };

      if (!res.ok || !data.item) {
        setSimResult({
          mode: 'reel_dm',
          ok: false,
          message: data.error || 'Could not simulate incoming Reel DM.',
          outboundReplyPreview: data.outboundReplyPreview || '',
          outboundReplyBytes: data.outboundReplyBytes || 0,
        });
        return;
      }

      const titles = (data.item.tailored_concepts_json || []).map((c) => c.title);
      const cmdMode = data.item.command_mode || 'default';
      setSimResult({
        mode: 'reel_dm',
        ok: true,
        message:
          cmdMode === 'hook'
            ? 'Mode: Hook · Generated 5 adapted hooks + [BRACKETED] template in DM Inbox.'
            : cmdMode === 'lighting'
              ? 'Mode: Lighting · Generated look & solo gear breakdown + 3 concepts in DM Inbox.'
              : cmdMode === 'board'
                ? 'Mode: Auto-Board · Created 3-Zone Strategy Board + 3 concepts in DM Inbox.'
                : 'Generated 3 brand-tailored concepts and saved to your DM Inbox.',
        outboundReplyPreview: data.outboundReplyPreview || '',
        outboundReplyBytes: data.outboundReplyBytes || 0,
        createdItemId: data.item.id,
        conceptTitles: titles,
        commandMode: cmdMode,
      });
    } catch (err) {
      setSimResult({
        mode: 'reel_dm',
        ok: false,
        message: err instanceof Error ? err.message : 'Simulation failed.',
        outboundReplyPreview: '',
        outboundReplyBytes: 0,
      });
    } finally {
      setIsSimulating(false);
    }
  };

  return (
    <div
      data-testid="instagram-dm-bot-simulator-card"
      className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D6A662]">
              Developer Mode · End-to-End Tester &amp; Diagnostics
            </span>
          </div>
          <h4 className="text-xs sm:text-sm font-semibold text-zinc-100 mt-0.5">
            Instagram DM Bot Simulator (&ldquo;Send to @YouTuMax&rdquo;)
          </h4>
        </div>

        <div className="inline-flex items-center gap-1 bg-[#121417] border border-white/[0.08] rounded-lg p-1 self-start flex-wrap">
          <button
            type="button"
            onClick={() => setSimTab('reel_dm')}
            data-testid="ig-sim-tab-reel-dm"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'reel_dm'
                ? 'bg-[#D6A662] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Simulate Incoming Reel DM
          </button>
          <button
            type="button"
            onClick={() => setSimTab('pair')}
            data-testid="ig-sim-tab-pair"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'pair'
                ? 'bg-[#D6A662] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Simulate Pairing DM
          </button>
          <button
            type="button"
            onClick={() => setSimTab('ledger')}
            data-testid="ig-sim-tab-ledger"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'ledger'
                ? 'bg-[#D6A662] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Usage Ledger
          </button>
        </div>
      </div>

      {simTab === 'pair' ? (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">
            Click <strong className="text-zinc-200">Generate Code</strong> inside{' '}
            <strong className="text-zinc-200">Vault &amp; Docs &rarr; DM Inbox</strong>, paste the
            4-digit code below, and simulate messaging that code to @youtumaxapp.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                4-Digit Pairing Code
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pairingCodeInput}
                onChange={(e) => setPairingCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4829"
                data-testid="ig-sim-pairing-code-input"
                className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">Mock Sender IGSID</span>
              <input
                type="text"
                value={mockIgsid}
                onChange={(e) => setMockIgsid(e.target.value)}
                placeholder="mock_igsid_creator_01"
                data-testid="ig-sim-mock-igsid-input"
                className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSimulatePairing}
              disabled={isSimulating || !pairingCodeInput.trim()}
              data-testid="ig-sim-run-pairing-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSimulating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              Simulate Pairing DM
            </button>
          </div>
        </div>
      ) : simTab === 'ledger' ? (
        <div className="space-y-3" data-testid="ig-sim-usage-ledger-panel">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-zinc-400">
              Silent <span className="font-mono text-zinc-200">usage_ledger</span> tracking token
              counts and unit economics across DM analysis, Taste DNA distillation, and Cross-Reel
              Synthesis.
            </p>
            <button
              type="button"
              onClick={fetchUsageLedger}
              disabled={loadingLedger}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#121417] border border-white/[0.08] text-xs text-zinc-300 hover:text-zinc-100 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLedger ? 'animate-spin text-[#D6A662]' : ''}`} />
              Refresh
            </button>
          </div>

          {ledgerSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Total Runs
                </div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalRuns}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Input Tokens
                </div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalInputTokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Output Tokens
                </div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalOutputTokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Estimated USD
                </div>
                <div className="text-sm font-mono font-semibold text-[#D6A662] mt-0.5">
                  ${ledgerSummary.totalEstimatedUsd.toFixed(5)}
                </div>
              </div>
            </div>
          )}

          {ledgerEntries.length === 0 ? (
            <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-6 text-center text-xs text-zinc-400">
              No Usage Ledger rows recorded yet. Run a simulated Reel DM or synthesis to log token
              usage.
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#121417] border border-white/[0.08] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="py-2 px-3">Workflow</th>
                    <th className="py-2 px-3">Model</th>
                    <th className="py-2 px-3 text-right">In Tok</th>
                    <th className="py-2 px-3 text-right">Out Tok</th>
                    <th className="py-2 px-3 text-right">Est. USD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] text-zinc-300">
                  {ledgerEntries.slice(0, 12).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3 text-zinc-200">{row.workflow_type}</td>
                      <td className="py-2 px-3 text-zinc-400">{row.model_id}</td>
                      <td className="py-2 px-3 text-right">{row.input_tokens.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right">{row.output_tokens.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right text-[#D6A662]">
                        ${Number(row.estimated_usd).toFixed(5)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">
                Sample Reel URL (or leave default)
              </span>
              <input
                type="text"
                value={sampleReelUrl}
                onChange={(e) => setSampleReelUrl(e.target.value)}
                data-testid="ig-sim-reel-url-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-medium text-zinc-300 block">
                Optional Local Video Clip (&le; 12 MB .mp4 / .mov)
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                className="hidden"
                onChange={handleVideoFileChange}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="ig-sim-upload-video-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#121417] hover:bg-white/[0.06] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#D6A662]" />
                  {uploadedVideoName ? 'Change Clip' : 'Upload .mp4 / .mov'}
                </button>
                {uploadedVideoName && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedVideoName(null);
                      setUploadedVideoBase64(null);
                    }}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200 truncate max-w-[180px] cursor-pointer"
                  >
                    {uploadedVideoName} &times;
                  </button>
                )}
              </div>
            </div>
          </div>

          <label className="space-y-1 block">
            <span className="text-[11px] font-medium text-zinc-300">
              Reference Reel Caption / Visual Context
            </span>
            <input
              type="text"
              value={sampleCaption}
              onChange={(e) => setSampleCaption(e.target.value)}
              data-testid="ig-sim-caption-input"
              className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
            />
          </label>

          {/* Part 1 — 1-Click DM Note Micro-Command Helper Pills */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-zinc-300">
                Creator Sender Note (Optional DM Micro-Command)
              </span>
              <div
                data-testid="ig-sim-command-helper-pills"
                className="flex items-center gap-1.5 flex-wrap"
              >
                {COMMAND_HELPER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSenderNote(preset.noteText)}
                    data-testid={`ig-sim-cmd-pill-${preset.id}`}
                    className="px-2 py-0.5 rounded bg-[#121417] hover:bg-white/[0.08] border border-white/[0.1] text-[10px] font-mono text-zinc-200 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              value={senderNote}
              onChange={(e) => setSenderNote(e.target.value)}
              placeholder="Adapt this fast cut style for a solo gym B-roll shoot (or prefix with hook: / lighting: / board:)"
              data-testid="ig-sim-sender-note-input"
              className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#D6A662]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSimulateReelDm}
              disabled={isSimulating}
              data-testid="ig-sim-run-reel-dm-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSimulating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isSimulating ? 'Analyzing & Synthesizing…' : 'Simulate Reel DM'}
            </button>
          </div>
        </div>
      )}

      {/* Simulation Result & Live Outbound DM Reply Preview */}
      {simResult && (
        <div
          data-testid="ig-sim-result-box"
          className="bg-[#121417] border border-white/[0.1] rounded-xl p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <span
                className={`w-2 h-2 rounded-full ${
                  simResult.ok ? 'bg-[#D6A662]' : 'bg-zinc-500'
                }`}
              />
              <span>{simResult.message}</span>
            </div>

            {simResult.outboundReplyPreview && (
              <span
                data-testid="ig-sim-byte-count"
                className="font-mono text-[11px] text-[#D6A662]"
              >
                {simResult.outboundReplyBytes} / 1000 UTF-8 bytes
              </span>
            )}
          </div>

          {simResult.outboundReplyPreview && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Outbound Instagram DM Reply Preview
              </div>
              <pre
                data-testid="ig-sim-reply-preview"
                className="bg-[#0B0C0E] border border-white/[0.08] rounded-lg p-3 text-xs font-mono text-zinc-200 whitespace-pre-wrap leading-relaxed"
              >
                {simResult.outboundReplyPreview}
              </pre>
            </div>
          )}

          {simResult.mode === 'reel_dm' && simResult.ok && onOpenDmInbox && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onOpenDmInbox}
                data-testid="ig-sim-open-vault-dm-inbox-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer"
              >
                Open in Vault &rarr; DM Inbox
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

