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
import { useLanguage } from '../i18n/LanguageContext';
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
          text: `Cannot switch to Vertex AI until required environment variables are configured: ${providerReadiness.vertexAi.missingEnvVars.join(', ')}.`,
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
            text: data.error || 'Could not switch server AI provider.',
          });
          return;
        }
        setProviderTestResult(null);
        setProviderNotice({
          kind: 'success',
          text:
            nextProvider === 'vertex_ai'
              ? `Active server provider switched to Vertex AI (${data.providerLocation || providerLocation}).`
              : 'Active server provider switched to Google AI Studio.',
        });
        void refreshRouterDiagnostics();
      } catch (err) {
        setProviderNotice({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Failed to update AI provider.',
        });
      } finally {
        setIsSwitchingProvider(false);
      }
    },
    [isSwitchingProvider, providerLocation, providerReadiness, refreshRouterDiagnostics]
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
          text: data.error || 'Could not update Vertex Max Power setting.',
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
        text: err instanceof Error ? err.message : 'Failed to update Vertex Max Power setting.',
      });
    } finally {
      setIsSwitchingProvider(false);
    }
  }, [isSwitchingProvider, refreshRouterDiagnostics, vertexPowerMode]);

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
        error: err instanceof Error ? err.message : 'Provider connectivity check failed.',
      });
    } finally {
      setIsTestingProvider(false);
    }
  }, [activeServerProvider, isTestingProvider, providerLocation, refreshRouterDiagnostics, vertexPowerMode]);

  useEffect(() => {
    if (open) {
      void refreshRouterDiagnostics();
    }
  }, [open, activeSettingsTab, refreshRouterDiagnostics]);

  const calibrationSummary = buildCalibrationSummary(
    creatorProfile,
    activeUserIdentity,
    language === 'ro' ? 'ro-RO' : 'en-US'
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
        aria-label="Studio Settings"
        data-testid="studio-settings-modal"
        className="w-full max-w-2xl bg-[#0D1418] border border-[#24353F] rounded-xl shadow-2xl overflow-hidden transition-all"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#1A2830] flex items-center justify-between gap-3 bg-[#090F13]">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-[#38bdf8]" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold text-[#F1F5F6]">{t('settingsTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close studio settings"
            className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Settings Tab Bar: General | Voice DNA | AI Engine & Quota | Integrations */}
        <div
          role="tablist"
          aria-label="Settings sections"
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
            <span>General</span>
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
            <span>Voice DNA</span>
            {voiceDna && (
              <span
                className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                  voiceDna.enabled
                    ? 'bg-[#38bdf8]/15 text-[#38bdf8]'
                    : 'bg-[#1A2830] text-[#8CA0AB]'
                }`}
              >
                {voiceDna.enabled ? `${voiceDna.measuredWpm} WPM` : 'OFF'}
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
            <span>AI Engine &amp; Quota</span>
            <span
              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                hasSavedByok
                  ? 'bg-[#34D399]/15 text-[#34D399]'
                  : 'bg-[#2BB3C0]/15 text-[#7DE3ED]'
              }`}
            >
              {hasSavedByok ? 'Personal API Key' : 'Shared Quota'}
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
            <span>Integrations</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#38bdf8]">
              IG DM Bot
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
                        Bring Your Own Gemini API Key (Optional)
                      </h3>
                    </div>
                    <p className="text-xs text-[#8CA0AB] leading-relaxed">
                      Using our shared free quota? Paste your own free Google AI Studio API key for dedicated personal limits.
                    </p>
                  </div>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="byok-get-free-key-link"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#10242D] hover:bg-[#173542] border border-[#2BB3C0]/45 text-[11px] font-semibold text-[#7DE3ED] shrink-0"
                  >
                    <span>Get Free Key</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                </div>

                <div className="space-y-2 pt-1">
                  <label htmlFor="byok-api-key-input" className="block text-xs font-medium text-[#C6D4DB]">
                    Google AI Studio API Key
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
                    placeholder="AIzaSy..."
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
                            text: data.error || 'Could not verify that API key. Please check it and try again.',
                          });
                          return;
                        }
                        saveStoredByokGeminiKey(trimmed);
                        setHasSavedByok(true);
                        setByokNotice({
                          kind: 'success',
                          text: 'Personal Gemini API key verified and saved locally in this browser.',
                        });
                        void refreshRouterDiagnostics();
                      } catch (err) {
                        setByokNotice({
                          kind: 'error',
                          text: err instanceof Error ? err.message : 'Network error testing API key.',
                        });
                      } finally {
                        setIsTestingByok(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isTestingByok ? 'Testing Key...' : 'Test & Save Key'}</span>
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
                        text: 'Removed personal key. Now using YouTuMax Shared Quota.',
                      });
                      void refreshRouterDiagnostics();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#E2EBEE] bg-[#0D1418] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <span>Remove / Use Default</span>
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
                      Advanced / Usage Diagnostics
                    </span>
                    <span
                      data-testid="ai-engine-quota-source-badge"
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
                        hasSavedByok
                          ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                          : 'bg-[#2BB3C0]/15 border-[#2BB3C0]/40 text-[#7DE3ED]'
                      }`}
                    >
                      {hasSavedByok ? 'Personal API Key' : 'Shared Quota'}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-[#8CA0AB]">
                    {advancedAccordionOpen ? 'Hide' : 'Show'}
                  </span>
                </button>

                {advancedAccordionOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#1A2830] space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          Active Quota Source
                        </span>
                        <p className="text-[11px] text-[#8CA0AB]">
                          {hasSavedByok
                            ? 'Requests route through your personal Google AI Studio API key with automatic 3-tier fallback protection.'
                            : 'Requests route through the shared 3-tier AI Router with persistent caching and automatic 429 fallback.'}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#F1F5F6] shrink-0">
                        {hasSavedByok ? 'Personal API Key' : 'Shared Quota'}
                      </span>
                    </div>

                    <div className="pt-3 border-t border-[#1A2830] flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-xs font-semibold text-[#F1F5F6]">
                          Deep Reasoning
                        </span>
                        <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                          Escalates heavy multimodal &amp; strategy tasks from fast low-thinking mode to medium/high thinking depth. Default OFF to preserve quota and speed.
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
                        <span className="sr-only">Toggle Deep Reasoning</span>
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
                            Session Usage &amp; Prefix Cache Diagnostics
                          </span>
                          <p className="text-[11px] text-[#8CA0AB]">
                            Live read-only token, prompt-cache hit, and DB-cache counters for your active key scope.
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
                          <span>Refresh</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            Cached Prefix Tokens
                          </div>
                          <div
                            data-testid="diag-cached-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#34D399] mt-0.5"
                          >
                            {(routerDiagnostics?.totalCachedContentTokens ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            Input Tokens
                          </div>
                          <div
                            data-testid="diag-input-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.totalPromptTokens ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            Output Tokens
                          </div>
                          <div
                            data-testid="diag-output-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.totalOutputTokens ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            Thinking Tokens
                          </div>
                          <div
                            data-testid="diag-thoughts-tokens"
                            className="text-sm font-mono font-bold tabular-nums text-[#7DE3ED] mt-0.5"
                          >
                            {(routerDiagnostics?.totalThoughtsTokens ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            DB Cache Hits
                          </div>
                          <div
                            data-testid="diag-db-cache-hits"
                            className="text-sm font-mono font-bold tabular-nums text-[#38bdf8] mt-0.5"
                          >
                            {(routerDiagnostics?.cacheHits ?? 0).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2">
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                            Model Calls
                          </div>
                          <div
                            data-testid="diag-model-calls"
                            className="text-sm font-mono font-bold tabular-nums text-[#F1F5F6] mt-0.5"
                          >
                            {(routerDiagnostics?.calls ?? 0).toLocaleString()}
                          </div>
                        </div>
                      </div>

                      {routerDiagnostics?.lastModelUsed && (
                        <div className="text-[11px] font-mono text-[#7D939E]">
                          Last routed: {routerDiagnostics.lastModelUsed}
                          {routerDiagnostics.lastTier ? ` (${routerDiagnostics.lastTier})` : ''}
                        </div>
                      )}

                      {canManageProvider && !isGuestSession && (
                        <div
                          data-testid="diag-admin-provider-status"
                          className="rounded border border-[#1E2E37] bg-[#0D1418] px-2.5 py-2 space-y-1 text-[11px] font-mono"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">Active Server Provider</span>
                            <span data-testid="diag-active-provider-name" className="text-[#7DE3ED] font-semibold">
                              {hasSavedByok
                                ? 'Google AI Studio (BYOK Override)'
                                : activeProviderLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">Active Profile</span>
                            <span
                              data-testid="diag-active-routing-profile"
                              className={
                                !hasSavedByok && activeRoutingProfileLabel === 'Vertex Max Power'
                                  ? 'text-[#38bdf8] font-semibold'
                                  : 'text-[#6EE7B7] font-semibold'
                              }
                            >
                              {hasSavedByok ? 'AI Studio Lean (BYOK Override)' : activeRoutingProfileLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">Last Model Used</span>
                            <span data-testid="diag-last-model-used" className="text-[#F1F5F6] font-semibold">
                              {routerDiagnostics?.lastModelUsed || 'None yet'}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[#7D939E] shrink-0">Last Upstream Error</span>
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
                                : 'None'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7D939E]">Structured Self-Repairs / Fallbacks</span>
                            <span data-testid="diag-structured-repairs" className="text-[#F1F5F6] font-semibold">
                              {routerDiagnostics?.structuredRepairCount ?? 0} repairs ·{' '}
                              {routerDiagnostics?.structuredFallbackCount ?? 0} fallbacks
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[#7D939E] shrink-0">Last Structured Failure</span>
                            <span
                              data-testid="diag-last-structured-failure"
                              className={
                                routerDiagnostics?.lastStructuredFailure
                                  ? 'text-[#FCA5A5] text-right break-words'
                                  : 'text-[#6EE7B7]'
                              }
                            >
                              {routerDiagnostics?.lastStructuredFailure || 'None'}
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
                                Developer Mode
                              </span>
                            </div>
                            <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                              Admin-only switch for server AI infrastructure between Google AI Studio and Vertex AI.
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
                            <span className="sr-only">Toggle Developer Mode</span>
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
                                  AI Provider Switch (AI Studio &harr; Vertex AI)
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-0.5">
                                  Personal BYOK keys always route through Google AI Studio.
                                </p>
                              </div>
                              <span
                                data-testid="active-server-provider-badge"
                                className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold border bg-[#10242D] border-[#2BB3C0]/40 text-[#7DE3ED] shrink-0"
                              >
                                {activeServerProvider === 'vertex_ai'
                                  ? `Vertex AI (${providerLocation})`
                                  : 'AI Studio'}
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
                                    Google AI Studio
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                      providerReadiness?.aiStudio.ready
                                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                                        : 'bg-[#38bdf8]/15 border-[#38bdf8]/40 text-[#7dd3fc]'
                                    }`}
                                  >
                                    {providerReadiness?.aiStudio.ready
                                      ? 'Configured'
                                      : 'Missing env var: GEMINI_API_KEY'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-1">
                                  Monthly Credits / API Key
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
                                    Vertex AI
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                                      providerReadiness?.vertexAi.ready
                                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-[#6EE7B7]'
                                        : 'bg-[#38bdf8]/15 border-[#38bdf8]/40 text-[#7dd3fc]'
                                    }`}
                                  >
                                    {providerReadiness?.vertexAi.ready
                                      ? 'Configured'
                                      : `Missing env var: ${
                                          providerReadiness?.vertexAi.missingEnvVars[0] ||
                                          'GOOGLE_CLOUD_PROJECT'
                                        }`}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#8CA0AB] mt-1">
                                  Google Cloud Billing ({providerReadiness?.vertexAi.location || 'global'})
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
                                      ? 'Vertex AI configuration notice:'
                                      : 'Vertex AI environment checklist required before switching:'}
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
                                        : '[MISSING] GOOGLE_CLOUD_PROJECT (lowercase Project ID, or project_id inside GOOGLE_VERTEX_CREDENTIALS_JSON)'}
                                  </li>
                                  {providerReadiness.vertexAi.projectConfigured &&
                                    providerReadiness.vertexAi.projectWarning && (
                                      <li className="text-[#7dd3fc]">
                                        [NOTE] {providerReadiness.vertexAi.projectWarning} Using credentials.project_id instead.
                                      </li>
                                    )}
                                  <li>
                                    [OK] GOOGLE_CLOUD_LOCATION={providerReadiness.vertexAi.location}
                                  </li>
                                  <li>
                                    {providerReadiness.vertexAi.authSource !== 'missing'
                                      ? `[OK] Auth (${providerReadiness.vertexAi.authSource})`
                                      : '[MISSING] GOOGLE_VERTEX_CREDENTIALS_JSON or Cloud Run ADC'}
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
                                    Vertex Max Power (Hydrogen Everywhere)
                                  </div>
                                  <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                                    Routes heavy &amp; creative tasks to Gemini 4 Hydrogen (HIGH/MEDIUM) and utility tasks to Gemini 3.8 Flash.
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
                                  <span className="sr-only">Toggle Vertex Max Power (Hydrogen Everywhere)</span>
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
                                    ? 'Runs a lightweight Hydrogen health check through Vertex Max Power.'
                                    : 'Runs a 1-token Tier 3 health check through the active server provider.'}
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
                                    {isTestingProvider ? 'Testing...' : 'Test Active Provider'}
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
                                    <span>Active Provider: {providerTestResult.providerLabel}</span>
                                    <span className="font-semibold">
                                      {providerTestResult.status}
                                      {!providerTestResult.ok && providerTestResult.errorCode
                                        ? ` · HTTP ${providerTestResult.errorCode}`
                                        : ''}
                                      {providerTestResult.ok && providerTestResult.latencyMs > 0
                                        ? ` · ${providerTestResult.latencyMs} ms`
                                        : ''}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] text-[#C6D4DB]">
                                    Model responded: {providerTestResult.modelResponded}
                                  </div>
                                  {!providerTestResult.ok && providerTestResult.error && (
                                    <div className="text-[11px] text-[#FCA5A5] pt-0.5 break-words space-y-1">
                                      <div>{providerTestResult.error}</div>
                                      {providerTestResult.provider === 'vertex_ai' &&
                                        providerTestResult.errorCode === 403 && (
                                          <div className="text-[10px] text-[#7dd3fc]">
                                            Verify GOOGLE_CLOUD_PROJECT is the lowercase GCP Project ID (not display name), Vertex AI API is enabled, billing is linked, and the service account / Cloud Run ADC has roles/aiplatform.user.
                                          </div>
                                        )}
                                      {providerTestResult.provider === 'ai_studio' &&
                                        /spending cap|spend cap/i.test(providerTestResult.error) && (
                                          <div className="text-[10px] text-[#7dd3fc]">
                                            Google AI Studio monthly project spending cap reached (ai.studio/spend). Raise the cap, switch to Vertex AI, or add a personal BYOK key.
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
                <h3 className="text-sm font-semibold text-[#f7f8f8]">{t('language.label') !== 'language.label' ? t('language.label') : t('languageLabel')}</h3>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Interface language">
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
            <p className="text-xs text-[#8a8f98]">{t('language.description') !== 'language.description' ? t('language.description') : t('languageDesc')}</p>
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
                    {t('settingsProfileTourTitle')}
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
                  Calibrate your niche, growth goals, and voice DNA so every AI endpoint adapts to your channel.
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
                      ? 'Complete Calibration'
                      : t('settingsRecalibrateBtn')}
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
                            ? `matched ${result.count} library videos`
                            : result.radarStatus === 'seeding'
                              ? 'warming up initial VideoRadar batch in background'
                              : 'VideoRadar library synced';
                        setReanalyzeRadarNotice({
                          kind: 'success',
                          text: `Updated "${result.nicheLabel}" (${tagCount} interest tags) — ${statusNote}.`,
                        });
                      } catch (err) {
                        setReanalyzeRadarNotice({
                          kind: 'error',
                          text:
                            err instanceof Error
                              ? err.message
                              : 'Could not re-analyze profile and interests.',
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
                    {isReanalyzingRadar ? 'Analyzing…' : 'Re-analyze Profile & Interests'}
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
                    {t('settingsReplayTourBtn')}
                  </button>
                )}
              </div>

              {creatorProfile?.radarProfile?.interestTags &&
                creatorProfile.radarProfile.interestTags.length > 0 && (
                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#8CA0AB]">
                    <span className="font-mono uppercase tracking-wider text-[#6D8591]">
                      VideoRadar Tags:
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
                <h3 className="text-sm font-semibold text-[#F1F5F6]">{t('settingsVideoGoalTitle')}</h3>
              </div>
              {postedScriptsCount > 0 && settings.videosDone !== postedScriptsCount && (
                <button
                  type="button"
                  onClick={() => updateField('videosDone', postedScriptsCount)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-[#2BB3C0] hover:text-[#7DE3ED] bg-[#0D1418] border border-[#24353F] rounded cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Sync ({postedScriptsCount})
                </button>
              )}
            </div>
            <p className="text-xs text-[#8CA0AB] leading-relaxed">
              {t('settingsVideoGoalDesc')}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label htmlFor="settings-videos-done" className="block text-xs font-medium text-[#A2B3BC]">
                  {t('settingsVideosDone')}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Decrease videos done"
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
                    aria-label="Increase videos done"
                    onClick={() => updateField('videosDone', Math.min(9999, settings.videosDone + 1))}
                    className="p-2 text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-video-goal" className="block text-xs font-medium text-[#A2B3BC]">
                  Video Goal (Target)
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
                    Series Mode (Day X of Y)
                  </h3>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {settings.seriesModeEnabled
                    ? 'ON: Scripts, hooks, captions, and headers include episodic "Day X of Y" numbering.'
                    : 'OFF: Standalone videos with no "Day X of Y" labels or AI prompts.'}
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
                <span className="sr-only">Toggle Series Mode (Day X of Y)</span>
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
                  Default Series Length (Days)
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
              Camera Gear &amp; Lighting Kit (Optional)
            </label>
            <p className="text-xs text-[#8CA0AB]">
              Used by Video Blueprint Remix &amp; Filming Mode to tailor camera movement and lighting instructions to your actual gear.
            </p>
            <input
              id="settings-camera-gear"
              data-testid="settings-camera-gear-input"
              type="text"
              value={settings.cameraGear || ''}
              onChange={(e) => updateField('cameraGear', e.target.value)}
              placeholder="e.g., Phone on tripod, window light, clip-on mic"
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
                DaVinci Resolve · Gravity Master Prompt Template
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
                Reset to Default
              </button>
            </div>
            <p className="text-xs text-[#8CA0AB]">
              Permanent editing rules merged automatically above your Session Inputs and Reference Script in the Scripts tab.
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
                    Advanced / Developer Mode
                  </h3>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {advancedMode
                    ? 'ON: Exposes manual AI reasoning depth controls and optional model/system telemetry across the workspace.'
                    : 'OFF: Keeps the creator workspace clean by hiding manual reasoning selectors and technical diagnostics.'}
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
                <span className="sr-only">Toggle Advanced / Developer Mode</span>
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
                    AI Reasoning Depth
                  </h4>
                  <p className="text-[11px] text-[#8CA0AB] leading-relaxed">
                    Choose <strong className="text-[#D7E2E7]">LOW</strong> for instant UI actions, <strong className="text-[#D7E2E7]">MEDIUM</strong> for scripts &amp; strategy, or <strong className="text-[#D7E2E7]">HIGH</strong> for deep multi-step audits.
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Select AI reasoning depth"
                  className="grid grid-cols-3 gap-2"
                >
                  {(
                    [
                      { id: 'LOW', label: 'LOW', note: 'Fastest' },
                      { id: 'MEDIUM', label: 'MEDIUM', note: 'Balanced depth' },
                      { id: 'HIGH', label: 'HIGH', note: 'Deep reasoning' },
                    ] as const
                  ).map((opt) => {
                    const active = reasoningLevel === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-reasoning-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => onChangeReasoningLevel(opt.id)}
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
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-[#7D939E] leading-tight mt-0.5">
                          {opt.note}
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
                Auto Doc &amp; Image Sync
              </h3>
            </div>

            {/* Auto Doc Sync Toggle */}
            <div className="pt-1 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#F1F5F6]">
                    Auto Google Docs Sync
                  </span>
                  <span className="font-mono text-[11px] text-[#7D939E]">
                    ({linkedDocsCount} linked{pendingDocsCount > 0 ? ` · ${pendingDocsCount} pending` : ''})
                  </span>
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {autoDocSyncEnabled
                    ? hasGoogleDocsToken
                      ? 'ON: Automatically updates dedicated Google Docs created from your scripts.'
                      : 'ON: Authorize Google Docs in Vault → Docs to push automatic edits.'
                    : 'OFF: Prompts before updating any linked Google Doc. Appended series docs stay manual.'}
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
                <span className="sr-only">Toggle Auto Google Docs Sync</span>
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
                  {isSyncingDocs ? 'Syncing Docs...' : `Sync Pending Docs (${pendingDocsCount})`}
                </button>
              </div>
            )}

            {/* Auto Image Sync Toggle */}
            <div className="pt-3 border-t border-[#1A2830] flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#F1F5F6]">
                    Auto Carousel Image Sync
                  </span>
                  {imageSyncSummary && (
                    <span className="font-mono text-[11px] text-[#7D939E]">
                      ({imageSyncSummary.syncedToCloud}/{imageSyncSummary.totalReferenced} cloud)
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#8CA0AB] leading-relaxed">
                  {autoImageSyncEnabled
                    ? isCloudSignedIn
                      ? 'ON: Carousel photos auto-sync securely across your phone, tablet, and desktop.'
                      : 'ON: Photos save locally now and sync to cloud automatically once signed in.'
                    : 'OFF: Carousel photos stay stored in this browser only.'}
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
                <span className="sr-only">Toggle Auto Carousel Image Sync</span>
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
                  {isSyncingImages ? 'Syncing Photos...' : 'Sync Carousel Photos Now'}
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
                  Cloud Sync &amp; Local Backup Safety
                </h3>
              </div>
              <span className="font-mono text-[11px] text-[#8CA0AB] tabular-nums shrink-0">
                {localWorkspaceItemCount} local items
                {pendingCloudSyncCount > 0 ? ` · ${pendingCloudSyncCount} queued` : ''}
              </span>
            </div>

            <p className="text-xs text-[#8CA0AB] leading-relaxed">
              {cloudQuotaPaused
                ? 'Cloud sync is temporarily paused. Every edit continues saving automatically in this browser and stays queued so nothing is overwritten.'
                : isCloudSignedIn
                  ? 'Real-time Cloud Sync is active across your signed-in devices, including uploaded carousel photos, while changes also mirror locally in your browser.'
                  : 'You are working in local browser storage. Sign in to enable live Cloud Sync for scripts, boards, notes, settings, and photos across all devices, or download a full backup file anytime.'}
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
                        text: `Downloaded full backup (${file}).`,
                      });
                    } catch (err) {
                      setBackupNotice({
                        kind: 'error',
                        text:
                          err instanceof Error ? err.message : 'Could not create backup file.',
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#4AD1DF] rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download Full Backup (.json)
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
                            text: `Restored ${res.itemCount} workspace items from backup and queued them for cloud sync.`,
                          });
                        })
                        .catch((err) => {
                          setBackupNotice({
                            kind: 'error',
                            text:
                              err instanceof Error ? err.message : 'Could not restore backup file.',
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
                    {isRestoringBackup ? 'Restoring...' : 'Restore Backup (.json)'}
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
                  Sync Now
                </button>
              )}
            </div>

            {cloudQuotaPaused && firestoreUpgradeUrl && (
              <div className="pt-2 border-t border-[#1A2830] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8CA0AB]">
                <span className="inline-flex items-center gap-1.5">
                  <HardDriveDownload className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  Need higher daily database reads immediately?
                </span>
                <a
                  href={firestoreUpgradeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#2BB3C0] hover:text-[#4AD1DF]"
                >
                  Upgrade Cloud Sync Plan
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
            Done
          </button>
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
