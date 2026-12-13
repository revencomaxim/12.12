import type { VideoAnalysisResult } from '../types/script';

export type VideoAnalysisSourceType = 'Link' | 'Upload';

export interface VideoAnalysisHistoryDisplayMeta {
  sourceType: VideoAnalysisSourceType;
  dateTimeLabel: string;
  duplicateIndex: number | null;
}

export function inferVideoAnalysisSourceType(
  item: Pick<VideoAnalysisResult, 'id' | 'fileName'>
): VideoAnalysisSourceType {
  const id = (item.id || '').trim().toLowerCase();
  const fileName = (item.fileName || '').trim();
  if (id.startsWith('vid-link-')) return 'Link';
  if (/^https?:\/\//i.test(fileName)) return 'Link';
  if (/^@[a-z0-9._-]+\s+[—-]\s+/i.test(fileName)) return 'Link';
  return 'Upload';
}

export function formatAnalysisDateTimeLabel(
  analyzedAt?: string,
  options?: { timeZone?: string }
): string {
  if (!analyzedAt) return '';
  const parsed = new Date(analyzedAt);
  if (Number.isNaN(parsed.getTime())) return '';

  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  if (options?.timeZone === 'UTC') {
    const month = monthNames[parsed.getUTCMonth()];
    const day = parsed.getUTCDate();
    const hh = String(parsed.getUTCHours()).padStart(2, '0');
    const mm = String(parsed.getUTCMinutes()).padStart(2, '0');
    return `${month} ${day} · ${hh}:${mm}`;
  }

  const month = monthNames[parsed.getMonth()];
  const day = parsed.getDate();
  const hh = String(parsed.getHours()).padStart(2, '0');
  const mm = String(parsed.getMinutes()).padStart(2, '0');
  return `${month} ${day} · ${hh}:${mm}`;
}

export function resolveVideoAnalysisDurationLabel(item: VideoAnalysisResult): string {
  return (
    item.estimatedDuration ||
    (item.blueprintSummary?.totalDurationSec
      ? `${item.blueprintSummary.totalDurationSec}s`
      : 'Analyzed')
  );
}

/**
 * Computes unambiguous display metadata for Recent Analyses cards so repeated runs
 * on the same clip/link are differentiated by exact timestamp, Upload/Link badge,
 * and a #2 / #3 index whenever the full signature collides.
 */
export function buildVideoAnalysisHistoryDisplayMap(
  items: ReadonlyArray<VideoAnalysisResult>,
  options?: { timeZone?: string }
): Map<string, VideoAnalysisHistoryDisplayMeta> {
  const signatureCounts = new Map<string, number>();
  const intermediate = items.map((item) => {
    const sourceType = inferVideoAnalysisSourceType(item);
    const dateTimeLabel = formatAnalysisDateTimeLabel(item.analyzedAt, options);
    const durationLabel = resolveVideoAnalysisDurationLabel(item);
    const sig = `${(item.fileName || '').trim().toLowerCase()}|${durationLabel}|${dateTimeLabel}|${sourceType}`;
    signatureCounts.set(sig, (signatureCounts.get(sig) || 0) + 1);
    return { item, sourceType, dateTimeLabel, sig };
  });

  const seenPerSig = new Map<string, number>();
  const result = new Map<string, VideoAnalysisHistoryDisplayMeta>();

  for (const entry of intermediate) {
    const total = signatureCounts.get(entry.sig) || 1;
    const occurrence = (seenPerSig.get(entry.sig) || 0) + 1;
    seenPerSig.set(entry.sig, occurrence);

    result.set(entry.item.id, {
      sourceType: entry.sourceType,
      dateTimeLabel: entry.dateTimeLabel,
      duplicateIndex: total > 1 && occurrence > 1 ? occurrence : null,
    });
  }

  return result;
}
