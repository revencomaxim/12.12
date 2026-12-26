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
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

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

export interface LiveWebhookReceiptItem {
  id: string;
  receivedAt: string;
  method: 'GET' | 'POST';
  path: string;
  signatureStatus: 'valid' | 'invalid' | 'missing' | 'unconfigured' | 'not_applicable';
  matchedSecretEnv?: string | null;
  object: string | null;
  eventCount: number;
  senderIdMasked: string | null;
  extractedCode: string | null;
  actionOutcome:
    | 'VERIFIED_CHALLENGE'
    | 'PAIRED_SUCCESS'
    | 'CODE_NOT_FOUND_OR_EXPIRED'
    | 'REEL_INGESTED'
    | 'IGNORED_ECHO'
    | 'SIGNATURE_FAILED'
    | 'UNPAIRED_SENDER'
    | 'NO_ACTIONABLE_EVENT';
  dbWriteStatus?: string | null;
  replyStatus: string;
  detail: string | null;
}

export interface MaskedSecretStatusItem {
  envName: string;
  configured: boolean;
  maskedTail: string | null;
}

export interface SupabaseTableCheckItem {
  name: string;
  exists: boolean;
  error?: string;
}

export interface SupabaseTableCheckSummary {
  ok: boolean;
  serviceRoleConfigured: boolean;
  tables: SupabaseTableCheckItem[];
}

export interface LiveWebhookDiagnosticsPayload {
  webhookUrl?: string;
  callbackUrl: string;
  webhookPath: string;
  secrets?: MaskedSecretStatusItem[];
  pairingStoreMode?: 'supabase_service_role' | 'cloud_sql' | 'ram_fallback';
  supabaseTableCheck?: SupabaseTableCheckSummary;
  config: {
    hasVerifyToken: boolean;
    hasAppSecret: boolean;
    hasAccessToken: boolean;
    hasServiceRoleDb: boolean;
    webhookPath: string;
    botHandle?: string;
    tokenApiMode?: string;
  };
  recentReceipts?: LiveWebhookReceiptItem[];
  receipts: LiveWebhookReceiptItem[];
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
  useRequireNamespace('workspace');
  const { t } = useLanguage();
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
  const [liveDiagnostics, setLiveDiagnostics] = useState<LiveWebhookDiagnosticsPayload | null>(
    null
  );
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [loadingWebhookLogs, setLoadingWebhookLogs] = useState(false);
  const [isSyncingDoppler, setIsSyncingDoppler] = useState(false);
  const [dopplerSyncNotice, setDopplerSyncNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSimulatingPairInDiag, setIsSimulatingPairInDiag] = useState(false);
  const [diagSimNotice, setDiagSimNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const webhookCallbackUrl =
    liveDiagnostics?.webhookUrl ||
    liveDiagnostics?.callbackUrl ||
    (typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/instagram`
      : 'https://revencofilms.ai.studio/api/webhooks/instagram');

  const loadWebhookLogs = useCallback(async () => {
    if (!canAttemptAdminFetch) {
      setWebhookLogs([]);
      setLiveDiagnostics(null);
      setDiagnosticsError(null);
      return;
    }
    setLoadingWebhookLogs(true);
    try {
      const bust = Date.now();
      const [diagRes, logsRes] = await Promise.all([
        aiFetch(`/api/instagram/dm/webhook-diagnostics?limit=20&t=${bust}`, {
          cache: 'no-store',
        }).catch((err) => err as Error),
        aiFetch(`/api/admin/instagram/webhook-logs?limit=10&t=${bust}`, {
          cache: 'no-store',
        }).catch(() => null),
      ]);

      if (diagRes instanceof Error) {
        setDiagnosticsError(
          `Could not reach /api/instagram/dm/webhook-diagnostics (${diagRes.message || 'network error'}).`
        );
      } else if (diagRes.ok) {
        const diagData = (await diagRes.json().catch(() => null)) as
          | LiveWebhookDiagnosticsPayload
          | null;
        if (diagData && typeof diagData === 'object') {
          setLiveDiagnostics(diagData);
          setDiagnosticsError(null);
        } else {
          setDiagnosticsError('Diagnostics returned an unreadable response payload.');
        }
      } else {
        const errPayload = (await diagRes.json().catch(() => ({}))) as { error?: string };
        setDiagnosticsError(
          `HTTP ${diagRes.status} from /api/instagram/dm/webhook-diagnostics: ${
            errPayload.error || diagRes.statusText || 'Access denied or server error'
          }`
        );
      }

      if (logsRes && logsRes.ok) {
        const data = (await logsRes.json().catch(() => ({}))) as {
          logs?: WebhookActivityLogItem[];
        };
        setWebhookLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch (err) {
      setDiagnosticsError(
        err instanceof Error ? err.message : 'Unable to load webhook diagnostics.'
      );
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
        // Always load Live Webhook Diagnostics independently so 401/403/500 errors render visibly inline
        void loadWebhookLogs();
        const adminRes = await aiFetch('/api/admin/instagram/config', { cache: 'no-store' });
        if (adminRes.status === 401 || adminRes.status === 403) {
          setServerDeniedAdmin(true);
          setMaskedMeta(null);
          setAccessToken('');
          setAppSecret('');
          setWebhookVerifyToken('');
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
        }
      } else {
        setServerDeniedAdmin(false);
        setMaskedMeta(null);
        setAccessToken('');
        setAppSecret('');
        setWebhookVerifyToken('');
        setWebhookLogs([]);
        setLiveDiagnostics(null);
        setDiagnosticsError(null);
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
    if (!canAttemptAdminFetch) return;
    try {
      await navigator.clipboard.writeText(webhookCallbackUrl);
      setCopiedWebhookUrl(true);
      window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSyncMetaEnvFromDoppler = async () => {
    if (!canAttemptAdminFetch) return;
    setIsSyncingDoppler(true);
    setDopplerSyncNotice(null);
    try {
      const res = await aiFetch('/api/instagram/dm/sync-env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        updatedKeys?: string[];
        checkedKeys?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setDopplerSyncNotice({
          kind: 'error',
          text: data.error || `Doppler sync failed (HTTP ${res.status}).`,
        });
      } else {
        const count = Array.isArray(data.updatedKeys) ? data.updatedKeys.length : 0;
        setDopplerSyncNotice({
          kind: 'success',
          text:
            count > 0
              ? `Synced ${count} Meta env key${count === 1 ? '' : 's'} from Doppler (${data.updatedKeys!.join(', ')}).`
              : `Checked ${data.checkedKeys ?? 0} Meta env keys in Doppler — already up to date.`,
        });
        await loadWebhookLogs();
      }
    } catch (err) {
      setDopplerSyncNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync Meta env from Doppler.',
      });
    } finally {
      setIsSyncingDoppler(false);
    }
  };

  const handleSimulatePairingCodeDmFromDiagnostics = async () => {
    if (!canAttemptAdminFetch) return;
    setIsSimulatingPairInDiag(true);
    setDiagSimNotice(null);
    try {
      const codeRes = await aiFetch('/api/instagram/pairing-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const codeData = (await codeRes.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
      };
      if (!codeRes.ok || !codeData.code) {
        setDiagSimNotice({
          kind: 'error',
          text: codeData.error || `Could not generate pairing code (HTTP ${codeRes.status}).`,
        });
        return;
      }

      const simRes = await aiFetch('/api/admin/instagram/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'pair',
          code: codeData.code,
          mockIgsid: 'igsid_diag_sim_9001',
        }),
      });
      const simData = (await simRes.json().catch(() => ({}))) as {
        mode?: string;
        pairingSuccess?: boolean;
        simulated?: boolean;
        reason?: string | null;
        linkedUserId?: string | null;
        action?: { pairingSuccess?: boolean; reason?: string };
        error?: string;
      };
      if (!simRes.ok) {
        setDiagSimNotice({
          kind: 'error',
          text: simData.error || `Pairing DM simulation failed (HTTP ${simRes.status}).`,
        });
        return;
      }

      const pairedOk = Boolean(simData.pairingSuccess ?? simData.action?.pairingSuccess);
      const failureReason = simData.reason || simData.action?.reason || simData.error || null;
      setDiagSimNotice({
        kind: pairedOk ? 'success' : 'error',
        text: pairedOk
          ? `Pairing confirmed — simulated DM for code #${codeData.code} linked successfully (PAIRED_SUCCESS).`
          : `Simulated DM for code #${codeData.code} did not pair${
              failureReason ? ` (${failureReason})` : ''
            }.`,
      });
      await Promise.all([loadWebhookLogs(), loadConfig()]);
    } catch (err) {
      setDiagSimNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to simulate pairing code DM.',
      });
    } finally {
      setIsSimulatingPairInDiag(false);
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
        detectedPrefix?: string;
        tokenSource?: string;
        tokenMasked?: string;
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
        const diagBits = [
          data.apiBaseUrl ? data.apiBaseUrl.replace(/^https?:\/\//, '') : null,
          data.tokenSource ? `source: ${data.tokenSource}` : null,
          data.tokenMasked ? `token: ${data.tokenMasked}` : null,
        ].filter(Boolean);
        setNotice({
          kind: 'error',
          text: `${data.error || 'Instagram API connection test failed.'}${
            diagBits.length ? ` (${diagBits.join(' · ')})` : ''
          }`,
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
    const cleaned = accessToken
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .replace(/^bearer\s+/i, '')
      .trim();
    if (cleaned.startsWith('EAA')) {
      return `Unified Login · graph.facebook.com/v27.0/${igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID}`;
    }
    if (cleaned.startsWith('IGAA') || cleaned.startsWith('IGQ')) {
      return 'Instagram Login · graph.instagram.com/v21.0';
    }
    if (maskedMeta?.tokenApiMode === 'unified_login') {
      return `Unified Login · graph.facebook.com/v27.0/${igAccountId.trim() || DEFAULT_IG_ACCOUNT_ID}`;
    }
    if (maskedMeta?.tokenApiMode === 'instagram_login') {
      return 'Instagram Login · graph.instagram.com/v21.0';
    }
    return 'Auto-routes EAA... -> graph.facebook.com/v27.0 or IGAA.../IGQ... -> graph.instagram.com/v21.0';
  })();

  return (
    <section
      data-testid="settings-instagram-dm-bot-panel"
      className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">{t('workspace:dmBotSettings.integrationsInstagramDmBot')}</span>
            <span
              data-testid="ig-bot-connection-status-pill"
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#121417] border border-white/[0.08] text-[11px] font-medium text-zinc-200"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  userPairedStatus?.paired || (showAdminCredentials && maskedMeta?.isReadyForWebhook)
                    ? 'bg-[#38bdf8]'
                    : 'bg-zinc-500'
                }`}
              />
              {userPairedStatus?.paired
                ? t('workspace:auto.accountPaired', { v1: userPairedStatus.igUsernameHint ? ` (@${userPairedStatus.igUsernameHint})` : '' })
                : showAdminCredentials && maskedMeta?.isReadyForWebhook
                  ? t('workspace:auto.botReady', { v1: botHandle })
                  : t('workspace:auto.sendTo', { v1: botHandle })}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-zinc-100">{t('workspace:dmBotSettings.ldquoSendTo')}{botHandle}{t('workspace:dmBotSettings.rdquoOfficialInstagramMessagingApi')}</h3>
          <p className="text-xs text-zinc-400">{t('workspace:dmBotSettings.forwardAnyPublicReelVia')}{botHandle}{' '}{t('workspace:dmBotSettings.toAutomaticallyExtractVisualMechanics')}</p>
        </div>

        {onOpenDmInbox && (
          <button
            type="button"
            onClick={onOpenDmInbox}
            data-testid="settings-open-dm-inbox-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121417] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#38bdf8] shrink-0 cursor-pointer"
          >{t('workspace:dmBotSettings.openDmInboxRarr')}</button>
        )}
      </div>

      {/* Admin-Only Live Webhook Diagnostics Card — immediately visible below summary header */}
      {canAttemptAdminFetch && (
        <div
          data-testid="ig-bot-webhook-logs-card"
          className="bg-[#121417] border border-white/[0.08] rounded-xl p-3.5 sm:p-4 space-y-3"
        >
          <div
            data-testid="ig-bot-live-webhook-diagnostics-card"
            className="flex items-start justify-between gap-2 flex-wrap"
          >
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#38bdf8]">{t('workspace:dmBotSettings.liveWebhookDiagnosticsRecentWebhook')}</span>
              <p className="text-[11px] text-zinc-400 mt-0.5">{t('workspace:dmBotSettings.realTimeGetHandshakeAmp')}{' '}
                <span className="font-mono text-zinc-200">
                  {liveDiagnostics?.webhookPath || '/api/webhooks/instagram'}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => void handleSyncMetaEnvFromDoppler()}
                disabled={isSyncingDoppler}
                data-testid="ig-bot-sync-doppler-env-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
              >
                {isSyncingDoppler ? (
                  <Loader2 className="w-3 h-3 animate-spin text-[#38bdf8]" />
                ) : (
                  <KeyRound className="w-3 h-3 text-[#38bdf8]" />
                )}{t('workspace:dmBotSettings.syncMetaEnvFromDoppler')}</button>
              <button
                type="button"
                onClick={() => void handleSimulatePairingCodeDmFromDiagnostics()}
                disabled={isSimulatingPairInDiag}
                data-testid="ig-bot-diag-simulate-pair-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-[#38bdf8]/30 text-[11px] font-semibold text-[#38bdf8] cursor-pointer disabled:opacity-50"
              >
                {isSimulatingPairInDiag ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-3 h-3" />
                )}{t('workspace:dmBotSettings.simulatePairingCodeDm')}</button>
              <button
                type="button"
                onClick={() => void loadWebhookLogs()}
                disabled={loadingWebhookLogs}
                data-testid="ig-bot-refresh-webhook-logs-btn"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.08] text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${loadingWebhookLogs ? 'animate-spin text-[#38bdf8]' : 'text-[#38bdf8]'}`}
                />{t('workspace:dmBotSettings.refresh')}</button>
            </div>
          </div>

          {/* Exact Live Callback URL */}
          <div className="flex items-center gap-2">
            <code
              data-testid="ig-bot-diag-callback-url"
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] font-mono text-[11px] text-zinc-200 truncate"
            >
              {webhookCallbackUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyWebhookUrl}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-200 shrink-0 cursor-pointer"
            >
              {copiedWebhookUrl ? (
                <>
                  <Check className="w-3 h-3 text-[#38bdf8]" />{t('workspace:dmBotSettings.copied')}</>
              ) : (
                <>
                  <Copy className="w-3 h-3" />{t('workspace:dmBotSettings.copyUrl')}</>
              )}
            </button>
          </div>

          {/* Inline Error Alert (never hide silently on 401/403/500) */}
          {diagnosticsError && (
            <div
              role="alert"
              data-testid="ig-bot-diagnostics-error"
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-200"
            >
              <span className="font-mono break-all">{diagnosticsError}</span>
              <button
                type="button"
                onClick={() => void loadWebhookLogs()}
                className="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-[10px] font-semibold text-rose-100 shrink-0 cursor-pointer"
              >{t('workspace:dmBotSettings.retry')}</button>
            </div>
          )}

          {dopplerSyncNotice && (
            <div
              role="status"
              data-testid="ig-bot-doppler-sync-notice"
              className={`px-3 py-2 rounded-lg border text-[11px] ${
                dopplerSyncNotice.kind === 'success'
                  ? 'bg-[#0B0C0E] border-[#38bdf8]/30 text-zinc-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              {dopplerSyncNotice.text}
            </div>
          )}

          {diagSimNotice && (
            <div
              role="status"
              data-testid="ig-bot-diag-sim-notice"
              className={`px-3 py-2 rounded-lg border text-[11px] flex items-center gap-2 ${
                diagSimNotice.kind === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
              }`}
            >
              {diagSimNotice.kind === 'success' && (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span>{diagSimNotice.text}</span>
            </div>
          )}

          {/* Readiness Booleans + Pairing Store Mode */}
          <div
            data-testid="ig-bot-diagnostics-readiness-row"
            className="flex flex-wrap gap-2 text-[11px]"
          >
            {[
              {
                label: 'Verify Token',
                ok: liveDiagnostics?.config.hasVerifyToken ?? Boolean(maskedMeta?.hasWebhookVerifyToken),
                value:
                  (liveDiagnostics?.config.hasVerifyToken ?? Boolean(maskedMeta?.hasWebhookVerifyToken))
                    ? 'OK'
                    : 'MISSING',
              },
              {
                label: 'App Secret',
                ok: liveDiagnostics?.config.hasAppSecret ?? Boolean(maskedMeta?.hasAppSecret),
                value:
                  (liveDiagnostics?.config.hasAppSecret ?? Boolean(maskedMeta?.hasAppSecret))
                    ? 'OK'
                    : 'MISSING',
              },
              {
                label: 'Access Token',
                ok: liveDiagnostics?.config.hasAccessToken ?? Boolean(maskedMeta?.hasAccessToken),
                value:
                  (liveDiagnostics?.config.hasAccessToken ?? Boolean(maskedMeta?.hasAccessToken))
                    ? 'OK'
                    : 'MISSING',
              },
              {
                label: 'Service Role DB',
                ok: liveDiagnostics?.config.hasServiceRoleDb ?? false,
                value: liveDiagnostics?.config.hasServiceRoleDb ? 'OK' : 'MISSING',
              },
              {
                label: 'Store Mode',
                ok: liveDiagnostics?.pairingStoreMode === 'supabase_service_role',
                value: liveDiagnostics?.pairingStoreMode || 'checking…',
              },
            ].map((flag) => (
              <div
                key={flag.label}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06]"
              >
                <span className="text-zinc-400 whitespace-nowrap">{flag.label}</span>
                <span
                  className={`font-mono text-[10px] font-semibold whitespace-nowrap ${
                    flag.ok ? 'text-[#38bdf8]' : 'text-zinc-400'
                  }`}
                >
                  {flag.value}
                </span>
              </div>
            ))}
          </div>

          {/* Masked Secret Tails (ONLY ****XXXX, zero raw secrets) */}
          {(liveDiagnostics?.secrets?.length ?? 0) > 0 && (
            <div
              data-testid="ig-bot-diagnostics-secrets-grid"
              className="rounded-lg bg-[#0B0C0E] border border-white/[0.06] p-2.5 space-y-1.5"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.loadedMetaDopplerEnvAliases')}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 font-mono text-[10px]">
                {(liveDiagnostics?.secrets || []).map((item) => (
                  <div
                    key={item.envName}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#121417] border border-white/[0.05]"
                  >
                    <span className="text-zinc-400 truncate">{item.envName}</span>
                    <span
                      className={
                        item.configured ? 'text-[#38bdf8] shrink-0' : 'text-zinc-600 shrink-0'
                      }
                    >
                      {item.configured ? item.maskedTail || '****' : 'NOT SET'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Supabase Service Role Table Health Probe */}
          {liveDiagnostics?.supabaseTableCheck && (
            <div
              data-testid="ig-bot-diagnostics-supabase-health"
              className="rounded-lg bg-[#0B0C0E] border border-white/[0.06] p-2.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.supabaseServiceRoleTableHealth')}</span>
                <span
                  className={`font-mono text-[10px] font-semibold ${
                    liveDiagnostics.supabaseTableCheck.ok ? 'text-[#38bdf8]' : 'text-rose-400'
                  }`}
                >
                  {liveDiagnostics.supabaseTableCheck.ok
                    ? `ALL ${liveDiagnostics.supabaseTableCheck.tables.length} TABLES READY`
                    : liveDiagnostics.supabaseTableCheck.serviceRoleConfigured
                      ? 'TABLE SCHEMA ISSUE DETECTED'
                      : 'SERVICE ROLE ENV MISSING'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[10px]">
                {liveDiagnostics.supabaseTableCheck.tables.map((tbl) => (
                  <div
                    key={tbl.name}
                    className="px-2 py-1 rounded bg-[#121417] border border-white/[0.05] space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300 truncate">{tbl.name}</span>
                      <span className={tbl.exists ? 'text-[#38bdf8]' : 'text-rose-400'}>
                        {tbl.exists ? 'OK' : 'MISSING'}
                      </span>
                    </div>
                    {!tbl.exists && tbl.error && (
                      <div className="text-[9px] text-rose-300/80 break-all">{tbl.error}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Last 20 Webhook Receipts */}
          {((liveDiagnostics?.recentReceipts ?? liveDiagnostics?.receipts)?.length ?? 0) > 0 ? (
            <div className="overflow-x-auto rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.time')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.reqObj')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.signatureSecret')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.senderCode')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.outcome')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.dbReplyDetail')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono text-[10px] text-zinc-300">
                  {(liveDiagnostics?.recentReceipts || liveDiagnostics?.receipts || [])
                    .slice(0, 20)
                    .map((rcpt) => (
                      <tr key={rcpt.id} data-testid="ig-bot-webhook-log-row">
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-zinc-400">
                          {new Date(rcpt.receivedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className="text-zinc-200">{rcpt.method}</span>
                          {rcpt.object && (
                            <span className="ml-1 text-zinc-500">({rcpt.object})</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span
                            className={
                              rcpt.signatureStatus === 'valid'
                                ? 'text-[#38bdf8]'
                                : rcpt.signatureStatus === 'not_applicable'
                                  ? 'text-zinc-400'
                                  : 'text-rose-400'
                            }
                          >
                            {rcpt.signatureStatus.toUpperCase()}
                          </span>
                          {rcpt.matchedSecretEnv && (
                            <span className="ml-1 text-zinc-500">({rcpt.matchedSecretEnv})</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className="text-zinc-400">{rcpt.senderIdMasked || '—'}</span>
                          {rcpt.extractedCode && (
                            <span className="ml-1.5 text-[#38bdf8]">#{rcpt.extractedCode}</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span
                            className={
                              rcpt.actionOutcome === 'PAIRED_SUCCESS' ||
                              rcpt.actionOutcome === 'REEL_INGESTED' ||
                              rcpt.actionOutcome === 'VERIFIED_CHALLENGE'
                                ? 'text-[#38bdf8]'
                                : rcpt.actionOutcome === 'SIGNATURE_FAILED' ||
                                    rcpt.actionOutcome === 'CODE_NOT_FOUND_OR_EXPIRED'
                                  ? 'text-rose-400'
                                  : 'text-zinc-400'
                            }
                          >
                            {rcpt.actionOutcome}
                          </span>
                        </td>
                        <td
                          className="py-1.5 px-2.5 max-w-[260px] truncate text-zinc-400"
                          title={[rcpt.dbWriteStatus, rcpt.replyStatus, rcpt.detail]
                            .filter(Boolean)
                            .join(' · ')}
                        >
                          {rcpt.dbWriteStatus && (
                            <span
                              className={
                                rcpt.dbWriteStatus.includes('error')
                                  ? 'text-rose-400 mr-1'
                                  : 'text-zinc-300 mr-1'
                              }
                            >
                              [{rcpt.dbWriteStatus}]
                            </span>
                          )}
                          <span className="text-zinc-300">{rcpt.replyStatus}</span>
                          {rcpt.detail && <span className="ml-1 text-zinc-500">· {rcpt.detail}</span>}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : webhookLogs.length === 0 ? (
            <div
              data-testid="ig-bot-webhook-logs-empty"
              className="px-3 py-4 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-center text-[11px] text-zinc-500"
            >{t('workspace:dmBotSettings.noWebhookDeliveriesLoggedYet')}{botHandle}{t('workspace:dmBotSettings.clickSimulatePairingCodeDm')}</div>
          ) : (
            <div className="overflow-x-auto rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.time')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.http')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.signature')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.senderMatch')}</th>
                    <th className="py-1.5 px-2.5">{t('workspace:dmBotSettings.outboundReply')}</th>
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
                              ? 'text-[#38bdf8]'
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
                        <span className="text-zinc-400">{log.sender_igsid || '—'}</span>
                        {log.matched_code && (
                          <span className="ml-1.5 text-[#f7f8f8]">{t('workspace:dmBotSettings.code')}{' '}{log.matched_code}</span>
                        )}
                        {log.matched_reel_url && (
                          <span className="ml-1.5 text-zinc-200" title={log.matched_reel_url}>{t('workspace:dmBotSettings.reel')}</span>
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
                              ? 'text-[#38bdf8]'
                              : log.outbound_reply_status === 'failed'
                                ? 'text-zinc-200'
                                : 'text-zinc-500'
                          }
                        >
                          {log.outbound_reply_status}
                        </span>
                        {log.outbound_reply_error && (
                          <span className="ml-1 text-zinc-400">· {log.outbound_reply_error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Admin-Only Setup & Credentials Form */}
      {showAdminCredentials ? (
        <div
          data-testid="ig-bot-admin-credentials-form"
          className="space-y-4 pt-3 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.botInstagramHandleWithout')}</span>
              <input
                type="text"
                value={botHandle}
                onChange={(e) => setBotHandle(e.target.value.replace(/^@+/, ''))}
                placeholder={DEFAULT_BOT_HANDLE}
                data-testid="ig-bot-handle-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.instagramAccountIdNumericIg')}</span>
              <input
                type="text"
                value={igAccountId}
                onChange={(e) => setIgAccountId(e.target.value)}
                placeholder={DEFAULT_IG_ACCOUNT_ID}
                data-testid="ig-bot-account-id-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.instagramAccessTokenEaaUnified')}</span>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={t('workspace:dmBotSettings.eaaUnifiedLoginOrIgaa')}
                data-testid="ig-bot-access-token-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
              <span
                data-testid="ig-bot-token-routing-hint"
                className="block text-[10px] font-mono text-zinc-400 truncate"
              >
                {detectedTokenModeLabel}
              </span>
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.metaAppSecretXHub')}</span>
              <input
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder={t('workspace:dmBotSettings.metaAppSecret')}
                data-testid="ig-bot-app-secret-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.webhookVerifyTokenHubVerify')}</span>
                <button
                  type="button"
                  onClick={() => setWebhookVerifyToken(generateRandomVerifyToken())}
                  data-testid="ig-bot-generate-verify-token-btn"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#38bdf8] hover:underline cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" />{t('workspace:dmBotSettings.generateRandom')}</button>
              </div>
              <input
                type="text"
                value={webhookVerifyToken}
                onChange={(e) => setWebhookVerifyToken(e.target.value)}
                placeholder={DEFAULT_VERIFY_TOKEN_PLACEHOLDER}
                data-testid="ig-bot-verify-token-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.unifiedLoginConfigIdInstagram')}</span>
              <input
                type="text"
                value={loginConfigId}
                onChange={(e) => setLoginConfigId(e.target.value)}
                placeholder={DEFAULT_LOGIN_CONFIG_ID}
                data-testid="ig-bot-login-config-id-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 font-mono bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
          </div>

          {/* Ready-to-Copy Webhook Card */}
          <div
            data-testid="ig-bot-webhook-card"
            className="bg-[#121417] border border-white/[0.08] rounded-xl p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">{t('workspace:dmBotSettings.metaAppDashboardWebhookCallback')}</span>
              <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] font-mono text-[10px] text-[#38bdf8]">{t('workspace:dmBotSettings.requiredSubscriptionFieldMessages')}</span>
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
                    <Check className="w-3.5 h-3.5 text-[#38bdf8]" />{t('workspace:dmBotSettings.copied')}</>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />{t('workspace:dmBotSettings.copyUrl')}</>
                )}
              </button>
            </div>

            <p className="text-[11px] text-zinc-400 leading-relaxed">{t('workspace:dmBotSettings.noteMetaRequiresAPublic')}</p>
          </div>

          {notice && (
            <div
              role="status"
              data-testid="ig-bot-config-notice"
              className="px-3.5 py-2.5 rounded-lg bg-[#121417] border border-white/[0.12] text-xs text-zinc-200 flex items-center gap-2"
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  notice.kind === 'success' ? 'bg-[#38bdf8]' : 'bg-zinc-400'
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
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-[#38bdf8]" />
              )}{t('workspace:dmBotSettings.testInstagramApiConnection')}</button>

            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={isSaving}
              data-testid="ig-bot-save-config-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0C0E] text-xs font-semibold hover:bg-[#38bdf8] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}{t('workspace:dmBotSettings.saveConfiguration')}</button>
          </div>
        </div>
      ) : (
        <div
          data-testid="ig-bot-standard-user-pairing-hint"
          className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3 flex-wrap text-xs text-zinc-400"
        >
          <span>{t('workspace:dmBotSettings.connectYourInstagramAccountInside')}{' '}
            <strong className="text-zinc-200">{t('workspace:dmBotSettings.dmInbox')}</strong>{' '}{t('workspace:dmBotSettings.byClicking')}{' '}
            <strong className="text-zinc-200">{t('workspace:dmBotSettings.generateCode')}</strong>{t('workspace:dmBotSettings.andSendingYour4Digit')}<span className="text-zinc-200 font-medium">@{botHandle}</span>.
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
  useRequireNamespace('workspace');
  const { t } = useLanguage();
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
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">{t('workspace:dmBotSettings.developerModeEndToEnd')}</span>
          </div>
          <h4 className="text-xs sm:text-sm font-semibold text-zinc-100 mt-0.5">{t('workspace:dmBotSettings.instagramDmBotSimulatorLdquo')}</h4>
        </div>

        <div className="inline-flex items-center gap-1 bg-[#121417] border border-white/[0.08] rounded-lg p-1 self-start flex-wrap">
          <button
            type="button"
            onClick={() => setSimTab('reel_dm')}
            data-testid="ig-sim-tab-reel-dm"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'reel_dm'
                ? 'bg-[#38bdf8] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >{t('workspace:dmBotSettings.simulateIncomingReelDm')}</button>
          <button
            type="button"
            onClick={() => setSimTab('pair')}
            data-testid="ig-sim-tab-pair"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'pair'
                ? 'bg-[#38bdf8] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >{t('workspace:dmBotSettings.simulatePairingDm')}</button>
          <button
            type="button"
            onClick={() => setSimTab('ledger')}
            data-testid="ig-sim-tab-ledger"
            className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              simTab === 'ledger'
                ? 'bg-[#38bdf8] text-[#0B0C0E]'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >{t('workspace:dmBotSettings.usageLedger')}</button>
        </div>
      </div>

      {simTab === 'pair' ? (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">{t('workspace:dmBotSettings.click')}{' '}<strong className="text-zinc-200">{t('workspace:dmBotSettings.generateCode')}</strong>{' '}{t('workspace:dmBotSettings.inside')}{' '}
            <strong className="text-zinc-200">{t('workspace:dmBotSettings.dmInbox')}</strong>{t('workspace:dmBotSettings.pasteThe4DigitCode')}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.k4DigitPairingCode')}</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pairingCodeInput}
                onChange={(e) => setPairingCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4829"
                data-testid="ig-sim-pairing-code-input"
                className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.mockSenderIgsid')}</span>
              <input
                type="text"
                value={mockIgsid}
                onChange={(e) => setMockIgsid(e.target.value)}
                placeholder={t('workspace:dmBotSettings.mockIgsidCreator01')}
                data-testid="ig-sim-mock-igsid-input"
                className="w-full px-3 py-2 text-xs font-mono text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await aiFetch(`/api/instagram/status?t=${Date.now()}`, {
                    cache: 'no-store',
                  });
                  if (res.ok) {
                    const statusData = (await res.json()) as {
                      activePairingCode?: { code?: string } | null;
                    };
                    if (statusData.activePairingCode?.code) {
                      setPairingCodeInput(statusData.activePairingCode.code);
                    }
                  }
                } catch {
                  // ignore
                }
              }}
              data-testid="ig-sim-load-active-code-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#121417] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#38bdf8]" />{t('workspace:dmBotSettings.loadActiveCode')}</button>

            <button
              type="button"
              onClick={handleSimulatePairing}
              disabled={isSimulating || !pairingCodeInput.trim()}
              data-testid="ig-sim-run-pairing-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0C0E] text-xs font-semibold hover:bg-[#38bdf8] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSimulating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}{t('workspace:dmBotSettings.simulatePairingDm')}</button>
          </div>
        </div>
      ) : simTab === 'ledger' ? (
        <div className="space-y-3" data-testid="ig-sim-usage-ledger-panel">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-zinc-400">{t('workspace:dmBotSettings.silent')}<span className="font-mono text-zinc-200">{t('workspace:dmBotSettings.usageLedger2')}</span>{t('workspace:dmBotSettings.trackingTokenCountsAndUnit')}</p>
            <button
              type="button"
              onClick={fetchUsageLedger}
              disabled={loadingLedger}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#121417] border border-white/[0.08] text-xs text-zinc-300 hover:text-zinc-100 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLedger ? 'animate-spin text-[#38bdf8]' : ''}`} />{t('workspace:dmBotSettings.refresh')}</button>
          </div>

          {ledgerSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.totalRuns')}</div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalRuns}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.inputTokens')}</div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalInputTokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.outputTokens')}</div>
                <div className="text-sm font-mono font-semibold text-zinc-100 mt-0.5">
                  {ledgerSummary.totalOutputTokens.toLocaleString()}
                </div>
              </div>
              <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{t('workspace:dmBotSettings.estimatedUsd')}</div>
                <div className="text-sm font-mono font-semibold text-[#38bdf8] mt-0.5">
                  ${ledgerSummary.totalEstimatedUsd.toFixed(5)}
                </div>
              </div>
            </div>
          )}

          {ledgerEntries.length === 0 ? (
            <div className="bg-[#121417] border border-white/[0.08] rounded-lg p-6 text-center text-xs text-zinc-400">{t('workspace:dmBotSettings.noUsageLedgerRowsRecorded')}</div>
          ) : (
            <div className="overflow-x-auto bg-[#121417] border border-white/[0.08] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="py-2 px-3">{t('workspace:dmBotSettings.workflow')}</th>
                    <th className="py-2 px-3">{t('workspace:dmBotSettings.model')}</th>
                    <th className="py-2 px-3 text-right">{t('workspace:dmBotSettings.inTok')}</th>
                    <th className="py-2 px-3 text-right">{t('workspace:dmBotSettings.outTok')}</th>
                    <th className="py-2 px-3 text-right">{t('workspace:dmBotSettings.estUsd')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono text-[11px] text-zinc-300">
                  {ledgerEntries.slice(0, 12).map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-3 text-zinc-200">{row.workflow_type}</td>
                      <td className="py-2 px-3 text-zinc-400">{row.model_id}</td>
                      <td className="py-2 px-3 text-right">{row.input_tokens.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right">{row.output_tokens.toLocaleString()}</td>
                      <td className="py-2 px-3 text-right text-[#38bdf8]">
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
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.sampleReelUrlOrLeave')}</span>
              <input
                type="text"
                value={sampleReelUrl}
                onChange={(e) => setSampleReelUrl(e.target.value)}
                data-testid="ig-sim-reel-url-input"
                className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </label>

            <div className="space-y-1">
              <span className="text-[11px] font-medium text-zinc-300 block">{t('workspace:dmBotSettings.optionalLocalVideoClipLe')}</span>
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
                  <Upload className="w-3.5 h-3.5 text-[#38bdf8]" />
                  {uploadedVideoName ? t('workspace:auto.changeClip') : t('workspace:auto.uploadMp4Mov')}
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
                    {uploadedVideoName}{t('workspace:dmBotSettings.times')}</button>
                )}
              </div>
            </div>
          </div>

          <label className="space-y-1 block">
            <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.referenceReelCaptionVisualContext')}</span>
            <input
              type="text"
              value={sampleCaption}
              onChange={(e) => setSampleCaption(e.target.value)}
              data-testid="ig-sim-caption-input"
              className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
            />
          </label>

          {/* Part 1 — 1-Click DM Note Micro-Command Helper Pills */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-zinc-300">{t('workspace:dmBotSettings.creatorSenderNoteOptionalDm')}</span>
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
              placeholder={t('workspace:dmBotSettings.adaptThisFastCutStyle')}
              data-testid="ig-sim-sender-note-input"
              className="w-full px-3 py-2 text-xs text-zinc-100 bg-[#121417] border border-white/[0.08] rounded-lg focus:outline-none focus:border-[#38bdf8]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSimulateReelDm}
              disabled={isSimulating}
              data-testid="ig-sim-run-reel-dm-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#38bdf8] text-[#0B0C0E] text-xs font-semibold hover:bg-[#38bdf8] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSimulating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {isSimulating ? t('workspace:auto.analyzingSynthesizing') : t('workspace:auto.simulateReelDm')}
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
                  simResult.ok ? 'bg-[#38bdf8]' : 'bg-zinc-500'
                }`}
              />
              <span>{simResult.message}</span>
            </div>

            {simResult.outboundReplyPreview && (
              <span
                data-testid="ig-sim-byte-count"
                className="font-mono text-[11px] text-[#38bdf8]"
              >
                {simResult.outboundReplyBytes}{' '}{t('workspace:dmBotSettings.k1000Utf8Bytes')}</span>
            )}
          </div>

          {simResult.outboundReplyPreview && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">{t('workspace:dmBotSettings.outboundInstagramDmReplyPreview')}</div>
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#38bdf8] text-[#0B0C0E] text-xs font-semibold hover:bg-[#38bdf8] transition-colors cursor-pointer"
              >{t('workspace:dmBotSettings.openInDmInbox')}<ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

