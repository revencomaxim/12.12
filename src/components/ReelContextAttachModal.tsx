import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ExternalLink,
  FileText,
  Film,
  Loader2,
  MessageSquareText,
  Play,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { ScriptBlueprint, VideoAnalysisResult } from '../types/script';
import type { PulseOutlierInsight } from '../utils/copilotAgentUtils';
import type { InstagramReelContextRecord } from '../utils/instagramPulseUtils';
import {
  buildReelContextRecordFromPost,
  cleanCaptionHookLine,
} from '../utils/reelOutlierUtils';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import {
  calculateVideoChunkCount,
  formatFileSizeLabel,
  inferVideoMimeType,
  MAX_VIDEO_UPLOAD_BYTES,
  VIDEO_UPLOAD_CHUNK_BYTES,
} from '../utils/scriptUtils';
import { computeVideoFileSha256 } from '../utils/videoCompressionUtils';
import { normalizeVisualBlueprintResult } from '../utils/visualBlueprintUtils';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';

type AttachTabId = 'link_script' | 'upload_video' | 'manual_summary';

export interface ReelContextAttachResult {
  record: InstagramReelContextRecord;
  savedAnalysis?: VideoAnalysisResult;
}

export interface ReelContextAttachModalProps {
  open: boolean;
  insight: PulseOutlierInsight | null;
  vaultScripts: ScriptBlueprint[];
  ultraEcoMode?: boolean;
  onClose: () => void;
  onAttachAndDissect: (result: ReelContextAttachResult) => Promise<void> | void;
}

export const ReelContextAttachModal: React.FC<ReelContextAttachModalProps> = ({
  open,
  insight,
  vaultScripts,
  ultraEcoMode = true,
  onClose,
  onAttachAndDissect,
}) => {
  const [activeTab, setActiveTab] = useState<AttachTabId>('link_script');
  const [scriptSearch, setScriptSearch] = useState('');
  const [selectedScriptId, setSelectedScriptId] = useState<string>('');

  const [summaryText, setSummaryText] = useState('');
  const [customTitleDraft, setCustomTitleDraft] = useState('');

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [isAnalyzingVideo, setIsAnalyzingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoStageLabel, setVideoStageLabel] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [thumbBroken, setThumbBroken] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    cancelledRef.current = false;
    setErrorMsg(null);
    setThumbBroken(false);
    setScriptSearch('');
    setSelectedScriptId('');
    setSummaryText(insight?.post.attachedHookSummary || insight?.post.caption || '');
    setCustomTitleDraft(insight?.post.customTitle || '');
    setVideoFile(null);
    setIsAnalyzingVideo(false);
    setVideoProgress(0);
    setVideoStageLabel('');
    setActiveTab(vaultScripts.length > 0 ? 'link_script' : 'manual_summary');

    return () => {
      cancelledRef.current = true;
    };
  }, [open, insight?.post.shortcode]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !isAnalyzingVideo) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, isAnalyzingVideo, onClose]);

  const filteredScripts = useMemo(() => {
    const q = scriptSearch.trim().toLowerCase();
    const sorted = [...vaultScripts]
      .filter((s) => !s.archived)
      .sort((a, b) => {
        const aPosted = a.productionStage === 'posted' ? 1 : 0;
        const bPosted = b.productionStage === 'posted' ? 1 : 0;
        if (bPosted !== aPosted) return bPosted - aPosted;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
    if (!q) return sorted;
    return sorted.filter((s) => {
      const hay = [
        s.title,
        s.subtitle,
        s.caption,
        s.goal,
        ...(s.timeline || []).map((b) => `${b.onScreenText || ''} ${b.spokenScript || ''}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [vaultScripts, scriptSearch]);

  if (!open || !insight) return null;

  const selectedScript = vaultScripts.find((s) => s.id === selectedScriptId) || null;
  const showThumb = Boolean(insight.thumbnailUrl && !thumbBroken);

  const handleLinkScriptSubmit = async () => {
    if (!selectedScript || isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const record = buildReelContextRecordFromPost(insight.post, {
        linkedScriptId: selectedScript.id,
        customTitle: selectedScript.title.trim(),
        contextSource: 'linked_script',
      });
      await onAttachAndDissect({ record });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to link script.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualSummarySubmit = async () => {
    const cleanSummary = summaryText.trim();
    if (cleanSummary.length < 15) {
      setErrorMsg('Paste at least a short spoken hook or 1-sentence summary (15+ characters).');
      return;
    }
    if (isSubmitting) return;
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      const derivedTitle =
        customTitleDraft.trim() || cleanCaptionHookLine(cleanSummary, 55) || insight.displayTitle;
      const record = buildReelContextRecordFromPost(insight.post, {
        attachedHookSummary: cleanSummary,
        customTitle: derivedTitle,
        contextSource: 'manual_summary',
      });
      await onAttachAndDissect({ record });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save summary.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAnalyzeUploadedVideo = async () => {
    if (!videoFile || isAnalyzingVideo || isSubmitting) return;
    if (videoFile.size > MAX_VIDEO_UPLOAD_BYTES) {
      setErrorMsg('Video exceeds the 2 GB upload limit. Please export a smaller clip.');
      return;
    }

    const resolvedMime = inferVideoMimeType(videoFile.name, videoFile.type) || 'video/mp4';
    setErrorMsg(null);
    setIsAnalyzingVideo(true);
    setVideoProgress(10);
    setVideoStageLabel('Fingerprinting video for fast cache check...');

    try {
      const videoHash = await computeVideoFileSha256(videoFile);
      const totalChunks = calculateVideoChunkCount(videoFile.size, VIDEO_UPLOAD_CHUNK_BYTES);

      setVideoProgress(18);
      setVideoStageLabel(`Initializing upload (${totalChunks} ${totalChunks === 1 ? 'chunk' : 'chunks'})...`);

      const initRes = await aiFetch('/api/video/jobs/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: videoFile.name,
          mimeType: resolvedMime,
          fileSize: videoFile.size,
          originalFileSize: videoFile.size,
          totalChunks,
          targetDurationSeconds: 40,
          brandNotes: `Outlier Instagram Reel (${insight.metricLabel}) ${insight.permalink}`,
          ecoMode: ultraEcoMode,
          videoHash,
          highDetail: false,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const initData = (await initRes.json().catch(() => ({}))) as {
        jobId?: string;
        status?: string;
        result?: VideoAnalysisResult;
        error?: string;
      };
      if (!initRes.ok || !initData.jobId) {
        throw new Error(initData.error || 'Could not initialize Reel video upload.');
      }

      let finalAnalysis: VideoAnalysisResult | null = null;

      if (initData.status === 'completed' && initData.result) {
        finalAnalysis = normalizeVisualBlueprintResult(initData.result);
      } else {
        const jobId = initData.jobId;
        const totalSizeLabel = formatFileSizeLabel(videoFile.size);

        for (let i = 0; i < totalChunks; i += 1) {
          if (cancelledRef.current) return;
          const start = i * VIDEO_UPLOAD_CHUNK_BYTES;
          const end = Math.min(videoFile.size, start + VIDEO_UPLOAD_CHUNK_BYTES);
          const chunkBlob = videoFile.slice(start, end);
          setVideoProgress(Math.min(48, 20 + Math.round(((i + 1) / totalChunks) * 28)));
          setVideoStageLabel(
            `Uploading chunk ${i + 1} of ${totalChunks} (${formatFileSizeLabel(end)} / ${totalSizeLabel})...`
          );

          const chunkRes = await aiFetch(`/api/video/jobs/${jobId}/chunk`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-chunk-index': String(i),
              'x-chunk-end': String(end),
            },
            body: chunkBlob,
          });
          if (!chunkRes.ok) {
            const errJson = (await chunkRes.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || `Failed uploading chunk ${i + 1}.`);
          }
        }

        if (cancelledRef.current) return;
        setVideoProgress(55);
        setVideoStageLabel('Analyzing Reel hook, pacing & spoken transcript with Gemini...');

        const startRes = await aiFetch(`/api/video/jobs/${jobId}/start`, { method: 'POST' });
        if (!startRes.ok) {
          const errJson = (await startRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Could not start Gemini Reel video analysis.');
        }

        // Poll job completion (up to 4 minutes)
        for (let poll = 0; poll < 120; poll += 1) {
          if (cancelledRef.current) return;
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const statusRes = await aiFetch(`/api/video/jobs/${jobId}`);
          const statusData = (await statusRes.json().catch(() => ({}))) as {
            status?: string;
            stageLabel?: string;
            progressPercent?: number;
            result?: VideoAnalysisResult;
            error?: string;
          };
          if (statusData.stageLabel) setVideoStageLabel(statusData.stageLabel);
          if (typeof statusData.progressPercent === 'number') {
            setVideoProgress(Math.max(55, Math.min(98, statusData.progressPercent)));
          }
          if (statusData.status === 'completed' && statusData.result) {
            finalAnalysis = normalizeVisualBlueprintResult(statusData.result);
            break;
          }
          if (statusData.status === 'failed') {
            throw new Error(statusData.error || 'Video analysis failed.');
          }
        }
      }

      if (!finalAnalysis) {
        throw new Error('Video analysis timed out. Please try a shorter clip or paste a quick summary.');
      }

      setVideoProgress(100);
      setVideoStageLabel('Reel analyzed! Launching grounded dissection...');

      const aiTopicTitle =
        cleanCaptionHookLine(
          finalAnalysis.hookDeconstruction?.spokenHook ||
            finalAnalysis.remixedConcept ||
            finalAnalysis.summary,
          55
        ) ||
        finalAnalysis.summary.slice(0, 55).trim() ||
        insight.displayTitle;

      const attachedTranscript = [
        finalAnalysis.summary ? `Summary: ${finalAnalysis.summary}` : '',
        finalAnalysis.overallScoreWhyItWorked
          ? `Why It Worked: ${finalAnalysis.overallScoreWhyItWorked}`
          : '',
        finalAnalysis.hookDeconstruction?.visualHook
          ? `Visual Hook: ${finalAnalysis.hookDeconstruction.visualHook}`
          : '',
        finalAnalysis.hookDeconstruction?.spokenHook
          ? `Spoken Hook: ${finalAnalysis.hookDeconstruction.spokenHook}`
          : '',
        finalAnalysis.pacingAndEditing?.averageCutCadence
          ? `Pacing: ${finalAnalysis.pacingAndEditing.averageCutCadence}`
          : '',
        ...(finalAnalysis.shotByShot || [])
          .slice(0, 10)
          .map((s) => `[${s.timestamp}] ${s.shotType}: ${s.visualDetail} | ${s.audioAndText}`),
      ]
        .filter(Boolean)
        .join('\n');

      const record = buildReelContextRecordFromPost(insight.post, {
        attachedAnalysisId: finalAnalysis.id,
        aiTopicTitle,
        attachedTranscript,
        contextSource: 'video_analysis',
      });

      await onAttachAndDissect({ record, savedAnalysis: finalAnalysis });
    } catch (err) {
      if (!cancelledRef.current) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to analyze uploaded Reel video.');
      }
    } finally {
      if (!cancelledRef.current) {
        setIsAnalyzingVideo(false);
      }
    }
  };

  return (
    <OverlayPortal>
      <div
        data-testid="reel-context-attach-modal"
        className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-black/75 backdrop-blur-sm flex items-center justify-center p-4`}
        onClick={(e) => {
          if (e.target === e.currentTarget && !isSubmitting && !isAnalyzingVideo) {
            onClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reel-context-modal-title"
          className="w-full max-w-2xl rounded-2xl bg-[#0D1418] border border-[#24353F] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        >
          {/* Header with Reel Thumbnail, Views & Open Reel Link */}
          <div className="px-5 py-4 border-b border-[#1E2E37] bg-[#0A1115] flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-[76px] rounded-lg overflow-hidden border border-[#2A3F4B] bg-[#090F13] shrink-0 flex items-center justify-center">
                {showThumb ? (
                  <img
                    src={insight.thumbnailUrl}
                    alt={insight.displayTitle}
                    onError={() => setThumbBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Play className="w-4 h-4 text-[#7D939E] fill-current" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-[#F28C28]">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Attach Reel Context Before Dissecting
                </span>
                <h2
                  id="reel-context-modal-title"
                  className="text-base font-semibold text-[#F1F5F6] leading-snug line-clamp-1"
                >
                  {insight.displayTitle}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BB0BC]">
                  <span className="tabular-nums">
                    {insight.postedDate ? `${insight.postedDate} · ` : ''}
                    {insight.metricLabel}
                  </span>
                  {insight.permalink && (
                    <a
                      href={insight.permalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="reel-context-modal-open-reel"
                      className="inline-flex items-center gap-1 text-[#2BB3C0] hover:text-[#6EE7F0] font-medium"
                    >
                      <span>Open Reel</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isSubmitting || isAnalyzingVideo}
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-lg text-[#8CA0AB] hover:text-white hover:bg-[#17242C] transition-colors cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 3-option mode selector */}
          <div className="px-5 pt-4 space-y-3">
            <p className="text-xs text-[#9BB0BC] leading-relaxed">
              This Reel only has view metrics so far. Attach its real script, video clip, or spoken hook once — it saves to your cloud library, updates the Reel&apos;s title permanently, and immediately runs an accurate dissection.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="tablist">
              {(
                [
                  {
                    id: 'link_script' as const,
                    label: 'Link Existing Script',
                    sub: `${vaultScripts.filter((s) => !s.archived).length} in Vault`,
                    icon: FileText,
                  },
                  {
                    id: 'upload_video' as const,
                    label: 'Upload Reel Video',
                    sub: '.mp4 / .mov · Gemini',
                    icon: Upload,
                  },
                  {
                    id: 'manual_summary' as const,
                    label: 'Paste Hook / Summary',
                    sub: '1 quick text box',
                    icon: MessageSquareText,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={isAnalyzingVideo || isSubmitting}
                    onClick={() => {
                      setErrorMsg(null);
                      setActiveTab(tab.id);
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#10262B] border-[#2BB3C0] text-[#F1F5F6]'
                        : 'bg-[#090F13] border-[#1E2E37] text-[#9BB0BC] hover:border-[#2C424F] hover:text-[#E6EFF3]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#2BB3C0]' : 'text-[#6D828D]'}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{tab.label}</div>
                      <div className="text-[10px] font-mono text-[#7D939E] truncate">{tab.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body content */}
          <div className="p-5 overflow-y-auto flex-1 space-y-4">
            {activeTab === 'link_script' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#6D828D] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={scriptSearch}
                    onChange={(e) => setScriptSearch(e.target.value)}
                    placeholder="Search your Vault scripts by title, hook, or caption..."
                    data-testid="reel-context-script-search"
                    className="w-full pl-9 pr-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>

                {filteredScripts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#24353F] bg-[#090F13] p-5 text-center space-y-1.5">
                    <p className="text-xs font-medium text-[#D7E2E7]">No matching Vault scripts found.</p>
                    <p className="text-[11px] text-[#7D939E]">
                      Switch to &quot;Upload Reel Video&quot; or &quot;Paste Hook / Summary&quot; to attach context directly.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {filteredScripts.slice(0, 30).map((script) => {
                      const isSelected = selectedScriptId === script.id;
                      const firstLine =
                        script.timeline?.[0]?.spokenScript ||
                        script.timeline?.[0]?.onScreenText ||
                        script.subtitle ||
                        '';
                      return (
                        <button
                          key={script.id}
                          type="button"
                          onClick={() => setSelectedScriptId(script.id)}
                          data-testid={`reel-context-script-option-${script.id}`}
                          className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                            isSelected
                              ? 'bg-[#0E2429] border-[#2BB3C0] ring-1 ring-[#2BB3C0]/40'
                              : 'bg-[#090F13] border-[#1E2E37] hover:border-[#2C424F]'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-[#F1F5F6] truncate">
                                {script.title || 'Untitled Script'}
                              </span>
                              {script.productionStage && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                                    script.productionStage === 'posted'
                                      ? 'bg-[#0C2620] text-[#6EE7B7] border border-[#34D399]/35'
                                      : 'bg-[#142027] text-[#8CA0AB] border border-[#24353F]'
                                  }`}
                                >
                                  {script.productionStage}
                                </span>
                              )}
                              {script.targetLength && (
                                <span className="text-[10px] font-mono text-[#7D939E]">
                                  {script.targetLength}
                                </span>
                              )}
                            </div>
                            {firstLine && (
                              <p className="text-[11px] text-[#8CA0AB] line-clamp-1">{firstLine}</p>
                            )}
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-[#2BB3C0] shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'upload_video' && (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,.mp4,.mov,video/*"
                  className="hidden"
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    setErrorMsg(null);
                    setVideoFile(picked);
                  }}
                />
                <div
                  onClick={() => !isAnalyzingVideo && fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (isAnalyzingVideo) return;
                    const dropped = e.dataTransfer.files?.[0];
                    if (dropped) {
                      setErrorMsg(null);
                      setVideoFile(dropped);
                    }
                  }}
                  className="rounded-xl border border-dashed border-[#2A3F4B] hover:border-[#2BB3C0] bg-[#090F13] p-6 text-center space-y-2 transition-colors cursor-pointer"
                >
                  <div className="w-10 h-10 mx-auto rounded-xl bg-[#10262B] border border-[#2BB3C0]/35 flex items-center justify-center text-[#2BB3C0]">
                    <Film className="w-5 h-5" />
                  </div>
                  {videoFile ? (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-[#F1F5F6]">{videoFile.name}</p>
                      <p className="text-[11px] font-mono text-[#7D939E]">
                        {formatFileSizeLabel(videoFile.size)} · Ready for Gemini multimodal analysis
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-[#E6EFF3]">
                        Drop your Reel video (.mp4 / .mov) here or click to browse
                      </p>
                      <p className="text-[11px] text-[#7D939E]">
                        Gemini will analyze its real opening hook, visual pacing, and spoken transcript before dissecting.
                      </p>
                    </div>
                  )}
                </div>

                {isAnalyzingVideo && (
                  <div className="rounded-lg bg-[#090F13] border border-[#24353F] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 text-[#7DE3ED] font-medium">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {videoStageLabel || 'Analyzing video...'}
                      </span>
                      <span className="font-mono text-[11px] text-[#8CA0AB] tabular-nums">
                        {videoProgress}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#152229] overflow-hidden">
                      <div
                        className="h-full bg-[#2BB3C0] transition-all duration-300"
                        style={{ width: `${Math.max(8, videoProgress)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'manual_summary' && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="reel-context-custom-title"
                    className="block text-[11px] font-semibold text-[#9BB0BC] mb-1"
                  >
                    Display Title (optional — auto-derived from your hook if blank)
                  </label>
                  <input
                    id="reel-context-custom-title"
                    type="text"
                    value={customTitleDraft}
                    onChange={(e) => setCustomTitleDraft(e.target.value)}
                    placeholder="e.g., One-Light Bedroom Cinematography Trick"
                    className="w-full px-3 py-2 text-xs text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="reel-context-summary-input"
                    className="block text-[11px] font-semibold text-[#9BB0BC] mb-1"
                  >
                    Spoken Hook / Quick Summary
                  </label>
                  <textarea
                    id="reel-context-summary-input"
                    rows={5}
                    value={summaryText}
                    onChange={(e) => setSummaryText(e.target.value)}
                    data-testid="reel-context-summary-textarea"
                    placeholder="Paste the opening 0-3s spoken hook or summarize what this Reel showed and why viewers stayed..."
                    className="w-full px-3 py-2.5 text-xs leading-relaxed text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#090F13] border border-[#24353F] rounded-lg focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[#EF4444]/40 bg-[#261215] px-3 py-2 text-xs text-[#FCA5A5]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="px-5 py-3.5 border-t border-[#1E2E37] bg-[#0A1115] flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isSubmitting || isAnalyzingVideo}
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-[#9BB0BC] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>

            {activeTab === 'link_script' && (
              <button
                type="button"
                data-testid="reel-context-link-submit-btn"
                disabled={!selectedScript || isSubmitting}
                onClick={() => void handleLinkScriptSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#4EE3AA] transition-colors cursor-pointer disabled:opacity-45"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Link Script &amp; Dissect</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {activeTab === 'upload_video' && (
              <button
                type="button"
                data-testid="reel-context-video-submit-btn"
                disabled={!videoFile || isAnalyzingVideo || isSubmitting}
                onClick={() => void handleAnalyzeUploadedVideo()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#49C8D4] transition-colors cursor-pointer disabled:opacity-45"
              >
                {isAnalyzingVideo ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Film className="w-3.5 h-3.5" />
                )}
                <span>{isAnalyzingVideo ? 'Analyzing Reel...' : 'Analyze Video & Dissect'}</span>
                {!isAnalyzingVideo && <ArrowRight className="w-3.5 h-3.5" />}
              </button>
            )}

            {activeTab === 'manual_summary' && (
              <button
                type="button"
                data-testid="reel-context-summary-submit-btn"
                disabled={summaryText.trim().length < 15 || isSubmitting}
                onClick={() => void handleManualSummarySubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#4EE3AA] transition-colors cursor-pointer disabled:opacity-45"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Save Summary &amp; Dissect</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
