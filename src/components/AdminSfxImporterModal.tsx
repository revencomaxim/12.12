import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Database,
  ExternalLink,
  FileAudio,
  FolderArchive,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { aiFetch, getActiveAuthToken } from '../utils/aiClientUtils';
import { ObsidianSelect, type ObsidianSelectOption } from './ObsidianSelect';
import {
  SFX_CATEGORIES,
  type CuratedSfxPackPresetStatus,
  type SfxImportJob,
  type SfxLicenseType,
} from '../types/sfxLibrary';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface AdminSfxImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCatalogMutated: () => void;
}

type ImporterTabId = 'presets' | 'url' | 'zip' | 'files';

interface StarterPackStatus {
  sourceName: string;
  expectedCount: number;
  importedCount: number;
  isImported: boolean;
}

interface SfxConnectionTestResponse {
  ok: boolean;
  r2: {
    ok: boolean;
    error?: string;
    bucketConfigured: boolean;
    publicUrlConfigured: boolean;
  };
  supabase: {
    ok: boolean;
    error?: string;
    tableExists: boolean;
    rowCount: number;
  };
}

interface SfxAudioSampleInspection {
  id: string;
  title: string;
  sourceName?: string;
  r2Key: string;
  bytesInR2: number;
  validHeader: boolean;
  format: string;
  bitsPerSample: number | null;
  sampleRate: number | null;
  channels: number | null;
  durationMs: number | null;
  peakAmplitude: number | null;
  verdict: 'HEALTHY' | 'CORRUPTED / SILENT';
  detail?: string;
}

interface SfxInspectSampleResponse {
  ok: boolean;
  allHealthy?: boolean;
  error?: string;
  samples: SfxAudioSampleInspection[];
}

const ACTIVE_STATUSES = new Set<SfxImportJob['status']>([
  'queued',
  'downloading',
  'extracting',
  'uploading',
]);

const LICENSE_OPTIONS: ObsidianSelectOption[] = [
  { value: 'cc0', label: 'CC0 1.0 (Public Domain)' },
  { value: 'original', label: 'Original / Owned' },
];

function formatJobStatusLabel(status: SfxImportJob['status']): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'downloading':
      return 'Downloading Archive...';
    case 'extracting':
      return 'Extracting ZIP...';
    case 'uploading':
      return 'Uploading to R2 & Catalog...';
    case 'completed':
      return 'Import Complete';
    case 'failed':
      return 'Import Failed';
    default:
      return status;
  }
}

export const AdminSfxImporterModal: React.FC<AdminSfxImporterModalProps> = ({
  isOpen,
  onClose,
  onCatalogMutated,
}) => {
  useRequireNamespace('workspace');
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<ImporterTabId>('presets');
  const [presets, setPresets] = useState<CuratedSfxPackPresetStatus[]>([]);
  const [starterPack, setStarterPack] = useState<StarterPackStatus | null>(null);
  const [loadingPresets, setLoadingPresets] = useState(false);

  // Active & polled job state
  const [trackedJob, setTrackedJob] = useState<SfxImportJob | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const lastCompletedJobIdRef = useRef<string | null>(null);

  // 1-click R2 & DB connection self-test state
  const [testingConn, setTestingConn] = useState(false);
  const [connTestResult, setConnTestResult] = useState<SfxConnectionTestResponse | null>(null);

  // Live R2 audio byte integrity inspector & overwrite-all toggle
  const [inspectingAudio, setInspectingAudio] = useState(false);
  const [audioInspectResult, setAudioInspectResult] = useState<SfxInspectSampleResponse | null>(null);
  const [overwriteAllPacks, setOverwriteAllPacks] = useState(false);

  // Tab 2: Import From ZIP / GitHub URL
  const [urlInput, setUrlInput] = useState('');
  const [urlSourceName, setUrlSourceName] = useState('');
  const [urlLicense, setUrlLicense] = useState<SfxLicenseType>('cc0');
  const [urlCategory, setUrlCategory] = useState('auto');
  const [urlPathPrefix, setUrlPathPrefix] = useState('');

  // Tab 3: Drag & Drop .zip upload
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [zipSourceName, setZipSourceName] = useState('');
  const [zipLicense, setZipLicense] = useState<SfxLicenseType>('cc0');
  const [zipCategory, setZipCategory] = useState('auto');
  const [zipDragOver, setZipDragOver] = useState(false);
  const [zipUploadPct, setZipUploadPct] = useState<number | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 4: Multi-file individual sounds upload
  const [soundFiles, setSoundFiles] = useState<File[]>([]);
  const [filesSourceName, setFilesSourceName] = useState('Admin Upload');
  const [filesLicense, setFilesLicense] = useState<SfxLicenseType>('cc0');
  const [filesCategory, setFilesCategory] = useState('auto');
  const [filesDragOver, setFilesDragOver] = useState(false);
  const [filesUploading, setFilesUploading] = useState(false);
  const [filesUploadSummary, setFilesUploadSummary] = useState<{
    uploadedCount: number;
    skippedCount: number;
    failedCount: number;
  } | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);

  const categoryOptions = useMemo<ObsidianSelectOption[]>(
    () => [
      { value: 'auto', label: 'Auto-Detect from Folder & Filename' },
      ...SFX_CATEGORIES.map((c) => ({ value: c.id, label: c.label })),
    ],
    []
  );

  const isJobRunning = Boolean(trackedJob && ACTIVE_STATUSES.has(trackedJob.status));
  const lastStreamedUploadCountRef = useRef<number>(0);

  const missingPackCount = useMemo(() => {
    const starterMissing = starterPack && !starterPack.isImported ? 1 : 0;
    const curatedMissing = presets.filter((p) => !p.isImported).length;
    return starterMissing + curatedMissing;
  }, [starterPack, presets]);

  const fetchPresetsAndActiveJob = useCallback(async () => {
    setLoadingPresets(true);
    try {
      const resp = await aiFetch('/api/admin/sfx/presets', { method: 'GET' });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        setErrorBanner(data.error || 'Could not load curated presets.');
        return;
      }
      const data = await resp.json();
      setPresets(Array.isArray(data.presets) ? data.presets : []);
      if (data.starterPack) setStarterPack(data.starterPack);
      if (data.activeJob) {
        setTrackedJob(data.activeJob);
      } else if (data.latestJob && data.latestJob.status === 'failed') {
        setTrackedJob((prev) => prev ?? data.latestJob);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reach SFX importer API.');
    } finally {
      setLoadingPresets(false);
    }
  }, []);

  // Load presets when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setErrorBanner(null);
    void fetchPresetsAndActiveJob();
  }, [isOpen, fetchPresetsAndActiveJob]);

  // Universal Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Live 2-second polling while a background import job is running
  useEffect(() => {
    if (!isOpen || !trackedJob || !ACTIVE_STATUSES.has(trackedJob.status)) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const resp = await aiFetch(`/api/admin/sfx/import-jobs/${encodeURIComponent(trackedJob.id)}`, {
          method: 'GET',
        });
        if (!resp.ok || cancelled) return;
        const data = await resp.json();
        if (!data?.job || cancelled) return;
        const nextJob = data.job as SfxImportJob;
        setTrackedJob(nextJob);

        // Stream live catalog updates behind the modal as new sounds finish uploading
        if (nextJob.uploadedCount > lastStreamedUploadCountRef.current) {
          lastStreamedUploadCountRef.current = nextJob.uploadedCount;
          onCatalogMutated();
        }

        if (nextJob.status === 'completed' && lastCompletedJobIdRef.current !== nextJob.id) {
          lastCompletedJobIdRef.current = nextJob.id;
          const batchFailed = nextJob.batch?.failedPacks?.length || 0;
          if (nextJob.uploadedCount === 0 && nextJob.failedCount > 0) {
            setSuccessBanner(null);
            setErrorBanner(
              nextJob.error ||
                nextJob.lastError ||
                `Import failed: 0 uploaded, ${nextJob.failedCount} file(s) failed.`
            );
          } else {
            setSuccessBanner(
              `Finished "${nextJob.label}": ${nextJob.uploadedCount} uploaded, ${nextJob.skippedCount} skipped${
                nextJob.failedCount > 0 ? `, ${nextJob.failedCount} file(s) failed` : ''
              }${batchFailed > 0 ? ` (${batchFailed} pack(s) reported errors)` : ''}.`
            );
          }
          onCatalogMutated();
          void fetchPresetsAndActiveJob();
        } else if (nextJob.status === 'failed' && lastCompletedJobIdRef.current !== nextJob.id) {
          lastCompletedJobIdRef.current = nextJob.id;
          setSuccessBanner(null);
          setErrorBanner(
            nextJob.error ||
              nextJob.lastError ||
              `Import failed: ${nextJob.uploadedCount} uploaded, ${nextJob.failedCount} file(s) failed.`
          );
          onCatalogMutated();
          void fetchPresetsAndActiveJob();
        }
      } catch {
        // transient network hiccup; retry on next tick
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, trackedJob, onCatalogMutated, fetchPresetsAndActiveJob]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    setErrorBanner(null);
    try {
      const resp = await aiFetch('/api/admin/sfx/test-connection', { method: 'POST' });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        setErrorBanner(data?.error || `Connection self-test failed (HTTP ${resp.status}).`);
        return;
      }
      setConnTestResult(data as SfxConnectionTestResponse);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to run R2 & DB connection test.');
    } finally {
      setTestingConn(false);
    }
  };

  const handleVerifyAudioIntegrity = async () => {
    setInspectingAudio(true);
    setErrorBanner(null);
    try {
      const resp = await aiFetch('/api/admin/sfx/inspect-sample', { method: 'GET' });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        setErrorBanner(data?.error || `Audio integrity check failed (HTTP ${resp.status}).`);
        return;
      }
      setAudioInspectResult(data as SfxInspectSampleResponse);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to inspect R2 audio files.');
    } finally {
      setInspectingAudio(false);
    }
  };

  const handleImportAllMissing = async (forceOverwrite?: boolean) => {
    const shouldOverwrite = forceOverwrite ?? overwriteAllPacks;
    setErrorBanner(null);
    setSuccessBanner(null);
    setActionBusy(true);
    try {
      const resp = await aiFetch('/api/admin/sfx/import-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ includeStarter: true, overwrite: shouldOverwrite }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const missingList =
          Array.isArray(data.missing) && data.missing.length > 0
            ? ` (Missing: ${data.missing.join(', ')})`
            : '';
        setErrorBanner(`${data.error || 'Could not start batch pack import.'}${missingList}`);
        return;
      }
      if (data.alreadyComplete) {
        setSuccessBanner('All curated packs and the 24-Sound Starter Pack are already in your SFX Vault.');
        void fetchPresetsAndActiveJob();
        return;
      }
      if (data.job) {
        lastStreamedUploadCountRef.current = Number(data.job.uploadedCount) || 0;
        setTrackedJob(data.job as SfxImportJob);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start batch pack import.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSeedStarter = async () => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setActionBusy(true);
    try {
      const resp = await aiFetch('/api/admin/sfx/seed-starter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwrite: false }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 409 && data.activeJob) {
        setTrackedJob(data.activeJob);
        setErrorBanner(data.error || 'Another import is currently running.');
        return;
      }
      if (!resp.ok) {
        setErrorBanner(data.error || 'Could not start starter pack seeding.');
        return;
      }
      if (data.job) setTrackedJob(data.job);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to start starter seed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleImportPreset = async (presetId: string) => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setActionBusy(true);
    try {
      const resp = await aiFetch('/api/admin/sfx/import-preset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId, overwrite: false }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 409 && data.activeJob) {
        setTrackedJob(data.activeJob);
        setErrorBanner(data.error || 'Another import is currently running.');
        return;
      }
      if (!resp.ok) {
        setErrorBanner(data.error || 'Could not start preset import.');
        return;
      }
      if (data.job) setTrackedJob(data.job);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to trigger preset import.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setSuccessBanner(null);

    if (!urlInput.trim()) {
      setErrorBanner('Enter an HTTPS ZIP or GitHub repository URL.');
      return;
    }
    if (!urlSourceName.trim()) {
      setErrorBanner('Enter a Source Name for this pack.');
      return;
    }

    setActionBusy(true);
    try {
      const resp = await aiFetch('/api/admin/sfx/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlInput.trim(),
          sourceName: urlSourceName.trim(),
          licenseType: urlLicense,
          categoryOverride: urlCategory === 'auto' ? undefined : urlCategory,
          pathPrefix: urlPathPrefix.trim() || undefined,
          overwrite: false,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 409 && data.activeJob) {
        setTrackedJob(data.activeJob);
        setErrorBanner(data.error || 'Another import is currently running.');
        return;
      }
      if (!resp.ok) {
        setErrorBanner(data.error || 'URL import could not be started.');
        return;
      }
      if (data.job) setTrackedJob(data.job);
      setUrlInput('');
      setUrlPathPrefix('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'URL import failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSelectZipFile = (file: File | null) => {
    setErrorBanner(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setErrorBanner('Please select a valid .zip archive.');
      return;
    }
    if (file.size > 150 * 1024 * 1024) {
      setErrorBanner('ZIP archive exceeds the 150 MB browser upload limit.');
      return;
    }
    setZipFile(file);
    if (!zipSourceName.trim()) {
      const cleanName = file.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' ').trim();
      setZipSourceName(cleanName || 'Uploaded Pack');
    }
  };

  const handleUploadZip = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setSuccessBanner(null);
    if (!zipFile) {
      setErrorBanner('Drop or select a .zip archive first.');
      return;
    }

    setActionBusy(true);
    setZipUploadPct(0);

    try {
      const token = await getActiveAuthToken();
      const formData = new FormData();
      formData.append('file', zipFile);
      formData.append('sourceName', zipSourceName.trim() || zipFile.name.replace(/\.zip$/i, ''));
      formData.append('licenseType', zipLicense);
      if (zipCategory !== 'auto') {
        formData.append('categoryOverride', zipCategory);
      }

      const result = await new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/admin/sfx/upload-zip', true);
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            setZipUploadPct(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
          }
        };
        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(xhr.responseText || '{}');
          } catch {
            parsed = {};
          }
          resolve({ status: xhr.status, body: parsed });
        };
        xhr.onerror = () => reject(new Error('Network error while uploading ZIP file.'));
        xhr.send(formData);
      });

      setZipUploadPct(null);

      if (result.status === 409 && result.body.activeJob) {
        setTrackedJob(result.body.activeJob as SfxImportJob);
        setErrorBanner(String(result.body.error || 'Another import is currently running.'));
        return;
      }

      if (result.status < 200 || result.status >= 300) {
        setErrorBanner(String(result.body.error || `ZIP upload failed (HTTP ${result.status}).`));
        return;
      }

      if (result.body.job) {
        setTrackedJob(result.body.job as SfxImportJob);
      }
      setZipFile(null);
      setZipSourceName('');
    } catch (err) {
      setZipUploadPct(null);
      setErrorBanner(err instanceof Error ? err.message : 'ZIP upload failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSelectIndividualFiles = (list: FileList | null) => {
    setErrorBanner(null);
    setFilesUploadSummary(null);
    if (!list || list.length === 0) return;
    const valid = Array.from(list).filter((f) => /\.(mp3|wav|ogg)$/i.test(f.name) && f.size <= 15 * 1024 * 1024);
    if (valid.length === 0) {
      setErrorBanner('Select .mp3, .wav, or .ogg files (max 15 MB each).');
      return;
    }
    setSoundFiles((prev) => [...prev, ...valid].slice(0, 20));
  };

  const handleUploadIndividualSounds = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setSuccessBanner(null);
    setFilesUploadSummary(null);

    if (soundFiles.length === 0) {
      setErrorBanner('Add at least one .mp3, .wav, or .ogg file.');
      return;
    }

    setFilesUploading(true);
    try {
      const formData = new FormData();
      for (const f of soundFiles) {
        formData.append('files', f);
      }
      formData.append('sourceName', filesSourceName.trim() || 'Admin Upload');
      formData.append('licenseType', filesLicense);
      if (filesCategory !== 'auto') {
        formData.append('categoryOverride', filesCategory);
      }

      const resp = await aiFetch('/api/admin/sfx/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErrorBanner(data.error || 'Individual sound upload failed.');
        return;
      }

      const uploaded = Number(data.uploadedCount) || 0;
      const skipped = Number(data.skippedCount) || 0;
      const failed = Number(data.failedCount) || 0;
      setFilesUploadSummary({
        uploadedCount: uploaded,
        skippedCount: skipped,
        failedCount: failed,
      });
      if (uploaded === 0 && failed > 0) {
        const firstFail = Array.isArray(data.results)
          ? (data.results as Array<{ status?: string; reason?: string }>).find((r) => r.status === 'failed')
          : null;
        setSuccessBanner(null);
        setErrorBanner(firstFail?.reason || `Upload failed: 0 uploaded, ${failed} file(s) failed.`);
      } else {
        setSuccessBanner(`Uploaded ${uploaded} sound(s) directly to R2 & SFX Vault.`);
        setSoundFiles([]);
      }
      onCatalogMutated();
      void fetchPresetsAndActiveJob();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setFilesUploading(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const progressPct = (() => {
    if (!trackedJob) return null;
    if (trackedJob.status === 'completed') return 100;
    if (trackedJob.batch && trackedJob.batch.totalPacks > 0) {
      const base = (trackedJob.batch.currentPackIndex - 1) / trackedJob.batch.totalPacks;
      const inner =
        trackedJob.totalFiles > 0
          ? Math.min(1, trackedJob.processedFiles / trackedJob.totalFiles) / trackedJob.batch.totalPacks
          : 0.08;
      return Math.min(99, Math.max(4, Math.round((base + inner) * 100)));
    }
    if (trackedJob.totalFiles > 0) {
      return Math.min(100, Math.round((trackedJob.processedFiles / trackedJob.totalFiles) * 100));
    }
    return null;
  })();

  const modalContent = (
    <div
      className="hidden md:flex fixed inset-0 z-[90] items-center justify-center bg-black/75 backdrop-blur-md p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('workspace:adminSfxImporter.fillSfxVaultAdminPack')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-[#111419]/95 border border-white/[0.08] shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08] bg-[#0B0D10]/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/30 flex items-center justify-center shrink-0">
              <Package className="w-4 h-4 text-[#38bdf8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#F8FAFC] truncate">{t('workspace:adminSfxImporter.fillSfxVaultAdminPack')}</h2>
              <p className="text-xs text-[#94A3B8] truncate">{t('workspace:adminSfxImporter.k100BrowserBasedCc0Pack')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={inspectingAudio}
              onClick={() => void handleVerifyAudioIntegrity()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-emerald-500/15 border border-white/[0.1] hover:border-emerald-500/40 disabled:opacity-50 text-xs font-medium text-[#E2E8F0] hover:text-emerald-300 cursor-pointer transition-colors"
            >
              {inspectingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>{t('workspace:adminSfxImporter.verifyAudioIntegrity')}</span>
            </button>
            <button
              type="button"
              disabled={testingConn}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-[#38bdf8]/15 border border-white/[0.1] hover:border-[#38bdf8]/40 disabled:opacity-50 text-xs font-medium text-[#E2E8F0] hover:text-[#38bdf8] cursor-pointer transition-colors"
            >
              {testingConn ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#38bdf8]" />
              ) : (
                <Database className="w-3.5 h-3.5 text-[#38bdf8]" />
              )}
              <span>{t('workspace:adminSfxImporter.testR2AmpDbConnection')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('workspace:adminSfxImporter.closePackImporter')}
              className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.06] cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 1-Click R2 & Supabase Diagnostic Card */}
        {connTestResult && (
          <div className="px-6 py-3 border-b border-white/[0.08] bg-[#0B0D10]/95">
            <div className="grid grid-cols-2 gap-3">
              <div
                className={`p-3 rounded-xl border ${
                  connTestResult.r2.ok
                    ? 'bg-emerald-500/8 border-emerald-500/30'
                    : 'bg-rose-500/10 border-rose-500/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <HardDrive className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                    <span className="text-xs font-semibold text-[#F8FAFC] truncate">{t('workspace:adminSfxImporter.cloudflareR2Storage')}</span>
                  </div>
                  {connTestResult.r2.ok ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />{t('workspace:adminSfxImporter.connected')}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 shrink-0">
                      <XCircle className="w-3.5 h-3.5" />{t('workspace:adminSfxImporter.failed')}</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[#94A3B8] font-mono">{t('workspace:adminSfxImporter.bucketBridge')}{connTestResult.r2.bucketConfigured ? 'OK' : t('workspace:auto.missing')}{' '}{t('workspace:adminSfxImporter.publicUrl')}{' '}
                  {connTestResult.r2.publicUrlConfigured ? 'OK' : t('workspace:auto.missing')}
                </p>
                {connTestResult.r2.error && (
                  <p className="mt-1.5 text-[11px] font-mono text-rose-300 break-words">
                    {connTestResult.r2.error}
                  </p>
                )}
              </div>

              <div
                className={`p-3 rounded-xl border ${
                  connTestResult.supabase.ok
                    ? 'bg-emerald-500/8 border-emerald-500/30'
                    : 'bg-rose-500/10 border-rose-500/35'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Database className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                    <span className="text-xs font-semibold text-[#F8FAFC] truncate">{t('workspace:adminSfxImporter.supabasePublicSfxLibrary')}</span>
                  </div>
                  {connTestResult.supabase.ok ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />{t('workspace:adminSfxImporter.ready')}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 shrink-0">
                      <XCircle className="w-3.5 h-3.5" />{t('workspace:adminSfxImporter.failed')}</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[#94A3B8] font-mono">{t('workspace:adminSfxImporter.table')}{connTestResult.supabase.tableExists ? t('workspace:auto.verified') : t('workspace:auto.missing')}{' '}{t('workspace:adminSfxImporter.activeRows')}{' '}
                  {connTestResult.supabase.rowCount}
                </p>
                {connTestResult.supabase.error && (
                  <p className="mt-1.5 text-[11px] font-mono text-rose-300 break-words">
                    {connTestResult.supabase.error}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Live R2 Audio Byte Integrity Inspector Panel */}
        {audioInspectResult && (
          <div className="px-6 py-3 border-b border-white/[0.08] bg-[#0B0D10]/95 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${
                    audioInspectResult.samples.length > 0 &&
                    audioInspectResult.samples.every((s) => s.verdict === 'HEALTHY')
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                />
                <span className="text-xs font-semibold text-[#F8FAFC]">{t('workspace:adminSfxImporter.liveR2AudioIntegritySample')}{audioInspectResult.samples.length}{t('workspace:adminSfxImporter.file')}{audioInspectResult.samples.length === 1 ? '' : 's'})
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {audioInspectResult.samples.some((s) => s.verdict !== 'HEALTHY') && (
                  <button
                    type="button"
                    disabled={actionBusy || isJobRunning}
                    onClick={() => void handleImportAllMissing(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[11px] font-semibold text-[#0B0D10] cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t('workspace:adminSfxImporter.reImportAmpRepairAll')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAudioInspectResult(null)}
                  className="p-1 rounded text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                  aria-label={t('workspace:adminSfxImporter.dismissAudioIntegrityReport')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {audioInspectResult.samples.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">{t('workspace:adminSfxImporter.noActiveSoundsFoundIn')}</p>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {audioInspectResult.samples.map((sample) => {
                  const healthy = sample.verdict === 'HEALTHY';
                  return (
                    <div
                      key={sample.id}
                      className={`p-2.5 rounded-xl border ${
                        healthy
                          ? 'bg-emerald-500/8 border-emerald-500/25'
                          : 'bg-rose-500/10 border-rose-500/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#F8FAFC] truncate">
                            {sample.title}
                          </p>
                          <p className="text-[11px] font-mono text-[#94A3B8] truncate">
                            {sample.format}
                            {sample.bitsPerSample ? ` ${sample.bitsPerSample}-bit` : ''}
                            {sample.sampleRate ? ` · ${Math.round(sample.sampleRate / 100) / 10}kHz` : ''}
                            {sample.channels ? ` · ${sample.channels === 1 ? 'Mono' : `${sample.channels}ch`}` : ''}
                            {sample.durationMs !== null ? ` · ${(sample.durationMs / 1000).toFixed(2)}s` : ''}
                            {sample.peakAmplitude !== null
                              ? t('workspace:auto.peak', { v1: Math.round(sample.peakAmplitude * 100) })
                              : ''}
                            {` · ${(sample.bytesInR2 / 1024).toFixed(1)} KB`}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${
                            healthy
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                          }`}
                        >
                          {healthy ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          <span>{sample.verdict}</span>
                        </span>
                      </div>
                      {sample.detail && (
                        <p className="mt-1 text-[11px] font-mono text-rose-300 break-words">
                          {sample.detail}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Live Background Job Progress Bar (pinned above tabs whenever a job is tracked) */}
        {trackedJob && (() => {
          const isZeroUploadFailure =
            !isJobRunning &&
            (trackedJob.status === 'failed' ||
              (trackedJob.uploadedCount === 0 && trackedJob.failedCount > 0));
          const sampleList = Array.isArray(trackedJob.sampleErrors)
            ? trackedJob.sampleErrors.slice(0, 5)
            : [];
          const primaryError = trackedJob.lastError || trackedJob.error || sampleList[0] || null;
          return (
          <div className="px-6 py-3.5 border-b border-white/[0.08] bg-[#0B0D10]/90">
            <div className="flex items-center justify-between gap-4 mb-2">
              <div className="flex items-center gap-2 min-w-0">
                {isJobRunning ? (
                  <Loader2 className="w-4 h-4 text-[#38bdf8] animate-spin shrink-0" />
                ) : isZeroUploadFailure ? (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                  {trackedJob.batch
                    ? t('workspace:auto.packOf', { v1: trackedJob.batch.currentPackIndex, v2: trackedJob.batch.totalPacks, v3: trackedJob.batch.currentPackLabel })
                    : `${formatJobStatusLabel(isZeroUploadFailure ? 'failed' : trackedJob.status)} — ${trackedJob.label}`}
                </span>
                {trackedJob.batch && (
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${
                      isZeroUploadFailure
                        ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                        : 'bg-[#38bdf8]/15 border-[#38bdf8]/30 text-[#38bdf8]'
                    }`}
                  >
                    {formatJobStatusLabel(isZeroUploadFailure ? 'failed' : trackedJob.status)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-[#94A3B8] shrink-0">
                {trackedJob.totalFiles > 0 && (
                  <span className="text-[#F8FAFC]">
                    {trackedJob.processedFiles} / {trackedJob.totalFiles}
                  </span>
                )}
                <span className="text-emerald-400">{trackedJob.uploadedCount}{' '}{t('workspace:adminSfxImporter.uploaded')}</span>
                <span className="text-sky-300">{trackedJob.skippedCount}{' '}{t('workspace:adminSfxImporter.skipped')}</span>
                {trackedJob.failedCount > 0 && (
                  <span className="text-rose-400 font-semibold">{trackedJob.failedCount}{' '}{t('workspace:adminSfxImporter.failed2')}</span>
                )}
                {!isJobRunning && (trackedJob.status === 'failed' || trackedJob.failedCount > 0) && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleImportAllMissing()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[11px] font-sans font-semibold text-[#0B0D10] cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${actionBusy ? 'animate-spin' : ''}`} />
                    <span>{t('workspace:adminSfxImporter.retryFailedPacks')}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  isZeroUploadFailure
                    ? 'bg-rose-500'
                    : trackedJob.status === 'completed'
                      ? 'bg-emerald-500'
                      : 'bg-[#38bdf8]'
                } ${progressPct === null && isJobRunning ? 'animate-pulse w-2/5' : ''}`}
                style={progressPct !== null ? { width: `${progressPct}%` } : undefined}
              />
            </div>

            {trackedJob.currentFile && (
              <p className="mt-1.5 text-[11px] font-mono text-[#94A3B8] truncate">
                {trackedJob.currentFile}
              </p>
            )}
            {trackedJob.batch && trackedJob.batch.failedPacks.length > 0 && (
              <p className="mt-1.5 text-[11px] text-sky-300">
                {trackedJob.batch.failedPacks.length}{' '}{t('workspace:adminSfxImporter.packSReportedErrors')}{' '}
                {trackedJob.batch.failedPacks.map((fp) => fp.label).join(', ')}
              </p>
            )}
            {(primaryError || sampleList.length > 0) &&
              (trackedJob.failedCount > 0 || trackedJob.status === 'failed') && (
                <div className="mt-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 space-y-1">
                  {primaryError && (
                    <p className="text-[11px] font-mono text-rose-300 break-words">
                      {primaryError}
                    </p>
                  )}
                  {sampleList.length > 0 && (
                    <div className="pt-1 border-t border-rose-500/20 space-y-0.5">
                      {sampleList.map((sampleErr, idx) => (
                        <p key={`${idx}-${sampleErr}`} className="text-[10px] font-mono text-rose-200/85 break-words">
                          • {sampleErr}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>
          );
        })()}

        {/* Inline Alerts */}
        {(errorBanner || successBanner) && (
          <div className="px-6 pt-3 space-y-2">
            {errorBanner && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate">{errorBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="text-rose-300/80 hover:text-rose-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {successBanner && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{successBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSuccessBanner(null)}
                  className="text-emerald-300/80 hover:text-emerald-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* 4 Tabs */}
        <div className="px-6 pt-4 border-b border-white/[0.08] flex items-center gap-1.5">
          {(
            [
              { id: 'presets', label: 'Curated CC0 Packs', icon: Sparkles },
              { id: 'url', label: 'Import ZIP / GitHub URL', icon: Globe },
              { id: 'zip', label: 'Upload .zip Pack', icon: FolderArchive },
              { id: 'files', label: 'Upload Individual Sounds', icon: FileAudio },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-[#38bdf8] text-[#F8FAFC]'
                    : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#38bdf8]' : 'text-[#64748B]'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* TAB 1: Curated CC0 Packs + Starter Pack */}
          {activeTab === 'presets' && (
            <div className="space-y-4">
              {/* Primary 1-Click Sequential "Import All Missing Packs" / Overwrite Action */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-gradient-to-r from-[#38bdf8]/12 via-[#111419] to-[#0B0D10]/90 border border-[#38bdf8]/35">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F8FAFC]">{t('workspace:adminSfxImporter.autoFillEntireSfxVault')}</span>
                    {!loadingPresets && presets.length > 0 && missingPackCount === 0 ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">{t('workspace:adminSfxImporter.allPacksSynced')}</span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-[#38bdf8]/20 border border-[#38bdf8]/35 text-[10px] font-semibold uppercase tracking-wide text-[#38bdf8]">
                        {missingPackCount > 0 ? t('workspace:auto.missing2', { v1: missingPackCount }) : t('workspace:auto.smallestFirst')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-0.5">{t('workspace:adminSfxImporter.queuesThe24StarterSounds')}</p>
                  <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={overwriteAllPacks}
                      onChange={(e) => setOverwriteAllPacks(e.target.checked)}
                      className="rounded border-white/20 bg-[#0B0D10] text-[#38bdf8] focus:ring-[#38bdf8]/40 cursor-pointer"
                    />
                    <span>{t('workspace:adminSfxImporter.overwriteReImportAllPacks')}</span>
                  </label>
                </div>
                <button
                  type="button"
                  disabled={
                    actionBusy ||
                    isJobRunning ||
                    (!overwriteAllPacks && !loadingPresets && presets.length > 0 && missingPackCount === 0)
                  }
                  onClick={() => void handleImportAllMissing(overwriteAllPacks)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] disabled:opacity-50 text-[#08090a] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>
                    {overwriteAllPacks
                      ? t('workspace:auto.overwriteReImportAllPacks')
                      : !loadingPresets && presets.length > 0 && missingPackCount === 0
                        ? t('workspace:auto.allPacksImported')
                        : t('workspace:auto.importAllMissingPacks')}
                  </span>
                </button>
              </div>

              {/* Compact 24 Starter Sounds Bar */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#0B0D10]/80 border border-white/[0.08]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#F8FAFC]">{t('workspace:adminSfxImporter.youtumax24SoundStarterPack')}</span>
                    <span className="px-2 py-0.5 rounded bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[10px] font-semibold uppercase tracking-wide text-[#38bdf8]">{t('workspace:adminSfxImporter.originalInstant')}</span>
                    {starterPack && starterPack.importedCount > 0 && (
                      <span className="text-[11px] text-emerald-400 font-medium">{t('workspace:adminSfxImporter.alreadyImported')}{starterPack.importedCount} / {starterPack.expectedCount}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#94A3B8] mt-0.5">{t('workspace:adminSfxImporter.synthesizes24Crisp441khz')}</p>
                </div>
                <button
                  type="button"
                  disabled={actionBusy || isJobRunning}
                  onClick={() => void handleSeedStarter()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[#0B0D10] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('workspace:adminSfxImporter.seed24StarterSounds')}</span>
                </button>
              </div>

              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">{t('workspace:adminSfxImporter.verifiedCc010Public')}</h3>
                <button
                  type="button"
                  onClick={() => void fetchPresetsAndActiveJob()}
                  disabled={loadingPresets}
                  className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingPresets ? 'animate-spin' : ''}`} />
                  <span>{t('workspace:adminSfxImporter.refreshStatus')}</span>
                </button>
              </div>

              {loadingPresets && presets.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" />
                  <span>{t('workspace:adminSfxImporter.loadingCuratedPacks')}</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3">
                  {presets.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#111419] border border-white/[0.08] hover:border-[#38bdf8]/35 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-semibold text-[#F8FAFC]">
                            {preset.label}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold uppercase text-emerald-300">{t('workspace:adminSfxImporter.cc010')}</span>
                          <span className="text-[11px] font-mono text-[#94A3B8]">
                            {preset.approxCountLabel} · {preset.approxSizeLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#94A3B8]">{preset.description}</p>
                        <div className="flex items-center gap-3 text-[11px]">
                          <a
                            href={preset.repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#38bdf8] transition-colors"
                          >
                            <span>{preset.sourceName}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          <span className="text-white/20">•</span>
                          {preset.isImported ? (
                            <span className="text-emerald-400 font-medium">{t('workspace:adminSfxImporter.alreadyImported')}{preset.importedCount}{t('workspace:adminSfxImporter.sounds')}</span>
                          ) : (
                            <span className="text-[#64748B]">{t('workspace:adminSfxImporter.notImported')}</span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={actionBusy || isJobRunning}
                        onClick={() => void handleImportPreset(preset.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors ${
                          preset.isImported
                            ? 'bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-[#F8FAFC]'
                            : 'bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10]'
                        }`}
                      >
                        <CloudUpload className="w-3.5 h-3.5" />
                        <span>{preset.isImported ? t('workspace:auto.reSyncMissing') : t('workspace:auto.importPack')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Import From ZIP / GitHub URL */}
          {activeTab === 'url' && (
            <form onSubmit={(e) => void handleStartUrlImport(e)} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#0B0D10]/80 border border-white/[0.08] text-xs text-[#94A3B8]">{t('workspace:adminSfxImporter.pasteAnyDirect')}<span className="text-[#F8FAFC] font-medium">{t('workspace:adminSfxImporter.httpsZip')}</span>{' '}{t('workspace:adminSfxImporter.urlOrAPublic')}{' '}
                <span className="text-[#F8FAFC] font-medium">{t('workspace:adminSfxImporter.githubRepositoryUrl')}</span>{' '}{t('workspace:adminSfxImporter.eG')}{' '}
                <code className="text-sky-300">https://github.com/owner/repo</code>{t('workspace:adminSfxImporter.githubLinksAutomaticallyResolve')}{' '}
                <code className="text-[#E2E8F0]">main.zip</code>{' '}{t('workspace:adminSfxImporter.with')}{' '}<code className="text-[#E2E8F0]">master.zip</code>{t('workspace:adminSfxImporter.fallback')}</div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.zipOrGithubRepoUrl')}</label>
                <input
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://github.com/owner/sound-pack or https://example.com/sfx-pack.zip"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-[#F8FAFC] placeholder:text-[#475569]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.sourceName')}</label>
                  <input
                    type="text"
                    required
                    value={urlSourceName}
                    onChange={(e) => setUrlSourceName(e.target.value)}
                    placeholder={t('workspace:adminSfxImporter.myCc0Pack')}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-[#F8FAFC] placeholder:text-[#475569]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.license')}</label>
                  <ObsidianSelect
                    value={urlLicense}
                    onChange={(v) => setUrlLicense(v === 'original' ? 'original' : 'cc0')}
                    options={LICENSE_OPTIONS}
                    ariaLabel={t('workspace:ariaLabels.urlImportLicense')}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.forceCategoryOptional')}</label>
                  <ObsidianSelect
                    value={urlCategory}
                    onChange={setUrlCategory}
                    options={categoryOptions}
                    ariaLabel={t('workspace:ariaLabels.urlImportForceCategory')}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.subfolderPathFilterOptional')}</label>
                  <input
                    type="text"
                    value={urlPathPrefix}
                    onChange={(e) => setUrlPathPrefix(e.target.value)}
                    placeholder={t('workspace:adminSfxImporter.eGSamplesSfx')}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-[#F8FAFC] placeholder:text-[#475569]"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={actionBusy || isJobRunning}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                >
                  {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                  <span>{t('workspace:adminSfxImporter.startUrlImport')}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: Upload .zip Pack (Drag & Drop) */}
          {activeTab === 'zip' && (
            <form onSubmit={(e) => void handleUploadZip(e)} className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setZipDragOver(true);
                }}
                onDragLeave={() => setZipDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setZipDragOver(false);
                  const dropped = e.dataTransfer.files?.[0] || null;
                  handleSelectZipFile(dropped);
                }}
                onClick={() => zipInputRef.current?.click()}
                className={`p-8 rounded-2xl border-2 border-dashed text-center cursor-pointer transition-colors ${
                  zipDragOver
                    ? 'border-[#38bdf8] bg-[#38bdf8]/10'
                    : 'border-white/[0.12] bg-[#0B0D10]/70 hover:border-[#38bdf8]/40'
                }`}
              >
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => handleSelectZipFile(e.target.files?.[0] || null)}
                />
                <FolderArchive className="w-8 h-8 text-[#38bdf8] mx-auto mb-2.5" />
                {zipFile ? (
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#F8FAFC]">{zipFile.name}</p>
                    <p className="text-xs text-[#94A3B8]">
                      {(zipFile.size / (1024 * 1024)).toFixed(1)}{t('workspace:adminSfxImporter.mbClickOrDropTo')}</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[#F8FAFC]">{t('workspace:adminSfxImporter.dropA')}<span className="text-[#38bdf8]">{t('workspace:adminSfxImporter.zip')}</span>{t('workspace:adminSfxImporter.sfxPackHereOrClick')}</p>
                    <p className="text-xs text-[#94A3B8]">{t('workspace:adminSfxImporter.streamsUpTo150Mb')}</p>
                  </div>
                )}
              </div>

              {zipUploadPct !== null && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#CBD5E1]">
                    <span>{t('workspace:adminSfxImporter.uploadingZipToServer')}</span>
                    <span className="font-mono text-[#38bdf8]">{zipUploadPct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full bg-[#38bdf8] transition-all duration-150"
                      style={{ width: `${zipUploadPct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.sourceName')}</label>
                  <input
                    type="text"
                    required
                    value={zipSourceName}
                    onChange={(e) => setZipSourceName(e.target.value)}
                    placeholder={t('workspace:adminSfxImporter.myUploadedPack')}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-[#F8FAFC] placeholder:text-[#475569]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.license')}</label>
                  <ObsidianSelect
                    value={zipLicense}
                    onChange={(v) => setZipLicense(v === 'original' ? 'original' : 'cc0')}
                    options={LICENSE_OPTIONS}
                    ariaLabel={t('workspace:ariaLabels.zipUploadLicense')}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.forceCategory')}</label>
                  <ObsidianSelect
                    value={zipCategory}
                    onChange={setZipCategory}
                    options={categoryOptions}
                    ariaLabel={t('workspace:ariaLabels.zipUploadForceCategory')}
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={!zipFile || actionBusy || isJobRunning}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                >
                  {actionBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>{t('workspace:adminSfxImporter.uploadAmpExtractPack')}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 4: Upload Individual Sounds */}
          {activeTab === 'files' && (
            <form onSubmit={(e) => void handleUploadIndividualSounds(e)} className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setFilesDragOver(true);
                }}
                onDragLeave={() => setFilesDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setFilesDragOver(false);
                  handleSelectIndividualFiles(e.dataTransfer.files);
                }}
                onClick={() => filesInputRef.current?.click()}
                className={`p-7 rounded-2xl border-2 border-dashed text-center cursor-pointer transition-colors ${
                  filesDragOver
                    ? 'border-[#38bdf8] bg-[#38bdf8]/10'
                    : 'border-white/[0.12] bg-[#0B0D10]/70 hover:border-[#38bdf8]/40'
                }`}
              >
                <input
                  ref={filesInputRef}
                  type="file"
                  multiple
                  accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                  className="hidden"
                  onChange={(e) => handleSelectIndividualFiles(e.target.files)}
                />
                <FileAudio className="w-8 h-8 text-[#38bdf8] mx-auto mb-2" />
                <p className="text-sm font-medium text-[#F8FAFC]">{t('workspace:adminSfxImporter.dropUpTo20')}<span className="text-[#38bdf8]">{t('workspace:adminSfxImporter.mp3WavOgg')}</span>{t('workspace:adminSfxImporter.filesOrClickToBrowse')}</p>
                <p className="text-xs text-[#94A3B8] mt-1">{t('workspace:adminSfxImporter.max15MbPerFile')}</p>
              </div>

              {soundFiles.length > 0 && (
                <div className="p-3 rounded-xl bg-[#0B0D10]/80 border border-white/[0.08] space-y-1.5 max-h-36 overflow-y-auto">
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] pb-1 border-b border-white/[0.06]">
                    <span>{soundFiles.length}{' '}{t('workspace:adminSfxImporter.fileSStaged')}</span>
                    <button
                      type="button"
                      onClick={() => setSoundFiles([])}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    >{t('workspace:adminSfxImporter.clearAll')}</button>
                  </div>
                  {soundFiles.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="flex items-center justify-between text-xs text-[#E2E8F0]"
                    >
                      <span className="truncate">{f.name}</span>
                      <span className="font-mono text-[11px] text-[#64748B] shrink-0 ml-2">
                        {(f.size / 1024).toFixed(0)}{t('workspace:adminSfxImporter.kb')}</span>
                    </div>
                  ))}
                </div>
              )}

              {filesUploadSummary && (
                <div className="flex items-center gap-4 px-3.5 py-2.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] text-xs font-mono">
                  <span className="text-emerald-400">{filesUploadSummary.uploadedCount}{' '}{t('workspace:adminSfxImporter.uploaded')}</span>
                  <span className="text-sky-300">{filesUploadSummary.skippedCount}{' '}{t('workspace:adminSfxImporter.skipped')}</span>
                  <span className="text-rose-400">{filesUploadSummary.failedCount}{' '}{t('workspace:adminSfxImporter.failed2')}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.sourceName')}</label>
                  <input
                    type="text"
                    value={filesSourceName}
                    onChange={(e) => setFilesSourceName(e.target.value)}
                    placeholder={t('workspace:adminSfxImporter.adminUpload')}
                    className="w-full h-10 px-3.5 rounded-xl bg-[#0B0D10] border border-white/[0.08] focus:border-[#38bdf8]/50 focus:outline-none text-sm text-[#F8FAFC]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.license')}</label>
                  <ObsidianSelect
                    value={filesLicense}
                    onChange={(v) => setFilesLicense(v === 'original' ? 'original' : 'cc0')}
                    options={LICENSE_OPTIONS}
                    ariaLabel={t('workspace:ariaLabels.individualUploadLicense')}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#CBD5E1]">{t('workspace:adminSfxImporter.category')}</label>
                  <ObsidianSelect
                    value={filesCategory}
                    onChange={setFilesCategory}
                    options={categoryOptions}
                    ariaLabel={t('workspace:ariaLabels.individualUploadCategory')}
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={soundFiles.length === 0 || filesUploading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#38bdf8] hover:bg-sky-400 disabled:opacity-50 text-[#0B0D10] text-xs font-semibold cursor-pointer transition-colors"
                >
                  {filesUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  <span>{t('workspace:adminSfxImporter.upload')}{' '}{soundFiles.length > 0 ? t('workspace:auto.soundS', { v1: soundFiles.length }) : t('workspace:nav.subtabs.sounds')}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
