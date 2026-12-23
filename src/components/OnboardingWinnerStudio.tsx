import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Flame,
  Instagram,
  Link2,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { ObsidianSelect } from './ObsidianSelect';
import { aiFetch, getAiAuthToken } from '../utils/aiClientUtils';
import { normalizeHandle } from '../utils/handleUtils';
import {
  detectVideoPlatformFromUrl,
  getPlatformDisplayLabel,
} from '../utils/videoAnalyzerLinkUtils';
import {
  formatAnalysisSourceLabel,
  formatCompactCount,
  formatDurationSeconds,
  formatSubtypeLabel,
  normalizeFormatSubtype,
  personalWinnerToViralSubmission,
  sanitizePersonalWinner,
  synthesizeViralInsightsFromWinners,
  type PersonalWinnerRecord,
  type ScannedInstagramReel,
} from '../utils/personalWinnersUtils';
import {
  normalizeExternalUrl,
  type ViralVideoInsights,
  type ViralVideoSubmission,
} from '../utils/onboardingUtils';
import { useLanguage } from '../i18n/LanguageContext';
import { getLocalizedFormatLabel } from '../i18n/nicheLabels';

type WinnerStudioTab = 'instagram_scan' | 'video_url' | 'video_upload';

const MAX_SAVED_WINNERS = 4;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const ALLOWED_UPLOAD_EXT_RE = /\.(mp4|mov|webm)$/i;

const MANUAL_FORMAT_OPTIONS = [
  { value: 'talking_head', label: 'Talking Head' },
  { value: 'broll_voiceover', label: 'B-Roll + Voiceover' },
  { value: 'split_screen', label: 'Split-Screen' },
  { value: 'silent_text_loop', label: 'Silent Text Loop' },
  { value: 'demo_tutorial', label: 'Demo / Tutorial' },
  { value: 'pov_story', label: 'POV / Story' },
] as const;

export interface OnboardingWinnerStudioProps {
  initialHandle?: string;
  creatorDna: {
    niche?: string;
    targetAudience?: string;
    coreOffer?: string;
    brandVoices?: string[];
    tabooWords?: string[];
    contentOutputLanguage?: string;
  };
  winners: PersonalWinnerRecord[];
  onChangeWinners: (
    nextWinners: PersonalWinnerRecord[],
    nextInsights: ViralVideoInsights | null
  ) => void;
  viralInsights: ViralVideoInsights | null;
  occupationsSkills?: string[];
}

function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? `${Math.round(bytes / 1024)} KB` : `${mb.toFixed(1)} MB`;
}

export const OnboardingWinnerStudio: React.FC<OnboardingWinnerStudioProps> = ({
  initialHandle = '',
  creatorDna,
  winners,
  onChangeWinners,
  viralInsights,
  occupationsSkills = [],
}) => {
  const { language, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<WinnerStudioTab>('instagram_scan');

  // Tab 1: Auto-Scan IG Profile state
  const [scanHandleInput, setScanHandleInput] = useState<string>(() =>
    normalizeHandle(initialHandle)
  );
  const [isScanningIg, setIsScanningIg] = useState<boolean>(false);
  const [scanError, setScanError] = useState<{ code: string; message: string } | null>(null);
  const [scannedHandle, setScannedHandle] = useState<string>('');
  const [creatorMedianViews, setCreatorMedianViews] = useState<number>(0);
  const [scannedReels, setScannedReels] = useState<ScannedInstagramReel[]>([]);
  const [selectedShortcodes, setSelectedShortcodes] = useState<string[]>([]);
  const [isAnalyzingBatch, setIsAnalyzingBatch] = useState<boolean>(false);
  const [batchProgressLabel, setBatchProgressLabel] = useState<string>('');
  const [batchError, setBatchError] = useState<string>('');
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Tab 2: Paste Video Link state
  const [linkUrl, setLinkUrl] = useState<string>('');
  const [linkNote, setLinkNote] = useState<string>('');
  const [isAnalyzingLink, setIsAnalyzingLink] = useState<boolean>(false);
  const [linkError, setLinkError] = useState<{ code?: string; message: string } | null>(null);

  // Tab 3: Upload Video state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadNote, setUploadNote] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isUploadingVideo, setIsUploadingVideo] = useState<boolean>(false);
  const [uploadProgressPct, setUploadProgressPct] = useState<number>(0);
  const [uploadStageLabel, setUploadStageLabel] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');

  // Manual fallback state
  const [manualOpen, setManualOpen] = useState<boolean>(false);
  const [manualTitle, setManualTitle] = useState<string>('');
  const [manualUrl, setManualUrl] = useState<string>('');
  const [manualViews, setManualViews] = useState<string>('');
  const [manualFormat, setManualFormat] = useState<string>('talking_head');
  const [manualNotes, setManualNotes] = useState<string>('');
  const [isAnalyzingManual, setIsAnalyzingManual] = useState<boolean>(false);
  const [manualError, setManualError] = useState<string>('');

  // Summary tray collapsible cards
  const [expandedWinnerIds, setExpandedWinnerIds] = useState<Record<string, boolean>>({});

  // Keep handle synced if user updated Step 01 and returned to Step 06 while input is still empty
  useEffect(() => {
    const clean = normalizeHandle(initialHandle);
    if (clean && !scanHandleInput.trim()) {
      setScanHandleInput(clean);
    }
  }, [initialHandle]);

  const detectedLinkPlatform = useMemo(() => {
    if (!linkUrl.trim()) return 'other' as const;
    return detectVideoPlatformFromUrl(linkUrl.trim());
  }, [linkUrl]);

  const remainingSlots = Math.max(0, MAX_SAVED_WINNERS - winners.length);

  const mergeIncomingWinners = (
    incoming: PersonalWinnerRecord[],
    serverInsights?: ViralVideoInsights | null
  ) => {
    const map = new Map<string, PersonalWinnerRecord>();
    for (const w of winners) {
      const key = w.sourceShortcode
        ? `sc:${w.sourceShortcode.toLowerCase()}`
        : w.sourceUrl
          ? `url:${w.sourceUrl.toLowerCase()}`
          : `id:${w.id}`;
      map.set(key, w);
    }
    for (const w of incoming) {
      const sanitized = sanitizePersonalWinner(w, creatorDna.tabooWords);
      if (!sanitized) continue;
      const key = sanitized.sourceShortcode
        ? `sc:${sanitized.sourceShortcode.toLowerCase()}`
        : sanitized.sourceUrl
          ? `url:${sanitized.sourceUrl.toLowerCase()}`
          : `id:${sanitized.id}`;
      map.set(key, sanitized);
    }
    const merged = Array.from(map.values()).slice(0, MAX_SAVED_WINNERS);
    const nextInsights =
      synthesizeViralInsightsFromWinners(merged, creatorDna.niche || 'your niche') ||
      serverInsights ||
      viralInsights;

    // Auto-expand newly added winners so creator immediately sees the extracted Hook Breakdown & Formula
    setExpandedWinnerIds((prev) => {
      const next = { ...prev };
      for (const w of incoming) {
        if (w.id) next[w.id] = true;
      }
      return next;
    });
    onChangeWinners(merged, nextInsights);
  };

  const handleRemoveWinner = (id: string) => {
    const next = winners.filter((w) => w.id !== id);
    const nextInsights =
      next.length > 0
        ? synthesizeViralInsightsFromWinners(next, creatorDna.niche || 'your niche')
        : null;
    onChangeWinners(next, nextInsights);
  };

  // --- TAB 1: AUTO-SCAN IG PROFILE ---
  const handleScanInstagram = async () => {
    const normalized = normalizeHandle(scanHandleInput);
    if (!normalized) {
      setScanError({
        code: 'invalid_handle',
        message: t('public.onboarding.winners.errors.enterIgHandle'),
      });
      return;
    }
    setScanHandleInput(normalized);
    setScanError(null);
    setBatchError('');
    setIsScanningIg(true);
    setSelectedShortcodes([]);

    try {
      const res = await aiFetch(
        '/api/onboarding/instagram-top-reels',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ handle: normalized }),
        },
        { disableAutoRetry: true }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        message?: string;
        error?: string;
        handle?: string;
        creatorMedianViews?: number;
        reels?: ScannedInstagramReel[];
      };

      if (!data.ok || !Array.isArray(data.reels) || data.reels.length === 0) {
        setScannedReels([]);
        setScannedHandle(data.handle || normalized);
        setCreatorMedianViews(0);
        setScanError({
          code: data.code || 'no_reels',
          message:
            data.message ||
            data.error ||
            t('errors.ONBOARDING_NO_REELS'),
        });
        return;
      }

      setScannedHandle(data.handle || normalized);
      setCreatorMedianViews(Number(data.creatorMedianViews) || 0);
      setScannedReels(data.reels.slice(0, 8));
      setBrokenThumbs({});
    } catch (err) {
      setScanError({
        code: 'upstream_timeout',
        message:
          err instanceof Error
            ? err.message
            : t('errors.ONBOARDING_IG_TIMEOUT'),
      });
    } finally {
      setIsScanningIg(false);
    }
  };

  const toggleSelectReel = (shortcode: string) => {
    setBatchError('');
    setSelectedShortcodes((prev) => {
      if (prev.includes(shortcode)) {
        return prev.filter((c) => c !== shortcode);
      }
      if (prev.length >= MAX_SAVED_WINNERS) {
        return [...prev.slice(1), shortcode];
      }
      return [...prev, shortcode];
    });
  };

  const handleAnalyzeSelectedReels = async () => {
    if (selectedShortcodes.length === 0) {
      setBatchError(t('public.onboarding.winners.errors.selectReels'));
      return;
    }
    const chosenReels = scannedReels
      .filter((r) => selectedShortcodes.includes(r.shortcode))
      .slice(0, MAX_SAVED_WINNERS);
    if (chosenReels.length === 0) return;

    setBatchError('');
    setIsAnalyzingBatch(true);
    let step = 1;
    setBatchProgressLabel(
      t('public.onboarding.winners.extractingProgress', { step: 1, total: chosenReels.length })
    );
    const progressTimer = window.setInterval(() => {
      step = Math.min(chosenReels.length, step + 1);
      setBatchProgressLabel(
        t('public.onboarding.winners.extractingProgress', { step, total: chosenReels.length })
      );
    }, 2400);

    try {
      const res = await aiFetch(
        '/api/onboarding/analyze-winner',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'instagram_batch',
            reels: chosenReels,
            creatorDna,
          }),
        },
        { disableAutoRetry: true }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        winners?: PersonalWinnerRecord[];
        viralVideoInsights?: ViralVideoInsights | null;
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.winners) || data.winners.length === 0) {
        throw new Error(data.error || t('errors.ONBOARDING_WINNER_ANALYZE_FAILED'));
      }
      mergeIncomingWinners(data.winners, data.viralVideoInsights);
      setSelectedShortcodes([]);
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : t('errors.ONBOARDING_WINNER_ANALYZE_FAILED')
      );
    } finally {
      window.clearInterval(progressTimer);
      setIsAnalyzingBatch(false);
      setBatchProgressLabel('');
    }
  };

  // --- TAB 2: PASTE VIDEO LINK ---
  const handleAnalyzeVideoLink = async () => {
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      setLinkError({ message: t('public.onboarding.winners.errors.pasteLink') });
      return;
    }
    const platform = detectVideoPlatformFromUrl(trimmed);
    if (platform === 'other') {
      setLinkError({
        message: t('public.onboarding.winners.errors.unsupportedPlatform'),
      });
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setLinkError({
        message: t('public.onboarding.winners.errors.maxWinnersLink'),
      });
      return;
    }

    setLinkError(null);
    setIsAnalyzingLink(true);
    try {
      const res = await aiFetch(
        '/api/onboarding/analyze-winner',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'video_url',
            url: trimmed,
            userNote: linkNote.trim().slice(0, 600),
            creatorDna,
          }),
        },
        { disableAutoRetry: true }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        winners?: PersonalWinnerRecord[];
        viralVideoInsights?: ViralVideoInsights | null;
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.winners) || data.winners.length === 0) {
        setLinkError({
          code: data.code,
          message: data.error || t('public.onboarding.winners.errors.linkExtractFailed'),
        });
        return;
      }
      mergeIncomingWinners(data.winners, data.viralVideoInsights);
      setLinkUrl('');
      setLinkNote('');
    } catch (err) {
      setLinkError({
        message:
          err instanceof Error
            ? err.message
            : t('public.onboarding.winners.errors.linkFailed'),
      });
    } finally {
      setIsAnalyzingLink(false);
    }
  };

  // --- TAB 3: UPLOAD VIDEO ---
  const validateAndPickFile = (file: File | null) => {
    setUploadError('');
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validExt = ALLOWED_UPLOAD_EXT_RE.test(file.name);
    const validMime =
      !file.type ||
      ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.type.toLowerCase());
    if (!validExt && !validMime) {
      setSelectedFile(null);
      setUploadError(t('public.onboarding.winners.errors.unsupportedFile'));
      return;
    }
    if (file.size <= 0) {
      setSelectedFile(null);
      setUploadError(t('public.onboarding.winners.errors.emptyFile'));
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setUploadError(
        t('public.onboarding.winners.errors.fileTooLarge', { size: formatFileSizeMb(file.size) })
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleAnalyzeUpload = async () => {
    if (!selectedFile) {
      setUploadError(t('public.onboarding.winners.errors.chooseFileFirst'));
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setUploadError(t('public.onboarding.winners.errors.maxWinnersUpload'));
      return;
    }

    setUploadError('');
    setIsUploadingVideo(true);
    setUploadProgressPct(6);
    setUploadStageLabel(t('public.onboarding.winners.uploadingSecurely'));

    try {
      const formData = new FormData();
      formData.append('video', selectedFile, selectedFile.name);
      formData.append('creatorDna', JSON.stringify(creatorDna));
      if (uploadNote.trim()) {
        formData.append('userNote', uploadNote.trim().slice(0, 600));
      }

      const token = await getAiAuthToken();

      const data = await new Promise<{
        ok?: boolean;
        winners?: PersonalWinnerRecord[];
        viralVideoInsights?: ViralVideoInsights | null;
        error?: string;
      }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/onboarding/analyze-winner', true);
        xhr.withCredentials = true;
        xhr.setRequestHeader('X-UI-Language', language);
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(58, Math.max(8, Math.round((ev.loaded / ev.total) * 58)));
            setUploadProgressPct(pct);
            if (pct >= 55) {
              setUploadStageLabel(t('public.onboarding.winners.indexingFrames'));
            }
          }
        };
        xhr.upload.onload = () => {
          setUploadProgressPct(64);
          setUploadStageLabel(t('public.onboarding.winners.extractingFormula'));
        };
        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : {};
          } catch {
            parsed = {};
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            setUploadProgressPct(100);
            resolve(parsed as {
              ok?: boolean;
              winners?: PersonalWinnerRecord[];
              viralVideoInsights?: ViralVideoInsights | null;
              error?: string;
            });
          } else {
            reject(
              new Error(
                typeof parsed.error === 'string' && parsed.error
                  ? parsed.error
                  : t('public.onboarding.winners.errors.uploadFailed')
              )
            );
          }
        };
        xhr.onerror = () => reject(new Error(t('errors.NETWORK_ERROR')));
        xhr.onabort = () => reject(new Error(t('public.onboarding.winners.errors.uploadFailed')));
        xhr.send(formData);
      });

      if (!data.ok || !Array.isArray(data.winners) || data.winners.length === 0) {
        throw new Error(data.error || t('public.onboarding.winners.errors.uploadFailed'));
      }

      mergeIncomingWinners(data.winners, data.viralVideoInsights);
      setSelectedFile(null);
      setUploadNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : t('public.onboarding.winners.errors.uploadFailed')
      );
    } finally {
      setIsUploadingVideo(false);
      setUploadProgressPct(0);
      setUploadStageLabel('');
    }
  };

  // --- MANUAL FALLBACK ---
  const handleAddManualWinner = () => {
    const cleanTitle = manualTitle.trim().slice(0, 160);
    const cleanNotes = manualNotes.trim().slice(0, 1500);
    const cleanUrl = normalizeExternalUrl(manualUrl);
    if (!cleanTitle && !cleanNotes && !cleanUrl) {
      setManualError(t('public.onboarding.winners.errors.manualRequired'));
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setManualError(t('public.onboarding.winners.errors.maxWinnersManual'));
      return;
    }

    setManualError('');
    const parsedViewsMatch = manualViews.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([km])?/i);
    let numericViews: number | null = null;
    if (parsedViewsMatch) {
      const base = Number(parsedViewsMatch[1]);
      const suffix = (parsedViewsMatch[2] || '').toLowerCase();
      if (Number.isFinite(base) && base > 0) {
        numericViews = Math.round(
          suffix === 'm' ? base * 1_000_000 : suffix === 'k' ? base * 1_000 : base
        );
      }
    }

    const platform = cleanUrl ? detectVideoPlatformFromUrl(cleanUrl) : 'other';
    const manualRecord = sanitizePersonalWinner(
      {
        id: `winner-manual-${Date.now().toString(36)}`,
        sourceType: 'manual',
        platform,
        sourceShortcode: null,
        sourceUrl: cleanUrl || null,
        thumbnailUrl: null,
        title:
          cleanTitle ||
          (cleanUrl ? `Top Post (${new URL(cleanUrl).hostname})` : `Top Performer #${winners.length + 1}`),
        views: numericViews,
        likes: null,
        comments: null,
        outlierScore: null,
        durationSec: null,
        formatSubtype: normalizeFormatSubtype(manualFormat),
        hookBreakdown: {
          spokenLinePattern: cleanTitle || cleanNotes.slice(0, 160),
          onScreenTextPattern: cleanTitle.slice(0, 120),
          visualInterrupt: 'Manual creator notes (no video frames scanned).',
        },
        beatsJson: [],
        whyItWorked: cleanNotes || `Creator-flagged standout ${formatSubtypeLabel(manualFormat)} post.`,
        howItWorked: manualViews.trim()
          ? `Reported performance: ${manualViews.trim()}. ${cleanNotes.slice(0, 260)}`
          : cleanNotes.slice(0, 300),
        repeatableFormula: cleanTitle
          ? `Replicate the core angle from "${cleanTitle.slice(0, 80)}" using ${formatSubtypeLabel(manualFormat)} packaging.`
          : '',
        analysisSource: 'manual',
        analyzedAt: new Date().toISOString(),
      },
      creatorDna.tabooWords
    );

    if (manualRecord) {
      mergeIncomingWinners([manualRecord]);
      setManualTitle('');
      setManualUrl('');
      setManualViews('');
      setManualNotes('');
    }
  };

  const handleSynthesizeManualWithAi = async () => {
    if (winners.length === 0) {
      setManualError(t('public.onboarding.winners.errors.addOneWinnerFirst'));
      return;
    }
    setManualError('');
    setIsAnalyzingManual(true);
    try {
      const legacyPayload: ViralVideoSubmission[] = winners.map((w) =>
        personalWinnerToViralSubmission(w)
      );
      const res = await aiFetch(
        '/api/onboarding/analyze-viral',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            viralVideos: legacyPayload,
            niche: creatorDna.niche || 'your niche',
            occupationsSkills,
          }),
        },
        { disableAutoRetry: true }
      );
      const data = (await res.json().catch(() => ({}))) as {
        viralVideoInsights?: ViralVideoInsights | null;
        error?: string;
      };
      if (!res.ok || !data.viralVideoInsights) {
        throw new Error(data.error || t('public.onboarding.winners.errors.synthesizePatternsFailed'));
      }
      onChangeWinners(winners, data.viralVideoInsights);
    } catch (err) {
      setManualError(
        err instanceof Error
          ? err.message
          : t('public.onboarding.winners.errors.synthesizePatternsFailed')
      );
    } finally {
      setIsAnalyzingManual(false);
    }
  };

  return (
    <div
      data-testid="onboarding-winner-studio"
      className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 sm:p-5 space-y-5"
    >
      {/* 3-Tab Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('public.onboarding.winners.methodsAria')}
          className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#08090a] border border-white/[0.09] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'instagram_scan'}
            data-testid="winner-tab-instagram"
            onClick={() => setActiveTab('instagram_scan')}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'instagram_scan'
                ? 'bg-[#38bdf8]/15 border border-[#38bdf8]/60 text-[#7dd3fc]'
                : 'border border-transparent text-[#8a8f98] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Instagram className="w-3.5 h-3.5 shrink-0" />
            {t('public.onboarding.winners.tabInstagram')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video_url'}
            data-testid="winner-tab-link"
            onClick={() => setActiveTab('video_url')}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'video_url'
                ? 'bg-[#38bdf8]/15 border border-[#38bdf8]/60 text-[#7dd3fc]'
                : 'border border-transparent text-[#8a8f98] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            {t('public.onboarding.winners.tabLink')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video_upload'}
            data-testid="winner-tab-upload"
            onClick={() => setActiveTab('video_upload')}
            className={`inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'video_upload'
                ? 'bg-[#38bdf8]/15 border border-[#38bdf8]/60 text-[#7dd3fc]'
                : 'border border-transparent text-[#8a8f98] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            {t('public.onboarding.winners.tabUpload')}
          </button>
        </div>

        <span
          data-testid="winners-saved-counter"
          className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#d0d6e0] bg-[#08090a] border border-white/[0.09] rounded-lg px-2.5 py-1 self-start sm:self-auto whitespace-nowrap"
        >
          <Flame className="w-3.5 h-3.5 text-[#38bdf8]" />
          {t('public.onboarding.winners.savedCounter', {
            count: winners.length,
            max: MAX_SAVED_WINNERS,
          })}
        </span>
      </div>

      {/* TAB 1: AUTO-SCAN IG PROFILE */}
      {activeTab === 'instagram_scan' && (
        <div className="space-y-4" data-testid="winner-panel-instagram">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Instagram className="w-4 h-4 text-[#8a8f98] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="winner-ig-handle-input"
                value={scanHandleInput}
                onChange={(e) => {
                  setScanHandleInput(e.target.value);
                  if (scanError) setScanError(null);
                }}
                onBlur={() => {
                  if (scanHandleInput.trim()) {
                    setScanHandleInput(normalizeHandle(scanHandleInput));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleScanInstagram();
                  }
                }}
                placeholder={t('public.onboarding.winners.igPlaceholder')}
                className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg pl-9 pr-3 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="winner-scan-ig-btn"
              disabled={isScanningIg}
              onClick={() => void handleScanInstagram()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-55"
            >
              {isScanningIg ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('public.onboarding.winners.scanningReels')}
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  {t('public.onboarding.winners.scanTopReels')}
                </>
              )}
            </button>
          </div>

          {scanError && (
            <div
              role="alert"
              data-testid="winner-ig-scan-alert"
              className="rounded-xl bg-[#191a1f] border border-sky-400/30 p-3.5 space-y-2.5"
            >
              <div className="flex items-start gap-2.5 text-xs text-sky-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{scanError.message}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('video_url')}
                  className="min-h-[36px] text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#f7f8f8] border border-white/[0.09] cursor-pointer"
                >
                  {t('public.onboarding.winners.switchToLink')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('video_upload')}
                  className="min-h-[36px] text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#f7f8f8] border border-white/[0.09] cursor-pointer"
                >
                  {t('public.onboarding.winners.switchToUpload')}
                </button>
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="min-h-[36px] text-[11px] font-medium px-2.5 py-1 rounded-md text-[#d0d6e0] hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  {t('public.onboarding.winners.addManually')}
                </button>
              </div>
            </div>
          )}

          {scannedReels.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#d0d6e0] flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white">{scannedHandle}</span>
                  <span>
                    {t('public.onboarding.winners.topRanked', { count: scannedReels.length })}
                  </span>
                  {creatorMedianViews > 0 && (
                    <span className="text-[11px] text-[#8a8f98] font-mono">
                      {t('public.onboarding.winners.medianViews', {
                        views: formatCompactCount(creatorMedianViews),
                      })}
                    </span>
                  )}
                </div>
                <span
                  data-testid="winner-selected-count"
                  className="text-[11px] font-mono px-2.5 py-1 rounded-md bg-[#08090a] border border-white/[0.09] text-[#7dd3fc]"
                >
                  {t('public.onboarding.winners.selectedCounter', {
                    count: selectedShortcodes.length,
                    max: MAX_SAVED_WINNERS,
                  })}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {scannedReels.map((reel) => {
                  const isSelected = selectedShortcodes.includes(reel.shortcode);
                  const alreadySaved = winners.some((w) => w.sourceShortcode === reel.shortcode);
                  const showThumb = Boolean(reel.thumbnailUrl && !brokenThumbs[reel.shortcode]);
                  return (
                    <button
                      key={reel.shortcode}
                      type="button"
                      data-testid={`scanned-reel-card-${reel.shortcode}`}
                      onClick={() => toggleSelectReel(reel.shortcode)}
                      className={`group text-left rounded-xl overflow-hidden border transition-all flex flex-col cursor-pointer ${
                        isSelected
                          ? 'bg-[#191a1f] border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                          : 'bg-[#08090a] border-white/[0.09] hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="relative aspect-[9/16] w-full bg-[#08090a] overflow-hidden">
                        {showThumb ? (
                          <img
                            src={reel.thumbnailUrl!}
                            alt={
                              reel.captionExcerpt ||
                              t('public.onboarding.winners.reelCaptionFallback', {
                                code: reel.shortcode,
                              })
                            }
                            loading="lazy"
                            onError={() =>
                              setBrokenThumbs((prev) => ({ ...prev, [reel.shortcode]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#8a8f98]">
                            <Film className="w-7 h-7" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent pointer-events-none" />

                        {/* Checkbox indicator */}
                        <div
                          className={`absolute top-2 left-2 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                            isSelected
                              ? 'bg-[#38bdf8] border-[#38bdf8] text-[#08090a]'
                              : 'bg-black/60 border-white/30 text-transparent group-hover:border-white/60'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                        </div>

                        {/* Outlier score badge */}
                        {reel.outlierScore !== null && (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#38bdf8]/90 text-[#08090a] text-[10px] font-bold tabular-nums">
                            {t('public.onboarding.winners.outlierBadge', {
                              score: reel.outlierScore,
                            })}
                          </span>
                        )}

                        {/* Bottom overlay metrics */}
                        <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-1 text-[10px] font-mono text-white">
                          <span className="inline-flex items-center gap-1 bg-black/60 backdrop-blur-sm px-1.5 py-0.5 rounded tabular-nums">
                            <Play className="w-2.5 h-2.5 text-[#38bdf8]" />
                            {reel.views !== null
                              ? formatCompactCount(reel.views)
                              : t('public.onboarding.winners.reelFallback')}
                          </span>
                          {reel.durationSec !== null && (
                            <span className="bg-black/60 backdrop-blur-sm px-1.5 py-0.5 rounded text-[#d0d6e0] tabular-nums">
                              {formatDurationSeconds(reel.durationSec)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                        <p className="text-[11px] text-[#d0d6e0] line-clamp-2 leading-snug">
                          {reel.captionExcerpt ||
                            t('public.onboarding.winners.reelCaptionFallback', {
                              code: reel.shortcode,
                            })}
                        </p>
                        {alreadySaved && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#22c55e]">
                            <CheckCircle2 className="w-3 h-3" />
                            {t('public.onboarding.winners.savedBadge')}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#8a8f98]">
                  {t('public.onboarding.winners.pickHint')}
                </p>
                <button
                  type="button"
                  data-testid="winner-analyze-selected-btn"
                  disabled={selectedShortcodes.length === 0 || isAnalyzingBatch}
                  onClick={() => void handleAnalyzeSelectedReels()}
                  className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isAnalyzingBatch ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {batchProgressLabel || t('public.onboarding.winners.analyzingSelected')}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      {t('public.onboarding.winners.analyzeSelectedBtn', {
                        count: selectedShortcodes.length,
                      })}
                    </>
                  )}
                </button>
              </div>

              {batchError && (
                <p role="alert" className="text-xs text-rose-300">
                  {batchError}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PASTE VIDEO LINK */}
      {activeTab === 'video_url' && (
        <div className="space-y-3.5" data-testid="winner-panel-link">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="winner-link-url"
                className="text-xs font-medium text-[#d0d6e0]"
              >
                {t('public.onboarding.winners.linkLabel')}
              </label>
              {linkUrl.trim() && (
                <span
                  data-testid="winner-link-platform-badge"
                  className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap ${
                    detectedLinkPlatform !== 'other'
                      ? 'bg-[#22c55e]/12 border-[#22c55e]/40 text-[#bbf7d0]'
                      : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
                  }`}
                >
                  {detectedLinkPlatform !== 'other'
                    ? getPlatformDisplayLabel(detectedLinkPlatform)
                    : t('public.onboarding.winners.unsupportedLink')}
                </span>
              )}
            </div>
            <input
              id="winner-link-url"
              type="url"
              data-testid="winner-link-url-input"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                if (linkError) setLinkError(null);
              }}
              placeholder={t('public.onboarding.winners.linkPlaceholder')}
              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="winner-link-note"
              className="block text-xs font-medium text-[#d0d6e0]"
            >
              {t('public.onboarding.winners.linkNoteLabel')}
            </label>
            <input
              id="winner-link-note"
              type="text"
              value={linkNote}
              onChange={(e) => setLinkNote(e.target.value)}
              placeholder={t('public.onboarding.winners.linkNotePlaceholder')}
              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#8a8f98]">
              {t('public.onboarding.winners.linkStreamNote')}
            </p>
            <button
              type="button"
              data-testid="winner-analyze-link-btn"
              disabled={isAnalyzingLink || !linkUrl.trim() || remainingSlots === 0}
              onClick={() => void handleAnalyzeVideoLink()}
              className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isAnalyzingLink ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('public.onboarding.winners.extractingAnalyzing')}
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('public.onboarding.winners.analyzeLinkBtn')}
                </>
              )}
            </button>
          </div>

          {linkError && (
            <div
              role="alert"
              data-testid="winner-link-error"
              className="rounded-xl bg-[#191a1f] border border-sky-400/30 p-3.5 space-y-2"
            >
              <div className="flex items-start gap-2 text-xs text-sky-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <span>{linkError.message}</span>
              </div>
              <div className="flex flex-wrap gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('video_upload')}
                  className="min-h-[36px] text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#f7f8f8] border border-white/[0.09] cursor-pointer"
                >
                  {t('public.onboarding.winners.uploadInstead')}
                </button>
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="min-h-[36px] text-[11px] font-medium px-2.5 py-1 rounded-md text-[#d0d6e0] hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  {t('public.onboarding.winners.addDetailsManually')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UPLOAD VIDEO */}
      {activeTab === 'video_upload' && (
        <div className="space-y-3.5" data-testid="winner-panel-upload">
          <input
            ref={fileInputRef}
            type="file"
            accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
            className="hidden"
            onChange={(e) => validateAndPickFile(e.target.files?.[0] ?? null)}
          />

          <div
            role="button"
            tabIndex={0}
            aria-label={t('public.onboarding.winners.dropzoneAria')}
            data-testid="winner-upload-dropzone"
            onClick={() => !isUploadingVideo && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isUploadingVideo) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              if (!isUploadingVideo) {
                validateAndPickFile(e.dataTransfer.files?.[0] ?? null);
              }
            }}
            className={`rounded-xl border border-dashed p-5 text-center transition-colors cursor-pointer ${
              isDraggingFile
                ? 'bg-[#38bdf8]/10 border-[#38bdf8]'
                : 'bg-[#08090a] border-white/[0.14] hover:border-[#38bdf8]/50'
            }`}
          >
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.09] flex items-center justify-center text-[#38bdf8]">
                <Video className="w-5 h-5" />
              </div>
              {selectedFile ? (
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-white break-all">{selectedFile.name}</p>
                  <p className="text-[11px] text-[#22c55e] font-mono">
                    {t('public.onboarding.winners.readyToAnalyze', {
                      size: formatFileSizeMb(selectedFile.size),
                    })}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#f7f8f8]">
                    {t('public.onboarding.winners.dropPrompt')}
                  </p>
                  <p className="text-[11px] text-[#8a8f98]">
                    {t('public.onboarding.winners.dropSub')}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="winner-upload-note"
              className="block text-xs font-medium text-[#d0d6e0]"
            >
              {t('public.onboarding.winners.uploadNoteLabel')}
            </label>
            <input
              id="winner-upload-note"
              type="text"
              value={uploadNote}
              onChange={(e) => setUploadNote(e.target.value)}
              placeholder={t('public.onboarding.winners.uploadNotePlaceholder')}
              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
            />
          </div>

          {isUploadingVideo && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#d0d6e0]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 text-[#38bdf8] animate-spin" />
                  {uploadStageLabel || t('public.onboarding.winners.analyzingUpload')}
                </span>
                <span className="font-mono text-[#38bdf8] tabular-nums">{uploadProgressPct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#38bdf8] transition-all duration-300"
                  style={{ width: `${Math.max(8, uploadProgressPct)}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              data-testid="winner-analyze-upload-btn"
              disabled={!selectedFile || isUploadingVideo || remainingSlots === 0}
              onClick={() => void handleAnalyzeUpload()}
              className="inline-flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isUploadingVideo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {t('public.onboarding.winners.analyzingUploadBtn')}
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('public.onboarding.winners.analyzeUploadBtn')}
                </>
              )}
            </button>
          </div>

          {uploadError && (
            <p role="alert" data-testid="winner-upload-error" className="text-xs text-rose-300">
              {uploadError}
            </p>
          )}
        </div>
      )}

      {/* COLLAPSIBLE MANUAL FALLBACK */}
      <div className="pt-3 border-t border-white/[0.09]">
        <button
          type="button"
          data-testid="winner-manual-toggle"
          aria-expanded={manualOpen}
          onClick={() => setManualOpen((prev) => !prev)}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#d0d6e0] hover:text-white transition-colors cursor-pointer"
        >
          {manualOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {t('public.onboarding.winners.manualToggle')}
        </button>

        {manualOpen && (
          <div className="mt-3.5 rounded-xl bg-[#08090a] border border-white/[0.09] p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#d0d6e0]">
                  {t('public.onboarding.winners.manualTitleLabel')}
                </label>
                <input
                  type="text"
                  data-testid="viral-title-input"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder={t('public.onboarding.winners.manualTitlePlaceholder')}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#d0d6e0]">
                  {t('public.onboarding.winners.manualUrlLabel')}
                </label>
                <input
                  type="text"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder={t('public.onboarding.winners.manualUrlPlaceholder')}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#d0d6e0]">
                  {t('public.onboarding.winners.manualViewsLabel')}
                </label>
                <input
                  type="text"
                  value={manualViews}
                  onChange={(e) => setManualViews(e.target.value)}
                  placeholder={t('public.onboarding.winners.manualViewsPlaceholder')}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#d0d6e0]">
                  {t('public.onboarding.winners.manualFormatLabel')}
                </label>
                <ObsidianSelect
                  size="sm"
                  ariaLabel={t('public.onboarding.winners.manualFormatLabel')}
                  value={manualFormat}
                  onChange={setManualFormat}
                  options={MANUAL_FORMAT_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label: getLocalizedFormatLabel(opt.value, t, opt.label),
                  }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-[#d0d6e0]">
                {t('public.onboarding.winners.manualNotesLabel')}
              </label>
              <textarea
                rows={3}
                data-testid="viral-notes-input"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder={t('public.onboarding.winners.manualNotesPlaceholder')}
                className="w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="viral-add-entry-btn"
                disabled={winners.length >= MAX_SAVED_WINNERS}
                onClick={handleAddManualWinner}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('public.onboarding.winners.addTopVideo', {
                  count: winners.length,
                  max: MAX_SAVED_WINNERS,
                })}
              </button>

              {winners.length > 0 && (
                <button
                  type="button"
                  data-testid="viral-analyze-ai-btn"
                  disabled={isAnalyzingManual}
                  onClick={() => void handleSynthesizeManualWithAi()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/50 text-xs font-semibold text-[#7dd3fc] disabled:opacity-50 cursor-pointer"
                >
                  {isAnalyzingManual ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isAnalyzingManual
                    ? t('public.onboarding.winners.synthesizing')
                    : t('public.onboarding.winners.extractPatternsBtn')}
                </button>
              )}
            </div>

            {manualError && <p className="text-xs text-sky-300">{manualError}</p>}
          </div>
        )}
      </div>

      {/* ANALYZED WINNERS SUMMARY TRAY */}
      {winners.length > 0 && (
        <div
          data-testid="analyzed-winners-tray"
          className="space-y-3 pt-4 border-t border-white/[0.09]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#22c55e] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('public.onboarding.winners.analyzedTrayTitle', {
                count: winners.length,
                max: MAX_SAVED_WINNERS,
              })}
            </p>
          </div>

          <div className="space-y-2.5">
            {winners.map((winner) => {
              const isExpanded = Boolean(expandedWinnerIds[winner.id]);
              return (
                <div
                  key={winner.id}
                  data-testid={`saved-winner-card-${winner.id}`}
                  className="rounded-xl bg-[#08090a] border border-white/[0.09] overflow-hidden"
                >
                  <div className="p-3.5 flex items-start gap-3">
                    {winner.thumbnailUrl && !brokenThumbs[winner.id] && (
                      <img
                        src={winner.thumbnailUrl}
                        alt={winner.title}
                        onError={() =>
                          setBrokenThumbs((prev) => ({ ...prev, [winner.id]: true }))
                        }
                        className="w-12 h-16 rounded-lg object-cover shrink-0 border border-white/[0.09] bg-black"
                      />
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs sm:text-sm font-semibold text-white leading-snug break-words">
                          {winner.title}
                        </h4>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedWinnerIds((prev) => ({
                                ...prev,
                                [winner.id]: !prev[winner.id],
                              }))
                            }
                            aria-label={
                              isExpanded
                                ? t('public.onboarding.winners.collapseWinnerAria')
                                : t('public.onboarding.winners.expandWinnerAria')
                            }
                            className="p-1.5 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveWinner(winner.id)}
                            aria-label={t('public.onboarding.guided.removeItemAria', {
                              item: winner.title,
                            })}
                            className="p-1.5 rounded-md text-[#8a8f98] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.09] text-[#d0d6e0] font-medium">
                          {getLocalizedFormatLabel(
                            winner.formatSubtype,
                            t,
                            formatSubtypeLabel(winner.formatSubtype)
                          )}
                        </span>
                        {winner.views !== null && (
                          <span className="px-2 py-0.5 rounded bg-[#38bdf8]/12 border border-[#38bdf8]/35 text-[#7dd3fc] font-mono tabular-nums">
                            {t('public.onboarding.winners.viewsLabel', {
                              views: formatCompactCount(winner.views),
                            })}
                          </span>
                        )}
                        {winner.outlierScore !== null && (
                          <span className="px-2 py-0.5 rounded bg-[#38bdf8]/20 border border-[#38bdf8]/50 text-[#7dd3fc] font-bold tabular-nums">
                            {t('public.onboarding.winners.outlierBadge', {
                              score: winner.outlierScore,
                            })}
                          </span>
                        )}
                        {winner.durationSec !== null && (
                          <span className="px-2 py-0.5 rounded bg-white/[0.04] text-[#d0d6e0] font-mono tabular-nums">
                            {formatDurationSeconds(winner.durationSec)}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-[#22c55e]/10 border border-[#22c55e]/30 text-[#bbf7d0] font-mono">
                          {formatAnalysisSourceLabel(winner.analysisSource)}
                        </span>
                      </div>

                      {!isExpanded && winner.whyItWorked && (
                        <p className="text-[11px] text-[#8a8f98] line-clamp-2 leading-relaxed">
                          {winner.whyItWorked}
                        </p>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-3 text-xs">
                      {(winner.hookBreakdown.spokenLinePattern ||
                        winner.hookBreakdown.onScreenTextPattern ||
                        winner.hookBreakdown.visualInterrupt) && (
                        <div className="rounded-lg bg-[#111215] border border-white/[0.09] p-3 space-y-1.5">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">
                            {t('public.onboarding.winners.hookBreakdown')}
                          </p>
                          {winner.hookBreakdown.spokenLinePattern && (
                            <p className="text-[11px] text-[#f7f8f8] leading-relaxed">
                              <span className="text-[#8a8f98] font-medium">
                                {t('public.onboarding.winners.spokenPattern')}{' '}
                              </span>
                              {winner.hookBreakdown.spokenLinePattern}
                            </p>
                          )}
                          {winner.hookBreakdown.onScreenTextPattern && (
                            <p className="text-[11px] text-[#f7f8f8] leading-relaxed">
                              <span className="text-[#8a8f98] font-medium">
                                {t('public.onboarding.winners.onScreenText')}{' '}
                              </span>
                              {winner.hookBreakdown.onScreenTextPattern}
                            </p>
                          )}
                          {winner.hookBreakdown.visualInterrupt && (
                            <p className="text-[11px] text-[#d0d6e0] leading-relaxed">
                              <span className="text-[#8a8f98] font-medium">
                                {t('public.onboarding.winners.visualInterrupt')}{' '}
                              </span>
                              {winner.hookBreakdown.visualInterrupt}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {winner.whyItWorked && (
                          <div className="rounded-lg bg-[#111215] border border-white/[0.09] p-3 space-y-1">
                            <p className="text-[10px] font-mono uppercase tracking-wider text-[#22c55e]">
                              {t('public.onboarding.winners.whyItWorked')}
                            </p>
                            <p className="text-[11px] text-[#d0d6e0] leading-relaxed">
                              {winner.whyItWorked}
                            </p>
                          </div>
                        )}
                        {winner.howItWorked && (
                          <div className="rounded-lg bg-[#111215] border border-white/[0.09] p-3 space-y-1">
                            <p className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
                              {t('public.onboarding.winners.howItWorked')}
                            </p>
                            <p className="text-[11px] text-[#d0d6e0] leading-relaxed">
                              {winner.howItWorked}
                            </p>
                          </div>
                        )}
                      </div>

                      {winner.repeatableFormula && (
                        <div className="rounded-lg bg-[#191a1f] border border-[#38bdf8]/25 p-3 space-y-1">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#38bdf8]">
                            {t('public.onboarding.winners.repeatableFormula')}
                          </p>
                          <p className="text-[11px] text-[#f7f8f8] leading-relaxed">
                            {winner.repeatableFormula}
                          </p>
                        </div>
                      )}

                      {winner.beatsJson.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
                            {t('public.onboarding.winners.extractedBeats', {
                              count: winner.beatsJson.length,
                            })}
                          </p>
                          <div className="space-y-1">
                            {winner.beatsJson.slice(0, 6).map((b) => (
                              <div
                                key={b.beat}
                                className="flex items-start gap-2 text-[11px] bg-[#111215] border border-white/[0.06] rounded-md px-2.5 py-1.5"
                              >
                                <span className="font-mono text-[#38bdf8] shrink-0">
                                  {b.time}
                                </span>
                                <span className="font-semibold text-[#d0d6e0] shrink-0">
                                  {b.role}:
                                </span>
                                <span className="text-[#8a8f98] leading-snug">{b.mechanic}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
