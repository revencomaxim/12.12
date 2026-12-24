import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  CloudOff,
  CloudUpload,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HardDriveDownload,
  Image as ImageIcon,
  Mic,
  Minus,
  Plus,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { ProductionSettings, ReasoningLevel } from '../types/script';
import type { ImageSyncSummary } from '../utils/syncEngineUtils';
import type { CreatorProfile } from '../utils/onboardingUtils';
import type { VoiceDnaProfile } from '../utils/voiceDnaUtils';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import {
  buildCalibrationSummary,
  type CalibrationUserIdentity,
} from '../utils/calibrationMemory';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { getUiLanguageMeta } from '../i18n/supportedLanguages';
import { VoiceDnaSettingsTab } from './VoiceDnaSettingsTab';
import {
  aiFetch,
  clearStoredByokGeminiKey,
  getStoredByokGeminiKey,
  getStoredDeepReasoningEnabled,
  saveStoredByokGeminiKey,
  saveStoredDeepReasoningEnabled,
} from '../utils/aiClientUtils';
import {
  InstagramDmBotIntegrationsPanel,
  InstagramDmBotSimulatorCard,
} from './InstagramDmBotSettingsPanel';
import {
  DEFAULT_GRAVITY_MASTER_PROMPT,
  GRAVITY_MASTER_PROMPT_STORAGE_KEY,
} from '../utils/gravityPromptUtils';
import { isAdminUser } from '../utils/adminAccess';

interface StudioSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: ProductionSettings;
  onUpdateSettings: (next: ProductionSettings) => void;
  postedScriptsCount: number;
  reasoningLevel: ReasoningLevel;
  onChangeReasoningLevel: (level: ReasoningLevel) => void;
  autoDocSyncEnabled?: boolean;
  onRequestToggleAutoDocSync?: (next: boolean) => void;
  hasGoogleDocsToken?: boolean;
  linkedDocsCount?: number;
  pendingDocsCount?: number;
  onSyncDocsNow?: () => void;
  isSyncingDocs?: boolean;
  autoImageSyncEnabled?: boolean;
  onToggleAutoImageSync?: (next: boolean) => void;
  imageSyncSummary?: ImageSyncSummary;
  onSyncImagesNow?: () => void;
  isSyncingImages?: boolean;
  isCloudSignedIn?: boolean;
  isGuestSession?: boolean;
  cloudQuotaPaused?: boolean;
  pendingCloudSyncCount?: number;
  localWorkspaceItemCount?: number;
  firestoreUpgradeUrl?: string;
  onRetryCloudSync?: () => void;
  onDownloadWorkspaceBackup?: () => string;
  onRestoreWorkspaceBackupFile?: (file: File) => Promise<{ itemCount: number }>;
  creatorProfile?: CreatorProfile | null;
  activeUserIdentity?: CalibrationUserIdentity;
  onReplayProductTour?: () => void;
  onRecalibrateProfile?: () => void;
  onReanalyzeRadarProfile?: () => Promise<{
    nicheLabel: string;
    interestTags: string[];
    source: string;
    count: number;
    radarStatus: string;
  }>;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  voiceDna?: VoiceDnaProfile | null;
  onUpdateVoiceDna?: (next: VoiceDnaProfile | null) => void;
  creatorMemory?: CreatorMemoryStore | null;
  onUpdateCreatorMemory?: (next: CreatorMemoryStore) => void;
  onOpenDmInbox?: () => void;
}

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  postedScriptsCount,
  reasoningLevel,
  onChangeReasoningLevel,
  autoDocSyncEnabled = false,
  onRequestToggleAutoDocSync,
  hasGoogleDocsToken = false,
  linkedDocsCount = 0,
  pendingDocsCount = 0,
  onSyncDocsNow,
  isSyncingDocs = false,
  autoImageSyncEnabled = true,
  onToggleAutoImageSync,
  imageSyncSummary,
  onSyncImagesNow,
  isSyncingImages = false,
  isCloudSignedIn = false,
  isGuestSession = false,
  cloudQuotaPaused = false,
  pendingCloudSyncCount = 0,
  localWorkspaceItemCount = 0,
  firestoreUpgradeUrl = '',
  onRetryCloudSync,
  onDownloadWorkspaceBackup,
  onRestoreWorkspaceBackupFile,
  creatorProfile = null,
  activeUserIdentity,
  onReplayProductTour,
  onRecalibrateProfile,
  onReanalyzeRadarProfile,
  advancedMode = false,
  onToggleAdvancedMode,
  voiceDna = null,
  onUpdateVoiceDna,
  creatorMemory = null,
  onUpdateCreatorMemory,
  onOpenDmInbox,
}) => {
  const { language, setLanguage, supportedLanguages, t } = useLanguage();
  useRequireNamespace('settings');
  const bcp47Locale = getUiLanguageMeta(language).bcp47;
  const handleOpenDmInbox = onOpenDmInbox
    ? () => {
        onClose();
        onOpenDmInbox();
      }
    : undefined;
  const [activeSettingsTab, setActiveSettingsTab] = useState<
    'general' | 'voice-dna' | 'ai-engine' | 'integrations'
  >('general');
  const [byokInput, setByokInput] = useState<string>(() => getStoredByokGeminiKey());
  const [hasSavedByok, setHasSavedByok] = useState<boolean>(() => Boolean(getStoredByokGeminiKey()));
  const [isTestingByok, setIsTestingByok] = useState<boolean>(false);
  const [byokNotice, setByokNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [deepReasoningEnabled, setDeepReasoningEnabled] = useState<boolean>(() =>
    getStoredDeepReasoningEnabled()
  );
  const [advancedAccordionOpen, setAdvancedAccordionOpen] = useState<boolean>(false);
  const [isReanalyzingRadar, setIsReanalyzingRadar] = useState<boolean>(false);
  const [reanalyzeRadarNotice, setReanalyzeRadarNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [routerDiagnostics, setRouterDiagnostics] = useState<{
    calls: number;
    cacheHits: number;
    totalPromptTokens: number;
    totalCachedContentTokens: number;
    totalOutputTokens: number;
    totalThoughtsTokens: number;
    lastModelUsed: string | null;
    lastTier: string | null;
    updatedAt: number | null;
    keyScope: 'shared' | 'byok';
    lastErrorCode: number | null;
    lastErrorMessage: string | null;
    lastErrorProvider: 'ai_studio' | 'vertex_ai' | null;
    lastErrorModel: string | null;
    lastErrorAtIso: string | null;
    structuredRepairCount: number;
    structuredFallbackCount: number;
    lastStructuredFailure: string | null;
    lastStructuredFailureAtIso: string | null;
  } | null>(null);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState<boolean>(false);
  const [canManageProvider, setCanManageProvider] = useState<boolean>(false);
  const isEffectiveAdmin =
    !isGuestSession && (canManageProvider || isAdminUser(activeUserIdentity?.email));
  const [activeServerProvider, setActiveServerProvider] = useState<'ai_studio' | 'vertex_ai'>('ai_studio');
  const [activeProviderLabel, setActiveProviderLabel] = useState<string>('Google AI Studio');
  const [vertexPowerMode, setVertexPowerMode] = useState<boolean>(true);
  const [activeRoutingProfileLabel, setActiveRoutingProfileLabel] = useState<string>('AI Studio Lean');
  const [providerLocation, setProviderLocation] = useState<string>('global');
  const [providerReadiness, setProviderReadiness] = useState<{
    aiStudio: { ready: boolean; keyCount: number; missingEnvVars: string[] };
    vertexAi: {
      ready: boolean;
      projectConfigured: boolean;
      projectSource?: 'env' | 'credentials_json' | 'missing';
      projectWarning?: string;
      location: string;
      authSource: 'service_account_json' | 'adc' | 'missing';
      missingEnvVars: string[];
      checklist: string[];
    };
  } | null>(null);
  const [isSwitchingProvider, setIsSwitchingProvider] = useState<boolean>(false);
  const [providerNotice, setProviderNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [isTestingProvider, setIsTestingProvider] = useState<boolean>(false);
  const [providerTestResult, setProviderTestResult] = useState<{
    ok: boolean;
    provider: 'ai_studio' | 'vertex_ai';
    routingProfile?: 'vertex_power' | 'lean';
    activeRoutingProfileLabel?: string;
    providerLabel: string;
    modelResponded: string;
    status: 'Connected' | 'Error';
    latencyMs: number;
    errorCode?: number | null;
    error?: string;
  } | null>(null);

  const refreshRouterDiagnostics = useCallback(async () => {
    setIsLoadingDiagnostics(true);
    try {
      const resp = await aiFetch('/api/ai-router/status');
      if (!resp.ok) return;
      const data = (await resp.json().catch(() => ({}))) as {
        canManageProvider?: boolean;
        activeProvider?: 'ai_studio' | 'vertex_ai';
        activeProviderLabel?: string;
        vertexPowerMode?: boolean;
        activeRoutingProfile?: 'vertex_power' | 'lean';
        activeRoutingProfileLabel?: string;
        providerLocation?: string;
        providerReadiness?: {
          aiStudio: { ready: boolean; keyCount: number; missingEnvVars: string[] };
          vertexAi: {
            ready: boolean;
            projectConfigured: boolean;
            projectSource?: 'env' | 'credentials_json' | 'missing';
            projectWarning?: string;
            location: string;
            authSource: 'service_account_json' | 'adc' | 'missing';
            missingEnvVars: string[];
            checklist: string[];
          };
        };
        telemetry?: {
          calls?: number;
          cacheHits?: number;
          totalPromptTokens?: number;
          totalCachedContentTokens?: number;
          totalOutputTokens?: number;
          totalThoughtsTokens?: number;
          lastModelUsed?: string | null;
          lastTier?: string | null;
          updatedAt?: number | null;
          keyScope?: 'shared' | 'byok';
          lastErrorCode?: number | null;
          lastErrorMessage?: string | null;
          lastErrorProvider?: 'ai_studio' | 'vertex_ai' | null;
          lastErrorModel?: string | null;
          lastErrorAtIso?: string | null;
          structuredRepairCount?: number;
          structuredFallbackCount?: number;
          lastStructuredFailure?: string | null;
          lastStructuredFailureAtIso?: string | null;
        };
      };

      const adminAllowed = Boolean(data?.canManageProvider) && !isGuestSession;
      setCanManageProvider(adminAllowed);
      if (adminAllowed) {
        if (data.activeProvider === 'vertex_ai' || data.activeProvider === 'ai_studio') {
          setActiveServerProvider(data.activeProvider);
        }
        if (typeof data.vertexPowerMode === 'boolean') {
          setVertexPowerMode(data.vertexPowerMode);
        }
        if (typeof data.activeRoutingProfileLabel === 'string' && data.activeRoutingProfileLabel.trim()) {
          setActiveRoutingProfileLabel(data.activeRoutingProfileLabel.trim());
        } else {
          const isPower = data.activeProvider === 'vertex_ai' && (data.vertexPowerMode ?? true);
          setActiveRoutingProfileLabel(isPower ? 'Vertex Max Power' : 'AI Studio Lean');
        }
        if (typeof data.activeProviderLabel === 'string' && data.activeProviderLabel.trim()) {
          setActiveProviderLabel(data.activeProviderLabel.trim());
        } else if (data.activeProvider === 'vertex_ai') {
          setActiveProviderLabel(`Vertex AI — ${data.providerLocation || 'global'}`);
        } else {
          setActiveProviderLabel('Google AI Studio');
        }
        if (typeof data.providerLocation === 'string' && data.providerLocation.trim()) {
          setProviderLocation(data.providerLocation.trim());
        }
        if (data.providerReadiness) {
          setProviderReadiness(data.providerReadiness);
        }
      } else {
        setProviderReadiness(null);
      }

      if (data?.telemetry) {
        setRouterDiagnostics({
          calls: Number(data.telemetry.calls || 0),
          cacheHits: Number(data.telemetry.cacheHits || 0),
          totalPromptTokens: Number(data.telemetry.totalPromptTokens || 0),
          totalCachedContentTokens: Number(data.telemetry.totalCachedContentTokens || 0),
          totalOutputTokens: Number(data.telemetry.totalOutputTokens || 0),
          totalThoughtsTokens: Number(data.telemetry.totalThoughtsTokens || 0),
          lastModelUsed: data.telemetry.lastModelUsed ?? null,
          lastTier: data.telemetry.lastTier ?? null,
          updatedAt: typeof data.telemetry.updatedAt === 'number' ? data.telemetry.updatedAt : null,
          keyScope: data.telemetry.keyScope === 'byok' ? 'byok' : 'shared',
          lastErrorCode:
            adminAllowed && typeof data.telemetry.lastErrorCode === 'number'
              ? data.telemetry.lastErrorCode
              : null,
          lastErrorMessage:
            adminAllowed && typeof data.telemetry.lastErrorMessage === 'string'
              ? data.telemetry.lastErrorMessage
              : null,
          lastErrorProvider:
            adminAllowed &&
            (data.telemetry.lastErrorProvider === 'vertex_ai' ||
              data.telemetry.lastErrorProvider === 'ai_studio')
              ? data.telemetry.lastErrorProvider
              : null,
          lastErrorModel:
            adminAllowed && typeof data.telemetry.lastErrorModel === 'string'
              ? data.telemetry.lastErrorModel
              : null,
          lastErrorAtIso:
            adminAllowed && typeof data.telemetry.lastErrorAtIso === 'string'
              ? data.telemetry.lastErrorAtIso
              : null,
          structuredRepairCount: Number(data.telemetry.structuredRepairCount || 0),
          structuredFallbackCount: Number(data.telemetry.structuredFallbackCount || 0),
          lastStructuredFailure:
            adminAllowed && typeof data.telemetry.lastStructuredFailure === 'string'
              ? data.telemetry.lastStructuredFailure
              : null,
          lastStructuredFailureAtIso:
            adminAllowed && typeof data.telemetry.lastStructuredFailureAtIso === 'string'
              ? data.telemetry.lastStructuredFailureAtIso
              : null,
        });
      }
    } catch {
      // ignore offline diagnostics errors
    } finally {
      setIsLoadingDiagnostics(false);
    }
  }, [isGuestSession]);

  const handleSelectServerProvider = useCallback(
    async (nextProvider: 'ai_studio' | 'vertex_ai') => {
      if (isSwitchingProvider) return;
      setProviderNotice(null);
      if (nextProvider === 'vertex_ai' && providerReadiness && !providerReadiness.vertexAi.ready) {
        setProviderNotice({
          kind: 'error',
          text: t('settings:studioSettings.adminProvider.vertexMissingEnvError', {
            vars: providerReadiness.vertexAi.missingEnvVars.join(', '),
          }),
        });
        return;
      }

      setIsSwitchingProvider(true);
      try {
        const resp = await aiFetch('/api/ai-router/provider', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: nextProvider }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          activeProvider?: 'ai_studio' | 'vertex_ai';
          vertexPowerMode?: boolean;
          activeRoutingProfileLabel?: string;
          providerLocation?: string;
          providerReadiness?: typeof providerReadiness;
          error?: string;
        };
        if (data.providerReadiness) {
          setProviderReadiness(data.providerReadiness);
        }
        if (data.activeProvider === 'ai_studio' || data.activeProvider === 'vertex_ai') {
          setActiveServerProvider(data.activeProvider);
        }
        if (typeof data.vertexPowerMode === 'boolean') {
          setVertexPowerMode(data.vertexPowerMode);
        }
        if (typeof data.activeRoutingProfileLabel === 'string' && data.activeRoutingProfileLabel.trim()) {
          setActiveRoutingProfileLabel(data.activeRoutingProfileLabel.trim());
        }
        if (typeof data.providerLocation === 'string' && data.providerLocation.trim()) {
          setProviderLocation(data.providerLocation.trim());
        }
        if (!resp.ok || !data.ok) {
          setProviderNotice({
            kind: 'error',
            text: data.error || t('settings:studioSettings.adminProvider.switchProviderError'),
          });
          return;
        }
        setProviderTestResult(null);
        setProviderNotice({
          kind: 'success',
          text:
            nextProvider === 'vertex_ai'
              ? t('settings:studioSettings.adminProvider.switchedToVertex', {
                  location: data.providerLocation || providerLocation,
                })
              : t('settings:studioSettings.adminProvider.switchedToAiStudio'),
        });
        void refreshRouterDiagnostics();
      } catch (err) {
        setProviderNotice({
          kind: 'error',
          text:
            err instanceof Error
              ? err.message
              : t('settings:studioSettings.adminProvider.updateProviderError'),
        });
      } finally {
        setIsSwitchingProvider(false);
      }
    },
    [isSwitchingProvider, providerLocation, providerReadiness, refreshRouterDiagnostics, t]
  );

  const handleToggleVertexPowerMode = useCallback(async () => {
    if (isSwitchingProvider) return;
    const nextPower = !vertexPowerMode;
    setIsSwitchingProvider(true);
    setProviderNotice(null);
    try {
      const resp = await aiFetch('/api/ai-router/provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vertexPowerMode: nextPower }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        vertexPowerMode?: boolean;
        activeRoutingProfileLabel?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        setProviderNotice({
          kind: 'error',
          text: data.error || t('settings:studioSettings.adminProvider.updatePowerError'),
        });
        return;
      }
      if (typeof data.vertexPowerMode === 'boolean') {
        setVertexPowerMode(data.vertexPowerMode);
      } else {
        setVertexPowerMode(nextPower);
      }
      if (typeof data.activeRoutingProfileLabel === 'string') {
        setActiveRoutingProfileLabel(data.activeRoutingProfileLabel);
      }
      setProviderTestResult(null);
      void refreshRouterDiagnostics();
    } catch (err) {
      setProviderNotice({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('settings:studioSettings.adminProvider.updatePowerFailed'),
      });
    } finally {
      setIsSwitchingProvider(false);
    }
  }, [isSwitchingProvider, refreshRouterDiagnostics, t, vertexPowerMode]);

  const handleTestActiveProvider = useCallback(async () => {
    if (isTestingProvider) return;
    setIsTestingProvider(true);
    setProviderNotice(null);
    try {
      const resp = await aiFetch('/api/ai-router/test-provider', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: activeServerProvider,
          vertexPowerMode,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        provider?: 'ai_studio' | 'vertex_ai';
        routingProfile?: 'vertex_power' | 'lean';
        activeRoutingProfileLabel?: string;
        providerLabel?: string;
        modelResponded?: string;
        status?: 'Connected' | 'Error';
        latencyMs?: number;
        errorCode?: number | null;
        error?: string;
      };
      setProviderTestResult({
        ok: Boolean(data.ok),
        provider: data.provider === 'vertex_ai' ? 'vertex_ai' : 'ai_studio',
        routingProfile: data.routingProfile,
        activeRoutingProfileLabel: data.activeRoutingProfileLabel,
        providerLabel:
          data.providerLabel ||
          (activeServerProvider === 'vertex_ai' ? `Vertex AI — ${providerLocation}` : 'AI Studio'),
        modelResponded:
          data.modelResponded ||
          (activeServerProvider === 'vertex_ai'
            ? vertexPowerMode
              ? 'gemini-4-hydrogen'
              : 'gemini-3.8-flash'
            : 'gemini-3.5-flash-lite'),
        status: data.ok ? 'Connected' : 'Error',
        latencyMs: Number(data.latencyMs || 0),
        errorCode: typeof data.errorCode === 'number' ? data.errorCode : null,
        error: data.error,
      });
      void refreshRouterDiagnostics();
    } catch (err) {
      setProviderTestResult({
        ok: false,
        provider: activeServerProvider,
        providerLabel:
          activeServerProvider === 'vertex_ai' ? `Vertex AI — ${providerLocation}` : 'AI Studio',
        modelResponded:
          activeServerProvider === 'vertex_ai'
            ? vertexPowerMode
              ? 'gemini-4-hydrogen'
              : 'gemini-3.8-flash'
            : 'gemini-3.5-flash-lite',
        status: 'Error',
        latencyMs: 0,
        errorCode: null,
        error:
          err instanceof Error
            ? err.message
            : t('settings:studioSettings.adminProvider.connectivityFailed'),
      });
    } finally {
      setIsTestingProvider(false);
    }
  }, [activeServerProvider, isTestingProvider, providerLocation, refreshRouterDiagnostics, t, vertexPowerMode]);

  useEffect(() => {
    if (open) {
      void refreshRouterDiagnostics();
    }
  }, [open, activeSettingsTab, refreshRouterDiagnostics]);

  const calibrationSummary = buildCalibrationSummary(
    creatorProfile,
    activeUserIdentity,
    bcp47Locale
  );
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  if (!open) return null;

  const updateField = <K extends keyof ProductionSettings>(key: K, value: ProductionSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="studio-settings-modal" onForceClose={onClose} lockScroll>
    <div
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-xs flex items-center justify-center p-4`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings:studioSettings.dialogAria')}
        data-testid="studio-settings-modal"
        className="w-full max-w-2xl bg-[#0D1418] border border-[#24353F] rounded-xl shadow-2xl overflow-hidden transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#1A2830] flex items-center justify-between gap-3 bg-[#090F13]">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#F1F5F6]">{t('settings:legacySettings.settingsTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settings:studioSettings.closeAria')}
            className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Settings Tab Bar: General | Voice DNA | AI Engine & Quota | Integrations */}
        <div
          role="tablist"
          aria-label={t('settings:studioSettings.tabsAria')}
          className="px-4 pt-2.5 bg-[#090F13] border-b border-[#1A2830] flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'general'}
            data-testid="settings-tab-general"
            onClick={() => setActiveSettingsTab('general')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSettingsTab === 'general'
                ? 'text-[#F1F5F6] border-[#38bdf8]'
                : 'text-[#8CA0AB] border-transparent hover:text-[#F1F5F6]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('settings:studioSettings.tabs.general')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'voice-dna'}
            data-testid="settings-tab-voice-dna"
            onClick={() => setActiveSettingsTab('voice-dna')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSettingsTab === 'voice-dna'
                ? 'text-[#F1F5F6] border-[#38bdf8]'
                : 'text-[#8CA0AB] border-transparent hover:text-[#F1F5F6]'
            }`}
          >
            <Mic className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>{t('settings:studioSettings.tabs.voiceDna')}</span>
            {voiceDna && (
              <span
                className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                  voiceDna.enabled
                    ? 'bg-[#38bdf8]/15 text-[#38bdf8]'
                    : 'bg-[#1A2830] text-[#8CA0AB]'
                }`}
              >
                {voiceDna.enabled
                  ? `${voiceDna.measuredWpm} WPM`
                  : t('settings:studioSettings.tabs.voiceDnaOff')}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'ai-engine'}
            data-testid="settings-tab-ai-engine"
            onClick={() => setActiveSettingsTab('ai-engine')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSettingsTab === 'ai-engine'
                ? 'text-[#F1F5F6] border-[#38bdf8]'
                : 'text-[#8CA0AB] border-transparent hover:text-[#F1F5F6]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{t('settings:studioSettings.tabs.aiEngine')}</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                hasSavedByok
                  ? 'bg-[#34D399]/15 text-[#34D399]'
                  : 'bg-[#2BB3C0]/15 text-[#7DE3ED]'
              }`}
            >
              {hasSavedByok
                ? t('settings:studioSettings.tabs.personalApiKey')
                : t('settings:studioSettings.tabs.sharedQuota')}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'integrations'}
            data-testid="settings-tab-integrations"
            onClick={() => setActiveSettingsTab('integrations')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeSettingsTab === 'integrations'
                ? 'text-[#F1F5F6] border-[#38bdf8]'
                : 'text-[#8CA0AB] border-transparent hover:text-[#F1F5F6]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" aria-hidden="true" />
            <span>{t('settings:studioSettings.tabs.integrations')}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#38bdf8]">
              {t('settings:studioSettings.tabs.igDmBot')}
            </span>
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[74dvh] overflow-y-auto">
          {activeSettingsTab === 'voice-dna' ? (
            <VoiceDnaSettingsTab
              voiceDna={voiceDna}
              onUpdateVoiceDna={(next) => onUpdateVoiceDna?.(next)}
              creatorNiche={creatorProfile?.niche || ''}
              creatorMemory={creatorMemory}
              onUpdateCreatorMemory={onUpdateCreatorMemory}
            />
          ) : activeSettingsTab === 'integrations' ? (
            <div className="space-y-4" data-testid="settings-integrations-panel">
              <InstagramDmBotIntegrationsPanel
                isAdmin={isEffectiveAdmin}
                isGuestSession={isGuestSession}
                onOpenDmInbox={handleOpenDmInbox}
              />
              {isEffectiveAdmin && (
                <InstagramDmBotSimulatorCard onOpenDmInbox={handleOpenDmInbox} />
              )}
            </div>
          ) : activeSettingsTab === 'ai-engine' ? (
            <div className="space-y-4" data-testid="settings-ai-engine-panel">
              {/* BYOK Card */}
              <section
                data-testid="settings-byok-card"
                className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-[#F1F5F6]">
                        {t('settings:studioSettings.byok.title')}
                      </h3>
                    </div>
                    <p className="text-xs text-[#8CA0AB] leading-relaxed">
                      {t('settings:studioSettings.byok.desc')}
                    </p>
                  </div>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="byok-get-free-key-link"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#10242D] hover:bg-[#173542] border border-[#2BB3C0]/45 text-[11px] font-semibold text-[#7DE3ED] shrink-0"
                  >
                    <span>{t('settings:studioSettings.byok.getFreeKey')}</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>

                <div className="space-y-2 pt-1">
                  <label htmlFor="byok-api-key-input" className="block text-xs font-medium text-[#C6D4DB]">
                    {t('settings:studioSettings.byok.inputLabel')}
                  </label>
                  <input
                    id="byok-api-key-input"
                    data-testid="byok-api-key-input"
                    type="password"
                    autoComplete="off"
                    value={byokInput}
                    onChange={(e) => {
                      setByokInput(e.target.value);
                      setByokNotice(null);
                    }}
                    placeholder={t('settings:studioSettings.byokPlaceholder')}
                    className="w-full px-3 py-2 rounded-md border border-[#24353F] bg-[#0D1418] text-xs font-mono text-[#F1F5F6] placeholder:text-[#5B707B] focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>

                {byokNotice && (
                  <div
                    role="status"
                    data-testid="byok-status-notice"
                    className={`px-3 py-2 rounded-md border text-xs ${
                      byokNotice.kind === 'error'
                        ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
                        : 'bg-[#10B981]/10 border-[#10B981]/35 text-[#A7F3D0]'
                    }`}
                  >
                    {byokNotice.text}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="byok-test-save-btn"
                    disabled={isTestingByok || !byokInput.trim()}
                    onClick={async () => {
                      const trimmed = byokInput.trim();
                      if (!trimmed) return;
                      setIsTestingByok(true);
                      setByokNotice(null);
                      try {
                        const resp = await aiFetch('/api/ai-router/test-key', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ apiKey: trimmed }),
                        });
                        const data = (await resp.json().catch(() => ({}))) as {
                          valid?: boolean;
                          error?: string;
                        };
                        if (!resp.ok || !data.valid) {
                          setByokNotice({
                            kind: 'error',
                            text: data.error || t('settings:studioSettings.byok.verifyError'),
                          });
                          return;
                        }
                        saveStoredByokGeminiKey(trimmed);
                        setHasSavedByok(true);
                        setByokNotice({
                          kind: 'success',
                          text: t('settings:studioSettings.byok.savedSuccess'),
                        });
                        void refreshRouterDiagnostics();
                      } catch (err) {
                        setByokNotice({
                          kind: 'error',
                          text:
                            err instanceof Error
                              ? err.message
                              : t('settings:studioSettings.byok.networkError'),
                        });
                      } finally {
                        setIsTestingByok(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isTestingByok
                        ? t('settings:studioSettings.byok.testingKeyBtn')
                        : t('settings:studioSettings.byok.testSaveKeyBtn')}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="byok-remove-btn"
                    disabled={isTestingByok || (!hasSavedByok && !byokInput)}
                    onClick={() => {
                      clearStoredByokGeminiKey();
                      setByokInput('');
                      setHasSavedByok(false);
                      setByokNotice({
                        kind: 'success',
                        text: t('settings:studioSettings.byok.removedSuccess'),
                      });
                      void refreshRouterDiagnostics();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <span>{t('settings:studioSettings.byok.removeUseDefaultBtn')}</span>
                  </button>
                </div>
              </section>

              {/* Advanced / Usage Diagnostics Accordion */}
              <section
                data-testid="ai-engine-advanced-accordion"
                className="bg-[#090F13] border border-[#1A2830] rounded-lg overflow-hidden"
              >
                <button
                  type="button"
                  data-testid="ai-engine-advanced-toggle"
                  aria-expanded={advancedAccordionOpen}
                  onClick={() => {
                    const next = !advancedAccordionOpen;
                    setAdvancedAccordionOpen(next);
                    if (next) void refreshRouterDiagnostics();
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#0D161C] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[#F1F5F6]">
                      {t('settings:studioSettings.diagnostics.title')}
                    </span>
                    <span
                      data-testid="ai-engine-quota-source-badge"
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                        hasSavedByok
                          ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                          : 'bg-[#2BB3C0]/15 border-[#2BB3C0]/40 text-[#7DE3ED]'
                      }`}
                    >
                      {hasSavedByok
                        ? t('settings:studioSettings.tabs.personalApiKey')
                        : t('settings:studioSettings.tabs.sharedQuota')}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-[#8CA0AB]">
                    {advancedAccordionOpen
                      ? t('settings:studioSettings.diagnostics.hide')
                      : t('settings:studioSettings.diagnostics.show')}
                  </span>
                </button>

                {advancedAccordionOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#1A2830] space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          {t('settings:studioSettings.diagnostics.activeQuotaSource')}
                        </span>
                        <p className="text-[11px] text-[#8CA0AB]">
                          {hasSavedByok
                            ? t('settings:studioSettings.diagnostics.byokRouteDesc')
                            : t('settings:studioSettings.diagnostics.sharedRouteDesc')}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#F1F5F6] shrink-0">
                        {hasSavedByok
                          ? t('settings:studioSettings.tabs.personalApiKey')
                          : t('settings:studioSettings.tabs.sharedQuota')}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-[#1A2830] flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          {t('settings:studioSettings.diagnostics.deepReasoningTitle')}
                        </span>
                        <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                          {t('settings:studioSettings.diagnostics.deepReasoningDesc')}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={deepReasoningEnabled}
                        data-testid="deep-reasoning-toggle"
                        onClick={() => {
                          const next = !deepReasoningEnabled;
                          setDeepReasoningEnabled(next);
                          saveStoredDeepReasoningEnabled(next);
                          onChangeReasoningLevel(next ? 'HIGH' : 'LOW');
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                          deepReasoningEnabled
                            ? 'bg-[#38bdf8] border-[#38bdf8]'
                            : 'bg-[#111B21] border-[#2C404C]'
                        }`}
                      >
                        <span className="sr-only">
                          {t('settings:studioSettings.diagnostics.deepReasoningSrToggle')}
                        </span>
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                            deepReasoningEnabled
                              ? 'translate-x-5.5 bg-[#070B0E]'
                              : 'translate-x-1 bg-[#8CA0AB]'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Private Read-Only Session Token & Prefix Cache Diagnostics */}
                    <div
                      data-testid="ai-engine-diagnostics-panel"
                      className="pt-3 border-t border-[#1A2830] space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <span className="text-xs font-semibold text-[#F1F5F6]">
                            {t('settings:studioSettings.diagnostics.sessionUsageTitle')}
                          </span>
                          <p className="text-[11px] text-[#8CA0AB]">
                            {t('settings:studioSettings.diagnostics.sessionUsageDesc')}
                          </p>
                        </div>
                        <button
                          type="button"
                          data-testid="ai-engine-refresh-diagnostics-btn"
                          disabled={isLoadingDiagnostics}
                          onClick={() => void refreshRouterDiagnostics()}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-[#7DE3ED] hover:text-white bg-[#0D1418] border border-[#24353F] rounded cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isLoadingDiagnostics ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{t('settings:studioSettings.diagnostics.refreshBtn')}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.cachedPrefixTokens')}
                          </div>
                          <div
                            data-testid="diag-cached-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#34D399] mt-0.5"
                          >
                            {(routerDiagnostics?.totalCachedContentTokens ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.inputTokens')}
                          </div>
                          <div
                            data-testid="diag-input-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.totalPromptTokens ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.outputTokens')}
                          </div>
                          <div
                            data-testid="diag-output-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.totalOutputTokens ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.thinkingTokens')}
                          </div>
                          <div
                            data-testid="diag-thoughts-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#7DE3ED] mt-0.5"
                          >
                            {(routerDiagnostics?.totalThoughtsTokens ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.dbCacheHits')}
                          </div>
                          <div
                            data-testid="diag-db-cache-hits"
                            className="text-sm font-mono font-bold tabular-nums text-[#38bdf8] mt-0.5"
                          >
                            {(routerDiagnostics?.cacheHits ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            {t('settings:studioSettings.diagnostics.modelCalls')}
                          </div>
                          <div
                            data-testid="diag-model-calls"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.calls ?? 0).toLocaleString(bcp47Locale)}
                          </div>
                        </div>
                      </div>

                      {routerDiagnostics?.lastModelUsed && (
                        <div className="text-[11px] font-mono text-[#7D939E]">
                          {t('settings:studioSettings.diagnostics.lastRouted', {
                            model: routerDiagnostics.lastModelUsed,
                            tier: routerDiagnostics.lastTier ? ` (${routerDiagnostics.lastTier})` : '',
                          })}
                        </div>
                      )}

                      {canManageProvider && !isGuestSession && (
                        <div
                          data-testid="diag-admin-provider-status"
                          className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2 space-y-1 text-[11px] font-mono"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">
                              {t('settings:studioSettings.diagnostics.activeServerProvider')}
                            </span>
                            <span data-testid="diag-active-provider-name" className="text-[#7DE3ED] font-semibold">
                              {hasSavedByok
                                ? t('settings:studioSettings.diagnostics.byokOverrideAiStudio')
                                : activeProviderLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">
                              {t('settings:studioSettings.diagnostics.activeProfile')}
                            </span>
                            <span
                              data-testid="diag-active-routing-profile"
                              className={
                                !hasSavedByok && activeRoutingProfileLabel === 'Vertex Max Power'
                                  ? 'text-[#38bdf8] font-semibold'
                                  : 'text-[#6EE7B7] font-semibold'
                              }
                            >
                              {hasSavedByok
                                ? t('settings:studioSettings.diagnostics.byokOverrideLean')
                                : activeRoutingProfileLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">
                              {t('settings:studioSettings.diagnostics.lastModelUsed')}
                            </span>
                            <span data-testid="diag-last-model-used" className="text-[#F1F5F6] font-semibold">
                              {routerDiagnostics?.lastModelUsed ||
                                t('settings:studioSettings.diagnostics.noneYet')}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[#7D939E] shrink-0">
                              {t('settings:studioSettings.diagnostics.lastUpstreamError')}
                            </span>
                            <span
                              data-testid="diag-last-error-code"
                              className={
                                routerDiagnostics?.lastErrorMessage
                                  ? 'text-[#FCA5A5] text-right break-words'
                                  : 'text-[#6EE7B7]'
                              }
                            >
                              {routerDiagnostics?.lastErrorMessage
                                ? `${
                                    routerDiagnostics.lastErrorCode
                                      ? `HTTP ${routerDiagnostics.lastErrorCode} · `
                                      : ''
                                  }${routerDiagnostics.lastErrorMessage}`
                                : t('settings:studioSettings.diagnostics.none')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">
                              {t('settings:studioSettings.diagnostics.structuredRepairsLabel')}
                            </span>
                            <span data-testid="diag-structured-repairs" className="text-[#F1F5F6] font-semibold">
                              {t('settings:studioSettings.diagnostics.structuredRepairsValue', {
                                repairs: routerDiagnostics?.structuredRepairCount ?? 0,
                                fallbacks: routerDiagnostics?.structuredFallbackCount ?? 0,
                              })}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[#7D939E] shrink-0">
                              {t('settings:studioSettings.diagnostics.lastStructuredFailure')}
                            </span>
                            <span
                              data-testid="diag-last-structured-failure"
                              className={
                                routerDiagnostics?.lastStructuredFailure
                                  ? 'text-[#FCA5A5] text-right break-words'
                                  : 'text-[#6EE7B7]'
                              }
                            >
                              {routerDiagnostics?.lastStructuredFailure ||
                                t('settings:studioSettings.diagnostics.none')}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Admin / Owner Only: Developer Mode & AI Provider Switch (AI Studio <-> Vertex AI) */}
                    {canManageProvider && !isGuestSession && (
                      <div
                        data-testid="admin-developer-provider-section"
                        className="pt-3 border-t border-[#1A2830] space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <Server className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                              <span className="text-xs font-semibold text-[#F1F5F6]">
                                {t('settings:studioSettings.adminProvider.developerModeTitle')}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                              {t('settings:studioSettings.adminProvider.developerModeDesc')}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={advancedMode}
                            data-testid="ai-engine-developer-mode-toggle"
                            onClick={() => onToggleAdvancedMode?.(!advancedMode)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                              advancedMode
                                ? 'bg-[#2BB3C0] border-[#2BB3C0]'
                                : 'bg-[#111B21] border-[#2C404C]'
                            }`}
                          >
                            <span className="sr-only">
                              {t('settings:studioSettings.adminProvider.developerModeSrToggle')}
                            </span>
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                                advancedMode
                                  ? 'translate-x-5.5 bg-[#070B0E]'
                                  : 'translate-x-1 bg-[#8CA0AB]'
                              }`}
                            />
                          </button>
                        </div>

                        {advancedMode && (
                          <div
                            data-testid="ai-provider-switch-panel"
                            className="rounded-lg border border-[#24353F] bg-[#0D1418] p-3.5 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-[#F1F5F6]">
                                  {t('settings:studioSettings.adminProvider.providerSwitchTitle')}
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-0.5">
                                  {t('settings:studioSettings.adminProvider.providerSwitchDesc')}
                                </p>
                              </div>
                              <span
                                data-testid="active-server-provider-badge"
                                className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold border bg-[#10242D] border-[#2BB3C0]/40 text-[#7DE3ED] shrink-0"
                              >
                                {activeServerProvider === 'vertex_ai'
                                  ? t('settings:auto.vertexAi', { v1: providerLocation })
                                  : t('settings:auto.aiStudio')}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {/* Option 1: Google AI Studio */}
                              <button
                                type="button"
                                data-testid="provider-option-ai-studio"
                                disabled={isSwitchingProvider}
                                onClick={() => void handleSelectServerProvider('ai_studio')}
                                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer disabled:opacity-60 ${
                                  activeServerProvider === 'ai_studio'
                                    ? 'bg-[#13222A] border-[#2BB3C0]'
                                    : 'bg-[#090F13] border-[#1E2E37] hover:border-[#2C404C]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[#F1F5F6]">
                                    {t('settings:studioSettings.providerLabels.aiStudio')}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                      providerReadiness?.aiStudio.ready
                                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                                        : 'bg-[#38bdf8]/15 border-[#38bdf8]/40 text-[#7dd3fc]'
                                    }`}
                                  >
                                    {providerReadiness?.aiStudio.ready
                                      ? t('settings:studioSettings.adminProvider.configured')
                                      : t('settings:studioSettings.adminProvider.missingEnvVar', {
                                          name: 'GEMINI_API_KEY',
                                        })}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-1">
                                  {t('settings:studioSettings.adminProvider.aiStudioSubtitle')}
                                </p>
                              </button>

                              {/* Option 2: Vertex AI */}
                              <button
                                type="button"
                                data-testid="provider-option-vertex-ai"
                                disabled={isSwitchingProvider}
                                onClick={() => void handleSelectServerProvider('vertex_ai')}
                                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer disabled:opacity-60 ${
                                  activeServerProvider === 'vertex_ai'
                                    ? 'bg-[#13222A] border-[#38bdf8]'
                                    : 'bg-[#090F13] border-[#1E2E37] hover:border-[#2C404C]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[#F1F5F6]">
                                    {t('settings:studioSettings.providerLabels.vertexAi')}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                      providerReadiness?.vertexAi.ready
                                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                                        : 'bg-[#38bdf8]/15 border-[#38bdf8]/40 text-[#7dd3fc]'
                                    }`}
                                  >
                                    {providerReadiness?.vertexAi.ready
                                      ? t('settings:studioSettings.adminProvider.configured')
                                      : t('settings:studioSettings.adminProvider.missingEnvVar', {
                                          name:
                                            providerReadiness?.vertexAi.missingEnvVars[0] ||
                                            'GOOGLE_CLOUD_PROJECT',
                                        })}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-1">
                                  {t('settings:studioSettings.adminProvider.vertexSubtitle', {
                                    location: providerReadiness?.vertexAi.location || 'global',
                                  })}
                                </p>
                              </button>
                            </div>

                            {/* Exact Missing Env Var Checklist when Vertex AI is not configured */}
                            {providerReadiness && (!providerReadiness.vertexAi.ready || providerReadiness.vertexAi.projectWarning) && (
                              <div
                                data-testid="vertex-missing-env-checklist"
                                className="rounded-md border border-[#38bdf8]/35 bg-[#38bdf8]/10 p-2.5 text-[11px] text-[#7dd3fc] space-y-1.5"
                              >
                                <div className="flex items-center gap-1.5 font-semibold">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>
                                    {providerReadiness.vertexAi.ready
                                      ? t('settings:studioSettings.adminProvider.vertexNoticeTitle')
                                      : t('settings:studioSettings.adminProvider.vertexChecklistTitle')}
                                  </span>
                                </div>
                                <ul className="space-y-1 font-mono text-[10px] pl-1">
                                  <li>
                                    {providerReadiness.vertexAi.projectConfigured
                                      ? `[OK] Project (${
                                          providerReadiness.vertexAi.projectSource === 'credentials_json'
                                            ? 'from credentials.project_id'
                                            : 'GOOGLE_CLOUD_PROJECT'
                                        })`
                                      : providerReadiness.vertexAi.projectWarning
                                        ? `[INVALID] ${providerReadiness.vertexAi.projectWarning}`
                                        : t('settings:auto.missingGoogleCloudProjectLowercase')}
                                  </li>
                                  {providerReadiness.vertexAi.projectConfigured &&
                                    providerReadiness.vertexAi.projectWarning && (
                                      <li className="text-[#7dd3fc]">
                                        {t('settings:studioSettings.providerLabels.vertexNote', {
                                          warning: providerReadiness.vertexAi.projectWarning,
                                        })}
                                      </li>
                                    )}
                                  <li>
                                    {t('settings:studioSettings.providerLabels.vertexLocationOk', {
                                      location: providerReadiness.vertexAi.location,
                                    })}
                                  </li>
                                  <li>
                                    {providerReadiness.vertexAi.authSource !== 'missing'
                                      ? t('settings:auto.okAuth', { v1: providerReadiness.vertexAi.authSource })
                                      : t('settings:auto.missingGoogleVertexCredentialsJson')}
                                  </li>
                                </ul>
                              </div>
                            )}

                            {providerNotice && (
                              <div
                                role="status"
                                data-testid="provider-switch-notice"
                                className={`text-xs px-3 py-2 rounded-md border ${
                                  providerNotice.kind === 'success'
                                    ? 'bg-[#34D399]/10 border-[#34D399]/40 text-[#6EE7B7]'
                                    : 'bg-[#F87171]/10 border-[#F87171]/40 text-[#FCA5A5]'
                                }`}
                              >
                                {providerNotice.text}
                              </div>
                            )}

                            {activeServerProvider === 'vertex_ai' && (
                              <div
                                data-testid="vertex-power-mode-card"
                                className="rounded-md border border-[#38bdf8]/35 bg-[#090F13] px-3 py-2.5 flex items-start justify-between gap-3"
                              >
                                <div className="space-y-0.5">
                                  <div className="text-xs font-semibold text-[#F1F5F6]">
                                    {t('settings:studioSettings.adminProvider.vertexPowerTitle')}
                                  </div>
                                  <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                                    {t('settings:studioSettings.adminProvider.vertexPowerDesc')}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={vertexPowerMode}
                                  data-testid="vertex-power-mode-toggle"
                                  disabled={isSwitchingProvider}
                                  onClick={() => void handleToggleVertexPowerMode()}
                                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
                                    vertexPowerMode
                                      ? 'bg-[#38bdf8] border-[#38bdf8]'
                                      : 'bg-[#111B21] border-[#2C404C]'
                                  }`}
                                >
                                  <span className="sr-only">
                                    {t('settings:studioSettings.adminProvider.vertexPowerSrToggle')}
                                  </span>
                                  <span
                                    className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                                      vertexPowerMode
                                        ? 'translate-x-5.5 bg-[#070B0E]'
                                        : 'translate-x-1 bg-[#8CA0AB]'
                                    }`}
                                  />
                                </button>
                              </div>
                            )}

                            {/* One-Click "Test Active Provider" Diagnostic */}
                            <div className="pt-2 border-t border-[#1E2E37] space-y-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] text-[#8CA0AB]">
                                  {activeServerProvider === 'vertex_ai' && vertexPowerMode
                                    ? t('settings:studioSettings.adminProvider.healthCheckHydrogen')
                                    : t('settings:studioSettings.adminProvider.healthCheckTier3')}
                                </span>
                                <button
                                  type="button"
                                  data-testid="test-active-provider-btn"
                                  disabled={isTestingProvider}
                                  onClick={() => void handleTestActiveProvider()}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#10242D] hover:bg-[#173542] border border-[#2BB3C0]/45 text-[#7DE3ED] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>
                                    {isTestingProvider
                                      ? t('settings:studioSettings.adminProvider.testingBtn')
                                      : t('settings:studioSettings.adminProvider.testActiveProviderBtn')}
                                  </span>
                                </button>
                              </div>

                              {providerTestResult && (
                                <div
                                  data-testid="provider-test-result"
                                  className={`rounded-md border px-3 py-2.5 text-xs space-y-1 ${
                                    providerTestResult.ok
                                      ? 'bg-[#34D399]/10 border-[#34D399]/40 text-[#D1FAE5]'
                                      : 'bg-[#F87171]/10 border-[#F87171]/40 text-[#FEE2E2]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                                    <span>
                                      {t('settings:studioSettings.adminProvider.activeProviderLabel', {
                                        label: providerTestResult.providerLabel,
                                      })}
                                    </span>
                                    <span className="font-semibold">
                                      {providerTestResult.ok
                                        ? t('settings:studioSettings.adminProvider.statusConnected')
                                        : t('settings:studioSettings.adminProvider.statusError')}
                                      {!providerTestResult.ok && providerTestResult.errorCode
                                        ? ` · HTTP ${providerTestResult.errorCode}`
                                        : ''}
                                      {providerTestResult.ok && providerTestResult.latencyMs > 0
                                        ? ` · ${providerTestResult.latencyMs} ms`
                                        : ''}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] text-[#C6D4DB]">
                                    {t('settings:studioSettings.adminProvider.modelResponded', {
                                      model: providerTestResult.modelResponded,
                                    })}
                                  </div>
                                  {!providerTestResult.ok && providerTestResult.error && (
                                    <div className="text-[11px] text-[#FCA5A5] pt-0.5 break-words space-y-1">
                                      <div>{providerTestResult.error}</div>
                                      {providerTestResult.provider === 'vertex_ai' &&
                                        providerTestResult.errorCode === 403 && (
                                          <div className="text-[10px] text-[#7dd3fc]">
                                            {t('settings:studioSettings.adminProvider.vertex403Hint')}
                                          </div>
                                        )}
                                      {providerTestResult.provider === 'ai_studio' &&
                                        /spending cap|spend cap/i.test(providerTestResult.error) && (
                                          <div className="text-[10px] text-[#7dd3fc]">
                                            {t('settings:studioSettings.adminProvider.aiStudioSpendCapHint')}
                                          </div>
                                        )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>

                            {/* Developer Mode: Simulate Incoming Reel DM Tester */}
                            <div className="pt-3 border-t border-[#1E2E37]">
                              <InstagramDmBotSimulatorCard onOpenDmInbox={handleOpenDmInbox} />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          ) : (
            <>
          {/* Language Switcher */}
          <section
            data-testid="settings-language-section"
            className="space-y-2.5 bg-[#111215] border border-white/[0.09] rounded-xl p-4"
          >
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#f7f8f8]">
                  {t('settings:studioSettings.language.title')}
                </h3>
              </div>
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label={t('settings:studioSettings.language.groupAria')}
              >
                {supportedLanguages.map((langOpt) => (
                  <button
                    key={langOpt.code}
                    type="button"
                    data-testid={`settings-lang-${langOpt.code}`}
                    onClick={() => setLanguage(langOpt.code)}
                    className={`min-h-[44px] md:min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      language === langOpt.code
                        ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff]'
                        : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                    }`}
                  >
                    {langOpt.nativeName}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs text-[#8a8f98]">
              {t('settings:studioSettings.language.description')}
            </p>
          </section>

          {/* 0. Creator AI Profile Calibration & Product Tour */}
          {(onReplayProductTour || onRecalibrateProfile) && (
            <section
              data-testid="settings-profile-tour-section"
              className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#8b5cf6]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#F1F5F6]">
                    {t('settings:legacySettings.settingsProfileTourTitle')}
                  </h3>
                </div>
                <span
                  data-testid="settings-calibration-status"
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                    calibrationSummary.status === 'completed'
                      ? 'text-[#2BB3C0]'
                      : calibrationSummary.status === 'skipped'
                        ? 'text-[#38bdf8]'
                        : 'text-[#8CA0AB]'
                  }`}
                >
                  {calibrationSummary.status === 'completed' && (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {calibrationSummary.statusLabel}
                </span>
              </div>

              {calibrationSummary.status !== 'not-started' ? (
                <div
                  data-testid="settings-calibration-memory"
                  className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#A2B3BC]">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <UserIcon className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" aria-hidden="true" />
                      <span className="truncate font-medium text-[#E2EBEE]" data-testid="settings-calibration-user">
                        {calibrationSummary.whoLabel}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[#8CA0AB] tabular-nums">
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span data-testid="settings-calibration-when">
                        {calibrationSummary.whenFormatted}
                      </span>
                    </span>
                  </div>

                  {calibrationSummary.savedInfoItems.length > 0 && (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5 pt-2 border-t border-[#1A2830] text-[11px]">
                      {calibrationSummary.savedInfoItems.slice(0, 6).map((item) => (
                        <div key={item.label} className="min-w-0">
                          <dt className="text-[#7D939E] uppercase tracking-wider text-[10px] font-mono">
                            {item.label}
                          </dt>
                          <dd className="text-[#D7E2E7] truncate" title={item.value}>
                            {item.value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {t('settings:studioSettings.calibration.notStartedDesc')}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {onRecalibrateProfile && (
                  <button
                    type="button"
                    data-testid="settings-recalibrate-profile-btn"
                    onClick={() => {
                      onClose();
                      onRecalibrateProfile();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    {calibrationSummary.status === 'skipped'
                      ? t('settings:studioSettings.calibration.completeCalibrationBtn')
                      : t('settings:legacySettings.settingsRecalibrateBtn')}
                  </button>
                )}
                {onReanalyzeRadarProfile && (
                  <button
                    type="button"
                    data-testid="settings-reanalyze-radar-btn"
                    disabled={isReanalyzingRadar}
                    onClick={async () => {
                      setIsReanalyzingRadar(true);
                      setReanalyzeRadarNotice(null);
                      try {
                        const result = await onReanalyzeRadarProfile();
                        const tagCount = result.interestTags.length;
                        const statusNote =
                          result.source === 'database'
                            ? t('settings:studioSettings.calibration.matchedLibraryNote', {
                                count: result.count,
                              })
                            : result.radarStatus === 'seeding'
                              ? t('settings:studioSettings.calibration.seedingNote')
                              : t('settings:studioSettings.calibration.syncedNote');
                        setReanalyzeRadarNotice({
                          kind: 'success',
                          text: t('settings:studioSettings.calibration.reanalyzeSuccess', {
                            niche: result.nicheLabel,
                            tags: tagCount,
                            status: statusNote,
                          }),
                        });
                      } catch (err) {
                        setReanalyzeRadarNotice({
                          kind: 'error',
                          text:
                            err instanceof Error
                              ? err.message
                              : t('settings:studioSettings.calibration.reanalyzeError'),
                        });
                      } finally {
                        setIsReanalyzingRadar(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#2BB3C0] ${isReanalyzingRadar ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    {isReanalyzingRadar
                      ? t('settings:studioSettings.calibration.analyzingBtn')
                      : t('settings:studioSettings.calibration.reanalyzeBtn')}
                  </button>
                )}
                {onReplayProductTour && (
                  <button
                    type="button"
                    data-testid="settings-replay-tour-btn"
                    onClick={() => {
                      onClose();
                      onReplayProductTour();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                    {t('settings:legacySettings.settingsReplayTourBtn')}
                  </button>
                )}
              </div>

              {creatorProfile?.radarProfile?.interestTags &&
                creatorProfile.radarProfile.interestTags.length > 0 && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#8CA0AB]">
                    <span className="font-mono uppercase tracking-wider text-[#6D8591]">
                      {t('settings:studioSettings.calibration.videoRadarTagsLabel')}
                    </span>
                    {creatorProfile.radarProfile.interestTags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-[#1E2E37] bg-[#0D1418] px-1.5 py-0.5 font-mono text-[#B9CBD4]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

              {reanalyzeRadarNotice && (
                <p
                  data-testid="settings-reanalyze-radar-notice"
                  className={`text-[11px] leading-relaxed ${
                    reanalyzeRadarNotice.kind === 'error'
                      ? 'text-rose-300'
                      : 'text-[#2BB3C0]'
                  }`}
                >
                  {reanalyzeRadarNotice.text}
                </p>
              )}
            </section>
          )}

          {/* 1. Manual Video Production Goal */}
          <section className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#F1F5F6]">{t('settings:legacySettings.settingsVideoGoalTitle')}</h3>
              </div>
              {postedScriptsCount > 0 && settings.videosDone !== postedScriptsCount && (
                <button
                  type="button"
                  onClick={() => updateField('videosDone', postedScriptsCount)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-[#2BB3C0] hover:text-[#7DE3ED] bg-[#0D1418] border border-[#24353F] rounded cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  {t('settings:studioSettings.videoGoal.syncBtn', { count: postedScriptsCount })}
                </button>
              )}
            </div>
            <p className="text-xs text-[#8CA0AB] leading-relaxed">
              {t('settings:legacySettings.settingsVideoGoalDesc')}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="settings-videos-done" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('settings:legacySettings.settingsVideosDone')}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={t('settings:studioSettings.videoGoal.decreaseDoneAria')}
                    onClick={() => updateField('videosDone', Math.max(0, settings.videosDone - 1))}
                    className="p-2 text-[#D7E2E7] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <input
                    id="settings-videos-done"
                    type="number"
                    min={0}
                    max={9999}
                    inputMode="numeric"
                    value={settings.videosDone}
                    onChange={(e) =>
                      updateField('videosDone', Math.max(0, Math.min(9999, Number(e.target.value) || 0)))
                    }
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-center text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                  />
                  <button
                    type="button"
                    aria-label={t('settings:studioSettings.videoGoal.increaseDoneAria')}
                    onClick={() => updateField('videosDone', Math.min(9999, settings.videosDone + 1))}
                    className="p-2 text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-video-goal" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('settings:studioSettings.videoGoal.targetLabel')}
                </label>
                <input
                  id="settings-video-goal"
                  type="number"
                  min={1}
                  max={9999}
                  inputMode="numeric"
                  value={settings.videoGoalTarget}
                  onChange={(e) =>
                    updateField(
                      'videoGoalTarget',
                      Math.max(1, Math.min(9999, Number(e.target.value) || 1))
                    )
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            </div>
          </section>

          {/* 2. Optional Day X of Y Series Mode Toggle */}
          <section className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#F1F5F6]">
                    {t('settings:studioSettings.seriesMode.title')}
                  </h3>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {settings.seriesModeEnabled
                    ? t('settings:studioSettings.seriesMode.onDesc')
                    : t('settings:studioSettings.seriesMode.offDesc')}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={settings.seriesModeEnabled}
                data-testid="series-mode-toggle"
                onClick={() => updateField('seriesModeEnabled', !settings.seriesModeEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  settings.seriesModeEnabled
                    ? 'bg-[#38bdf8] border-[#38bdf8]'
                    : 'bg-[#111B21] border-[#2C404C]'
                }`}
              >
                <span className="sr-only">{t('settings:studioSettings.seriesMode.srToggle')}</span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    settings.seriesModeEnabled
                      ? 'translate-x-5.5 bg-[#070B0E]'
                      : 'translate-x-1 bg-[#8CA0AB]'
                  }`}
                />
              </button>
            </div>

            {settings.seriesModeEnabled && (
              <div className="pt-2 border-t border-[#1A2830] flex items-center justify-between gap-3">
                <label htmlFor="settings-series-total" className="text-xs font-medium text-[#A2B3BC]">
                  {t('settings:studioSettings.seriesMode.defaultLengthLabel')}
                </label>
                <input
                  id="settings-series-total"
                  type="number"
                  min={1}
                  max={365}
                  inputMode="numeric"
                  value={settings.seriesTotal}
                  onChange={(e) =>
                    updateField('seriesTotal', Math.max(1, Math.min(365, Number(e.target.value) || 30)))
                  }
                  className="w-24 px-2.5 py-1.5 text-xs font-mono tabular-nums text-right text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
                />
              </div>
            )}
          </section>

          {/* 2b. Optional Camera Gear & Lighting Kit */}
          <section
            data-testid="settings-camera-gear-section"
            className="space-y-2 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
          >
            <label htmlFor="settings-camera-gear" className="block text-sm font-semibold text-[#F1F5F6]">
              {t('settings:studioSettings.cameraGear.title')}
            </label>
            <p className="text-xs text-[#8CA0AB]">
              {t('settings:studioSettings.cameraGear.desc')}
            </p>
            <input
              id="settings-camera-gear"
              data-testid="settings-camera-gear-input"
              type="text"
              value={settings.cameraGear || ''}
              onChange={(e) => updateField('cameraGear', e.target.value)}
              placeholder={t('settings:studioSettings.cameraGear.placeholder')}
              className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </section>

          {/* 2c. DaVinci Resolve · Gravity Master Prompt Template */}
          <section
            data-testid="settings-gravity-master-section"
            className="space-y-2.5 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="settings-gravity-master-prompt"
                className="block text-sm font-semibold text-[#F1F5F6]"
              >
                {t('settings:studioSettings.gravityMaster.title')}
              </label>
              <button
                type="button"
                data-testid="settings-gravity-reset-btn"
                onClick={() => {
                  try {
                    window.localStorage.removeItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                  updateField('gravityMasterPrompt', undefined);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A2B3BC] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] rounded-md cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                {t('settings:studioSettings.gravityMaster.resetBtn')}
              </button>
            </div>
            <p className="text-xs text-[#8CA0AB]">
              {t('settings:studioSettings.gravityMaster.desc')}
            </p>
            <textarea
              id="settings-gravity-master-prompt"
              data-testid="settings-gravity-master-textarea"
              rows={6}
              value={settings.gravityMasterPrompt ?? DEFAULT_GRAVITY_MASTER_PROMPT}
              onChange={(e) => {
                const nextVal = e.target.value;
                const isDefault =
                  !nextVal.trim() || nextVal.trim() === DEFAULT_GRAVITY_MASTER_PROMPT.trim();
                try {
                  if (isDefault) {
                    window.localStorage.removeItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY);
                  } else {
                    window.localStorage.setItem(GRAVITY_MASTER_PROMPT_STORAGE_KEY, nextVal);
                  }
                } catch {
                  // ignore
                }
                updateField('gravityMasterPrompt', isDefault ? undefined : nextVal);
              }}
              className="w-full px-3 py-2 font-mono text-xs leading-relaxed text-[#E2EBEE] bg-[#0D1418] border border-[#24353F] rounded-md focus:outline-none focus:border-[#2BB3C0]"
            />
          </section>

          {/* 3. Advanced / Developer Mode (Collapsed & OFF by default) */}
          <section
            data-testid="settings-advanced-mode-section"
            className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#F1F5F6]">
                    {t('settings:studioSettings.advancedMode.title')}
                  </h3>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {advancedMode
                    ? t('settings:studioSettings.advancedMode.onDesc')
                    : t('settings:studioSettings.advancedMode.offDesc')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={advancedMode}
                data-testid="settings-advanced-mode-toggle"
                onClick={() => onToggleAdvancedMode?.(!advancedMode)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  advancedMode
                    ? 'bg-[#2BB3C0] border-[#2BB3C0]'
                    : 'bg-[#111B21] border-[#2C404C]'
                }`}
              >
                <span className="sr-only">
                  {t('settings:studioSettings.advancedMode.srToggle')}
                </span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    advancedMode
                      ? 'translate-x-5.5 bg-[#070B0E]'
                      : 'translate-x-1 bg-[#8CA0AB]'
                  }`}
                />
              </button>
            </div>

            {advancedMode && (
              <div
                data-testid="settings-advanced-controls"
                className="pt-3 border-t border-[#1A2830] space-y-2.5"
              >
                <div className="space-y-0.5">
                  <h4 className="text-xs font-semibold text-[#E2EBEE]">
                    {t('settings:studioSettings.advancedMode.reasoningTitle')}
                  </h4>
                  <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                    {t('settings:studioSettings.advancedMode.reasoningDesc')}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label={t('settings:studioSettings.advancedMode.reasoningGroupAria')}
                  className="grid grid-cols-3 gap-2"
                >
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((levelId) => {
                    const active = reasoningLevel === levelId;
                    return (
                      <button
                        key={levelId}
                        type="button"
                        data-testid={`settings-reasoning-${levelId}`}
                        aria-pressed={active}
                        onClick={() => onChangeReasoningLevel(levelId)}
                        className={`px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0C1D22] border-[#2BB3C0] text-[#F1F5F6]'
                            : 'bg-[#0D1418] border-[#1E2E37] text-[#8CA0AB] hover:text-[#E2EBEE] hover:border-[#2C404C]'
                        }`}
                      >
                        <div
                          className={`font-mono text-xs font-semibold ${
                            active ? 'text-[#2BB3C0]' : 'text-[#D7E2E7]'
                          }`}
                        >
                          {t(`settings:studioSettings.advancedMode.levels.${levelId}.label`)}
                        </div>
                        <div className="text-[11px] text-[#7D939E] leading-tight mt-0.5">
                          {t(`settings:studioSettings.advancedMode.levels.${levelId}.note`)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {isEffectiveAdmin && (
                  <div className="pt-3 border-t border-[#1A2830]">
                    <InstagramDmBotSimulatorCard onOpenDmInbox={handleOpenDmInbox} />
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Integrations: Instagram DM Bot */}
          <InstagramDmBotIntegrationsPanel
            isAdmin={isEffectiveAdmin}
            isGuestSession={isGuestSession}
            onOpenDmInbox={handleOpenDmInbox}
          />

          {/* 4. Auto Doc Sync & Carousel Image Sync */}
          <section
            data-testid="settings-sync-section"
            className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
          >
            <div className="flex items-center gap-2">
              <CloudUpload className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#F1F5F6]">
                {t('settings:studioSettings.sync.title')}
              </h3>
            </div>

            {/* Auto Doc Sync Toggle */}
            <div className="pt-1 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#F1F5F6]">
                    {t('settings:studioSettings.sync.autoDocsTitle')}
                  </span>
                  <span className="font-mono text-[11px] text-[#7D939E]">
                    {t('settings:studioSettings.sync.docsLinkedSummary', {
                      linked: linkedDocsCount,
                      pendingSuffix:
                        pendingDocsCount > 0
                          ? t('settings:studioSettings.sync.docsPendingSuffix', {
                              pending: pendingDocsCount,
                            })
                          : '',
                    })}
                  </span>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {autoDocSyncEnabled
                    ? hasGoogleDocsToken
                      ? t('settings:studioSettings.sync.docsOnAuthorized')
                      : t('settings:studioSettings.sync.docsOnUnauthorized')
                    : t('settings:studioSettings.sync.docsOff')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoDocSyncEnabled}
                data-testid="settings-auto-doc-sync-toggle"
                onClick={() => onRequestToggleAutoDocSync?.(!autoDocSyncEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  autoDocSyncEnabled
                    ? 'bg-[#38bdf8] border-[#38bdf8]'
                    : 'bg-[#111B21] border-[#2C404C]'
                }`}
              >
                <span className="sr-only">{t('settings:studioSettings.sync.docsSrToggle')}</span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    autoDocSyncEnabled
                      ? 'translate-x-5.5 bg-[#070B0E]'
                      : 'translate-x-1 bg-[#8CA0AB]'
                  }`}
                />
              </button>
            </div>

            {onSyncDocsNow && linkedDocsCount > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSyncingDocs || !hasGoogleDocsToken}
                  onClick={onSyncDocsNow}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] rounded cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncingDocs ? 'animate-spin text-[#2BB3C0]' : ''}`} />
                  {isSyncingDocs
                    ? t('settings:studioSettings.sync.syncingDocsBtn')
                    : t('settings:studioSettings.sync.syncPendingDocsBtn', {
                        count: pendingDocsCount,
                      })}
                </button>
              </div>
            )}

            {/* Auto Image Sync Toggle */}
            <div className="pt-3 border-t border-[#1A2830] flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#F1F5F6]">
                    {t('settings:studioSettings.sync.autoImageTitle')}
                  </span>
                  {imageSyncSummary && (
                    <span className="font-mono text-[11px] text-[#7D939E]">
                      {t('settings:studioSettings.sync.imageCloudSummary', {
                        synced: imageSyncSummary.syncedToCloud,
                        total: imageSyncSummary.totalReferenced,
                      })}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {autoImageSyncEnabled
                    ? isCloudSignedIn
                      ? t('settings:studioSettings.sync.imageOnSignedIn')
                      : t('settings:studioSettings.sync.imageOnSignedOut')
                    : t('settings:studioSettings.sync.imageOff')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoImageSyncEnabled}
                data-testid="settings-auto-image-sync-toggle"
                onClick={() => onToggleAutoImageSync?.(!autoImageSyncEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  autoImageSyncEnabled
                    ? 'bg-[#2BB3C0] border-[#2BB3C0]'
                    : 'bg-[#111B21] border-[#2C404C]'
                }`}
              >
                <span className="sr-only">{t('settings:studioSettings.sync.imageSrToggle')}</span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    autoImageSyncEnabled
                      ? 'translate-x-5.5 bg-[#070B0E]'
                      : 'translate-x-1 bg-[#8CA0AB]'
                  }`}
                />
              </button>
            </div>

            {onSyncImagesNow && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSyncingImages || !isCloudSignedIn}
                  onClick={onSyncImagesNow}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] hover:bg-[#132028] border border-[#24353F] rounded cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isSyncingImages ? 'animate-spin text-[#2BB3C0]' : ''}`} />
                  {isSyncingImages
                    ? t('settings:studioSettings.sync.syncingPhotosBtn')
                    : t('settings:studioSettings.sync.syncPhotosNowBtn')}
                </button>
              </div>
            )}
          </section>

          {/* 5. Cloud Sync & Local Backup Safety */}
          <section
            data-testid="settings-cloud-backup-section"
            className="space-y-3 bg-[#090F13] border border-[#1A2830] rounded-lg p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {cloudQuotaPaused ? (
                  <CloudOff className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                )}
                <h3 className="text-sm font-semibold text-[#F1F5F6]">
                  {t('settings:studioSettings.backup.title')}
                </h3>
              </div>
              <span className="font-mono text-[11px] text-[#8CA0AB] tabular-nums shrink-0">
                {t('settings:studioSettings.backup.localItemsCount', {
                  count: localWorkspaceItemCount,
                })}
                {pendingCloudSyncCount > 0
                  ? t('settings:studioSettings.backup.queuedSuffix', {
                      count: pendingCloudSyncCount,
                    })
                  : ''}
              </span>
            </div>

            <p className="text-xs text-[#8CA0AB] leading-relaxed">
              {cloudQuotaPaused
                ? t('settings:studioSettings.backup.pausedDesc')
                : isCloudSignedIn
                  ? t('settings:studioSettings.backup.activeDesc')
                  : t('settings:studioSettings.backup.localOnlyDesc')}
            </p>

            {backupNotice && (
              <div
                role="status"
                className={`px-3 py-2 rounded-md border text-xs ${
                  backupNotice.kind === 'error'
                    ? 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#FCA5A5]'
                    : 'bg-[#10B981]/10 border-[#10B981]/35 text-[#A7F3D0]'
                }`}
              >
                {backupNotice.text}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onDownloadWorkspaceBackup && (
                <button
                  type="button"
                  data-testid="download-workspace-backup-btn"
                  onClick={() => {
                    try {
                      const file = onDownloadWorkspaceBackup();
                      setBackupNotice({
                        kind: 'success',
                        text: t('settings:studioSettings.backup.downloadSuccess', { file }),
                      });
                    } catch (err) {
                      setBackupNotice({
                        kind: 'error',
                        text:
                          err instanceof Error
                            ? err.message
                            : t('settings:studioSettings.backup.downloadError'),
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#4AD1DF] rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('settings:studioSettings.backup.downloadBtn')}
                </button>
              )}

              {onRestoreWorkspaceBackupFile && (
                <>
                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setIsRestoringBackup(true);
                      setBackupNotice(null);
                      void onRestoreWorkspaceBackupFile(file)
                        .then((res) => {
                          setBackupNotice({
                            kind: 'success',
                            text: t('settings:studioSettings.backup.restoreSuccess', {
                              count: res.itemCount,
                            }),
                          });
                        })
                        .catch((err) => {
                          setBackupNotice({
                            kind: 'error',
                            text:
                              err instanceof Error
                                ? err.message
                                : t('settings:studioSettings.backup.restoreError'),
                          });
                        })
                        .finally(() => {
                          setIsRestoringBackup(false);
                        });
                    }}
                  />
                  <button
                    type="button"
                    disabled={isRestoringBackup}
                    data-testid="restore-workspace-backup-btn"
                    onClick={() => backupFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {isRestoringBackup
                      ? t('settings:studioSettings.backup.restoringBtn')
                      : t('settings:studioSettings.backup.restoreBtn')}
                  </button>
                </>
              )}

              {(cloudQuotaPaused || isCloudSignedIn) && onRetryCloudSync && (
                <button
                  type="button"
                  data-testid="settings-retry-cloud-sync-btn"
                  onClick={onRetryCloudSync}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('settings:studioSettings.backup.syncNowBtn')}
                </button>
              )}
            </div>

            {cloudQuotaPaused && firestoreUpgradeUrl && (
              <div className="pt-2 border-t border-[#1A2830] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8CA0AB]">
                <span className="inline-flex items-center gap-1.5">
                  <HardDriveDownload className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  {t('settings:studioSettings.backup.upgradePrompt')}
                </span>
                <a
                  href={firestoreUpgradeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#2BB3C0] hover:text-[#4AD1DF]"
                >
                  {t('settings:studioSettings.backup.upgradeLink')}
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            )}
          </section>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1A2830] bg-[#090F13] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer"
          >
            {t('settings:studioSettings.doneBtn')}
          </button>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
