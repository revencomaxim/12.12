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
        message: 'Enter a public Instagram @handle or profile URL first.',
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
            'No public Reels found on this profile yet — paste a link, upload a video, or add details manually.',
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
            : 'Instagram scan timed out — retry in a moment or paste a direct link / upload a file.',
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
      setBatchError('Select 1 to 4 top Reels above to analyze.');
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
      `Extracting transcripts & hooks (1/${chosenReels.length})...`
    );
    const progressTimer = window.setInterval(() => {
      step = Math.min(chosenReels.length, step + 1);
      setBatchProgressLabel(
        `Extracting transcripts & hooks (${step}/${chosenReels.length})...`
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
        throw new Error(data.error || 'Could not analyze the selected Reels right now.');
      }
      mergeIncomingWinners(data.winners, data.viralVideoInsights);
      setSelectedShortcodes([]);
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : 'Unable to analyze selected Reels right now.'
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
      setLinkError({ message: 'Paste an Instagram Reel, TikTok, or YouTube Shorts link first.' });
      return;
    }
    const platform = detectVideoPlatformFromUrl(trimmed);
    if (platform === 'other') {
      setLinkError({
        message:
          'Only public Instagram Reels/Posts, TikTok, or YouTube Shorts/Videos links are supported here.',
      });
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setLinkError({
        message: 'You already saved 4 winners. Remove one below to analyze another link.',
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
          message:
            data.error ||
            'Could not extract frames or a transcript from this link. Switch to Upload Video or add details manually.',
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
            : 'Link analysis failed. Try uploading the video file directly.',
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
      setUploadError('Unsupported format. Please choose an .mp4, .mov, or .webm video file.');
      return;
    }
    if (file.size <= 0) {
      setSelectedFile(null);
      setUploadError('Selected video file appears to be empty.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setUploadError(
        `File is ${formatFileSizeMb(file.size)} — maximum upload size is 100 MB. Trim or compress the clip and retry.`
      );
      return;
    }
    setSelectedFile(file);
  };

  const handleAnalyzeUpload = async () => {
    if (!selectedFile) {
      setUploadError('Choose an .mp4, .mov, or .webm video file first.');
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setUploadError('You already saved 4 winners. Remove one below to upload another clip.');
      return;
    }

    setUploadError('');
    setIsUploadingVideo(true);
    setUploadProgressPct(6);
    setUploadStageLabel('Uploading video securely...');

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
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(58, Math.max(8, Math.round((ev.loaded / ev.total) * 58)));
            setUploadProgressPct(pct);
            if (pct >= 55) {
              setUploadStageLabel('Indexing frames, pacing & spoken hook...');
            }
          }
        };
        xhr.upload.onload = () => {
          setUploadProgressPct(64);
          setUploadStageLabel('Extracting frames, beats & repeatable formula...');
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
                  : `Upload analysis failed (${xhr.status}).`
              )
            );
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading video.'));
        xhr.onabort = () => reject(new Error('Video upload was cancelled.'));
        xhr.send(formData);
      });

      if (!data.ok || !Array.isArray(data.winners) || data.winners.length === 0) {
        throw new Error(data.error || 'Could not extract winner insights from this video.');
      }

      mergeIncomingWinners(data.winners, data.viralVideoInsights);
      setSelectedFile(null);
      setUploadNote('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Could not analyze uploaded video. Try a smaller H.264 MP4 or add details manually.'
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
      setManualError('Add at least a video title, link, or notes on why it worked.');
      return;
    }
    if (winners.length >= MAX_SAVED_WINNERS) {
      setManualError('You already saved 4 winners. Remove one below first.');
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
      setManualError('Add at least one winner first.');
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
        throw new Error(data.error || 'Could not synthesize viral patterns right now.');
      }
      onChangeWinners(winners, data.viralVideoInsights);
    } catch (err) {
      setManualError(
        err instanceof Error ? err.message : 'Unable to extract patterns right now.'
      );
    } finally {
      setIsAnalyzingManual(false);
    }
  };

  return (
    <div
      data-testid="onboarding-winner-studio"
      className="bg-[#0D1418] border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-5"
    >
      {/* 3-Tab Segmented Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Winner import methods"
          className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[#080D11] border border-white/[0.08] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'instagram_scan'}
            data-testid="winner-tab-instagram"
            onClick={() => setActiveTab('instagram_scan')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'instagram_scan'
                ? 'bg-[#F28C28]/15 border border-[#F28C28]/60 text-[#FFD3A8]'
                : 'border border-transparent text-[#95AAB7] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Instagram className="w-3.5 h-3.5 shrink-0" />
            Auto-Scan IG Profile
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video_url'}
            data-testid="winner-tab-link"
            onClick={() => setActiveTab('video_url')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'video_url'
                ? 'bg-[#F28C28]/15 border border-[#F28C28]/60 text-[#FFD3A8]'
                : 'border border-transparent text-[#95AAB7] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            Paste Video Link
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'video_upload'}
            data-testid="winner-tab-upload"
            onClick={() => setActiveTab('video_upload')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'video_upload'
                ? 'bg-[#F28C28]/15 border border-[#F28C28]/60 text-[#FFD3A8]'
                : 'border border-transparent text-[#95AAB7] hover:text-white hover:bg-white/[0.04]'
            }`}
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            Upload Video
          </button>
        </div>

        <span
          data-testid="winners-saved-counter"
          className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#9EB2BE] bg-[#080D11] border border-white/[0.08] rounded-lg px-2.5 py-1 self-start sm:self-auto whitespace-nowrap"
        >
          <Flame className="w-3.5 h-3.5 text-[#F28C28]" />
          {winners.length} / {MAX_SAVED_WINNERS} Winners Saved
        </span>
      </div>

      {/* TAB 1: AUTO-SCAN IG PROFILE */}
      {activeTab === 'instagram_scan' && (
        <div className="space-y-4" data-testid="winner-panel-instagram">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Instagram className="w-4 h-4 text-[#7D919E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                placeholder="@yourhandle or instagram.com/yourhandle"
                className="w-full bg-[#080D11] border border-white/[0.1] focus:border-[#F28C28] rounded-lg pl-9 pr-3 py-2.5 text-xs sm:text-sm text-white placeholder-[#556975] outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="winner-scan-ig-btn"
              disabled={isScanningIg}
              onClick={() => void handleScanInstagram()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-55"
            >
              {isScanningIg ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Scanning Reels...
                </>
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  Scan Top Reels
                </>
              )}
            </button>
          </div>

          {scanError && (
            <div
              role="alert"
              data-testid="winner-ig-scan-alert"
              className="rounded-xl bg-[#13181F] border border-amber-400/30 p-3.5 space-y-2.5"
            >
              <div className="flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{scanError.message}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('video_url')}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#E6EEF2] border border-white/[0.08] cursor-pointer"
                >
                  Switch to Paste Video Link
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('video_upload')}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#E6EEF2] border border-white/[0.08] cursor-pointer"
                >
                  Switch to Upload Video
                </button>
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md text-[#9EB2BE] hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  Add Manually
                </button>
              </div>
            </div>
          )}

          {scannedReels.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[#9EB2BE] flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white">{scannedHandle}</span>
                  <span>· Top {scannedReels.length} Reels ranked by outlier lift</span>
                  {creatorMedianViews > 0 && (
                    <span className="text-[11px] text-[#7D919E] font-mono">
                      (Median: {formatCompactCount(creatorMedianViews)} views)
                    </span>
                  )}
                </div>
                <span
                  data-testid="winner-selected-count"
                  className="text-[11px] font-mono px-2.5 py-1 rounded-md bg-[#080D11] border border-white/[0.08] text-[#FFD3A8]"
                >
                  Selected: {selectedShortcodes.length}/{MAX_SAVED_WINNERS}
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
                          ? 'bg-[#161F25] border-[#F28C28] ring-1 ring-[#F28C28]/40'
                          : 'bg-[#090E13] border-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="relative aspect-[9/16] w-full bg-[#05080C] overflow-hidden">
                        {showThumb ? (
                          <img
                            src={reel.thumbnailUrl!}
                            alt={reel.captionExcerpt || `Reel ${reel.shortcode}`}
                            loading="lazy"
                            onError={() =>
                              setBrokenThumbs((prev) => ({ ...prev, [reel.shortcode]: true }))
                            }
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#3B4E5A]">
                            <Film className="w-7 h-7" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent pointer-events-none" />

                        {/* Checkbox indicator */}
                        <div
                          className={`absolute top-2 left-2 w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                            isSelected
                              ? 'bg-[#F28C28] border-[#F28C28] text-[#080C0F]'
                              : 'bg-black/60 border-white/30 text-transparent group-hover:border-white/60'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                        </div>

                        {/* Outlier score badge */}
                        {reel.outlierScore !== null && (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#F28C28]/90 text-[#080C0F] text-[10px] font-bold tabular-nums">
                            {reel.outlierScore}x Outlier
                          </span>
                        )}

                        {/* Bottom overlay metrics */}
                        <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-1 text-[10px] font-mono text-white">
                          <span className="inline-flex items-center gap-1 bg-black/60 backdrop-blur-sm px-1.5 py-0.5 rounded tabular-nums">
                            <Play className="w-2.5 h-2.5 text-[#F28C28]" />
                            {reel.views !== null ? formatCompactCount(reel.views) : 'Reel'}
                          </span>
                          {reel.durationSec !== null && (
                            <span className="bg-black/60 backdrop-blur-sm px-1.5 py-0.5 rounded text-[#C5D4DD] tabular-nums">
                              {formatDurationSeconds(reel.durationSec)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                        <p className="text-[11px] text-[#C5D4DD] line-clamp-2 leading-snug">
                          {reel.captionExcerpt || `Instagram Reel (${reel.shortcode})`}
                        </p>
                        {alreadySaved && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#2DD4BF]">
                            <CheckCircle2 className="w-3 h-3" />
                            Saved
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] text-[#7D919E]">
                  Pick 1–4 top Reels to extract their hook mechanics, pacing, and repeatable formula.
                </p>
                <button
                  type="button"
                  data-testid="winner-analyze-selected-btn"
                  disabled={selectedShortcodes.length === 0 || isAnalyzingBatch}
                  onClick={() => void handleAnalyzeSelectedReels()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isAnalyzingBatch ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {batchProgressLabel || 'Analyzing selected Reels...'}
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Analyze Selected ({selectedShortcodes.length})
                    </>
                  )}
                </button>
              </div>

              {batchError && (
                <p role="alert" className="text-xs text-amber-300">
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
                className="text-xs font-medium text-[#C5D4DD]"
              >
                Public Instagram Reel, TikTok, or YouTube Shorts link
              </label>
              {linkUrl.trim() && (
                <span
                  data-testid="winner-link-platform-badge"
                  className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border whitespace-nowrap ${
                    detectedLinkPlatform !== 'other'
                      ? 'bg-[#2DD4BF]/12 border-[#2DD4BF]/40 text-[#9EEAF2]'
                      : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
                  }`}
                >
                  {detectedLinkPlatform !== 'other'
                    ? getPlatformDisplayLabel(detectedLinkPlatform)
                    : 'Unsupported Link'}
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
              placeholder="https://www.instagram.com/reel/... or youtube.com/shorts/... or tiktok.com/..."
              className="w-full bg-[#080D11] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder-[#556975] outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="winner-link-note"
              className="block text-xs font-medium text-[#C5D4DD]"
            >
              Why do you think this hit? (optional)
            </label>
            <input
              id="winner-link-note"
              type="text"
              value={linkNote}
              onChange={(e) => setLinkNote(e.target.value)}
              placeholder="e.g. Strong first-line curiosity gap, viewers saved the 3-step checklist..."
              className="w-full bg-[#080D11] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#7D919E]">
              If a platform blocks stream extraction, we never guess — you can upload the clip directly.
            </p>
            <button
              type="button"
              data-testid="winner-analyze-link-btn"
              disabled={isAnalyzingLink || !linkUrl.trim() || remainingSlots === 0}
              onClick={() => void handleAnalyzeVideoLink()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isAnalyzingLink ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Extracting &amp; Analyzing...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Analyze Link
                </>
              )}
            </button>
          </div>

          {linkError && (
            <div
              role="alert"
              data-testid="winner-link-error"
              className="rounded-xl bg-[#13181F] border border-amber-400/30 p-3.5 space-y-2"
            >
              <div className="flex items-start gap-2 text-xs text-amber-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{linkError.message}</span>
              </div>
              <div className="flex flex-wrap gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('video_upload')}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-[#E6EEF2] border border-white/[0.08] cursor-pointer"
                >
                  Upload Video File Instead
                </button>
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md text-[#9EB2BE] hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  Add Details Manually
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
            aria-label="Choose or drop a video file to upload"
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
                ? 'bg-[#F28C28]/10 border-[#F28C28]'
                : 'bg-[#080D11] border-white/[0.14] hover:border-[#F28C28]/50'
            }`}
          >
            <div className="flex flex-col items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-[#F28C28]">
                <Video className="w-5 h-5" />
              </div>
              {selectedFile ? (
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-white break-all">{selectedFile.name}</p>
                  <p className="text-[11px] text-[#2DD4BF] font-mono">
                    {formatFileSizeMb(selectedFile.size)} · Ready to analyze
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-[#E6EEF2]">
                    Drop your top-performing clip here or click to browse
                  </p>
                  <p className="text-[11px] text-[#7D919E]">
                    Supports .mp4, .mov, .webm up to 100 MB · Temporary file deleted immediately after analysis
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="winner-upload-note"
              className="block text-xs font-medium text-[#C5D4DD]"
            >
              Optional context (views, saves, or why it stood out)
            </label>
            <input
              id="winner-upload-note"
              type="text"
              value={uploadNote}
              onChange={(e) => setUploadNote(e.target.value)}
              placeholder="e.g. 240K views on IG Reels · 9.4K saves"
              className="w-full bg-[#080D11] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none"
            />
          </div>

          {isUploadingVideo && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#C5D4DD]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 text-[#F28C28] animate-spin" />
                  {uploadStageLabel || 'Analyzing uploaded video...'}
                </span>
                <span className="font-mono text-[#F28C28] tabular-nums">{uploadProgressPct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#F28C28] transition-all duration-300"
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
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isUploadingVideo ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Analyzing Upload...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Analyze Upload
                </>
              )}
            </button>
          </div>

          {uploadError && (
            <p role="alert" data-testid="winner-upload-error" className="text-xs text-amber-300">
              {uploadError}
            </p>
          )}
        </div>
      )}

      {/* COLLAPSIBLE MANUAL FALLBACK */}
      <div className="pt-3 border-t border-white/[0.08]">
        <button
          type="button"
          data-testid="winner-manual-toggle"
          aria-expanded={manualOpen}
          onClick={() => setManualOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9EB2BE] hover:text-white transition-colors cursor-pointer"
        >
          {manualOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          Or add details manually
        </button>

        {manualOpen && (
          <div className="mt-3.5 rounded-xl bg-[#080D11] border border-white/[0.08] p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#C5D4DD]">
                  Video title or core hook
                </label>
                <input
                  type="text"
                  data-testid="viral-title-input"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder='e.g. "The 1 small shift that changed my results in week 2"'
                  className="w-full bg-[#0D1418] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#C5D4DD]">
                  Link (optional — IG, TikTok, YouTube)
                </label>
                <input
                  type="text"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://instagram.com/reel/..."
                  className="w-full bg-[#0D1418] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#C5D4DD]">
                  Verified views / engagement (optional)
                </label>
                <input
                  type="text"
                  value={manualViews}
                  onChange={(e) => setManualViews(e.target.value)}
                  placeholder="e.g. 180K views · 6.2K saves"
                  className="w-full bg-[#0D1418] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-[#C5D4DD]">Format</label>
                <ObsidianSelect
                  size="sm"
                  ariaLabel="Format"
                  value={manualFormat}
                  onChange={setManualFormat}
                  options={MANUAL_FORMAT_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label: opt.label,
                  }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-[#C5D4DD]">
                Script, transcript, or notes on why it worked
              </label>
              <textarea
                rows={3}
                data-testid="viral-notes-input"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Paste opening lines, script notes, or why viewers saved/commented..."
                className="w-full bg-[#0D1418] border border-white/[0.1] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="viral-add-entry-btn"
                disabled={winners.length >= MAX_SAVED_WINNERS}
                onClick={handleAddManualWinner}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-white/[0.1] text-xs font-medium text-[#E6EEF2] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Top Video ({winners.length}/{MAX_SAVED_WINNERS})
              </button>

              {winners.length > 0 && (
                <button
                  type="button"
                  data-testid="viral-analyze-ai-btn"
                  disabled={isAnalyzingManual}
                  onClick={() => void handleSynthesizeManualWithAi()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F28C28]/15 hover:bg-[#F28C28]/25 border border-[#F28C28]/50 text-xs font-semibold text-[#FFD3A8] disabled:opacity-50 cursor-pointer"
                >
                  {isAnalyzingManual ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isAnalyzingManual ? 'Synthesizing...' : 'Extract Viral Patterns with AI'}
                </button>
              )}
            </div>

            {manualError && <p className="text-xs text-amber-300">{manualError}</p>}
          </div>
        )}
      </div>

      {/* ANALYZED WINNERS SUMMARY TRAY */}
      {winners.length > 0 && (
        <div
          data-testid="analyzed-winners-tray"
          className="space-y-3 pt-4 border-t border-white/[0.08]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#2DD4BF] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Analyzed Winners ({winners.length} / {MAX_SAVED_WINNERS} Saved to Creator DNA)
            </p>
          </div>

          <div className="space-y-2.5">
            {winners.map((winner) => {
              const isExpanded = Boolean(expandedWinnerIds[winner.id]);
              return (
                <div
                  key={winner.id}
                  data-testid={`saved-winner-card-${winner.id}`}
                  className="rounded-xl bg-[#090F14] border border-white/[0.09] overflow-hidden"
                >
                  <div className="p-3.5 flex items-start gap-3">
                    {winner.thumbnailUrl && !brokenThumbs[winner.id] && (
                      <img
                        src={winner.thumbnailUrl}
                        alt={winner.title}
                        onError={() =>
                          setBrokenThumbs((prev) => ({ ...prev, [winner.id]: true }))
                        }
                        className="w-12 h-16 rounded-lg object-cover shrink-0 border border-white/[0.08] bg-black"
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
                            aria-label={isExpanded ? 'Collapse winner details' : 'Expand winner details'}
                            className="p-1.5 rounded-md text-[#8DA2AF] hover:text-white hover:bg-white/[0.06] cursor-pointer"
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
                            aria-label={`Remove ${winner.title}`}
                            className="p-1.5 rounded-md text-[#7D919E] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-[#D6E3EB] font-medium">
                          {formatSubtypeLabel(winner.formatSubtype)}
                        </span>
                        {winner.views !== null && (
                          <span className="px-2 py-0.5 rounded bg-[#F28C28]/12 border border-[#F28C28]/35 text-[#FFD3A8] font-mono tabular-nums">
                            {formatCompactCount(winner.views)} views
                          </span>
                        )}
                        {winner.outlierScore !== null && (
                          <span className="px-2 py-0.5 rounded bg-[#F28C28]/20 border border-[#F28C28]/50 text-[#FFD3A8] font-bold tabular-nums">
                            {winner.outlierScore}x Outlier
                          </span>
                        )}
                        {winner.durationSec !== null && (
                          <span className="px-2 py-0.5 rounded bg-white/[0.04] text-[#9EB2BE] font-mono tabular-nums">
                            {formatDurationSeconds(winner.durationSec)}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-[#2DD4BF]/10 border border-[#2DD4BF]/30 text-[#9EEAF2] font-mono">
                          {formatAnalysisSourceLabel(winner.analysisSource)}
                        </span>
                      </div>

                      {!isExpanded && winner.whyItWorked && (
                        <p className="text-[11px] text-[#95AAB7] line-clamp-2 leading-relaxed">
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
                        <div className="rounded-lg bg-[#0D151C] border border-white/[0.07] p-3 space-y-1.5">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                            Hook Breakdown
                          </p>
                          {winner.hookBreakdown.spokenLinePattern && (
                            <p className="text-[11px] text-[#E6EEF2] leading-relaxed">
                              <span className="text-[#8DA2AF] font-medium">Spoken Pattern: </span>
                              {winner.hookBreakdown.spokenLinePattern}
                            </p>
                          )}
                          {winner.hookBreakdown.onScreenTextPattern && (
                            <p className="text-[11px] text-[#E6EEF2] leading-relaxed">
                              <span className="text-[#8DA2AF] font-medium">On-Screen Text: </span>
                              {winner.hookBreakdown.onScreenTextPattern}
                            </p>
                          )}
                          {winner.hookBreakdown.visualInterrupt && (
                            <p className="text-[11px] text-[#C5D4DD] leading-relaxed">
                              <span className="text-[#8DA2AF] font-medium">Visual Interrupt: </span>
                              {winner.hookBreakdown.visualInterrupt}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {winner.whyItWorked && (
                          <div className="rounded-lg bg-[#0D151C] border border-white/[0.07] p-3 space-y-1">
                            <p className="text-[10px] font-mono uppercase tracking-wider text-[#2DD4BF]">
                              Why It Worked
                            </p>
                            <p className="text-[11px] text-[#D6E3EB] leading-relaxed">
                              {winner.whyItWorked}
                            </p>
                          </div>
                        )}
                        {winner.howItWorked && (
                          <div className="rounded-lg bg-[#0D151C] border border-white/[0.07] p-3 space-y-1">
                            <p className="text-[10px] font-mono uppercase tracking-wider text-[#9EB2BE]">
                              How It Worked
                            </p>
                            <p className="text-[11px] text-[#D6E3EB] leading-relaxed">
                              {winner.howItWorked}
                            </p>
                          </div>
                        )}
                      </div>

                      {winner.repeatableFormula && (
                        <div className="rounded-lg bg-[#141B22] border border-[#F28C28]/25 p-3 space-y-1">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                            Repeatable Formula
                          </p>
                          <p className="text-[11px] text-[#F2E6D8] leading-relaxed">
                            {winner.repeatableFormula}
                          </p>
                        </div>
                      )}

                      {winner.beatsJson.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#7D919E]">
                            Extracted Beats ({winner.beatsJson.length})
                          </p>
                          <div className="space-y-1">
                            {winner.beatsJson.slice(0, 6).map((b) => (
                              <div
                                key={b.beat}
                                className="flex items-start gap-2 text-[11px] bg-[#0B1117] border border-white/[0.05] rounded-md px-2.5 py-1.5"
                              >
                                <span className="font-mono text-[#F28C28] shrink-0">
                                  {b.time}
                                </span>
                                <span className="font-semibold text-[#C5D4DD] shrink-0">
                                  {b.role}:
                                </span>
                                <span className="text-[#95AAB7] leading-snug">{b.mechanic}</span>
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
