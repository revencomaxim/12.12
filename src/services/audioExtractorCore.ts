import type { SupabaseClient } from '@supabase/supabase-js';
import {
  extractAudioFromRawReel,
  isGenericOriginalAudio,
  mergeAudioTrackRow,
  type ExtractedAudioCandidate,
  type GlobalAudioTrackRow,
} from '../utils/audioLibraryUtils.ts';

const OPTIONAL_AUDIO_COLUMNS = [
  'r2_audio_url',
  'sample_reel_shortcode',
  'avg_reel_views',
  'search_tags',
  'is_trending',
  'last_refreshed_at',
  'updated_at',
] as const;

function stripUnknownAudioColumns(
  rows: Array<Record<string, unknown>>,
  errorMessage: string
): { stripped: Array<Record<string, unknown>>; removedAny: boolean } {
  const lower = errorMessage.toLowerCase();
  const toRemove = OPTIONAL_AUDIO_COLUMNS.filter((col) => lower.includes(col));
  if (toRemove.length === 0) {
    return { stripped: rows, removedAny: false };
  }
  return {
    removedAny: true,
    stripped: rows.map((row) => {
      const copy = { ...row };
      for (const col of toRemove) delete copy[col];
      return copy;
    }),
  };
}

interface AggregatedAudioBatch {
  candidate: ExtractedAudioCandidate;
  count: number;
  viewSamples: number[];
}

/**
 * Extracts licensed & original sound tracks from raw ScrapeCreators Reel items
 * and merge-upserts them into `public.global_audio_tracks` using the server `service_role` client.
 * Never throws on missing `clips_metadata` or non-fatal DB warnings so Reel ingestion never blocks.
 */
export async function extractAndUpsertAudioToSupabase(
  supabase: SupabaseClient | null,
  rawReelItems: unknown,
  extraTags: readonly string[] = [],
  markTrending = false,
  opts?: { nowIso?: string; skipGenericOriginal?: boolean }
): Promise<{
  tracks: GlobalAudioTrackRow[];
  audioIdByShortcode: Map<string, string>;
}> {
  const audioIdByShortcode = new Map<string, string>();
  const items = Array.isArray(rawReelItems) ? rawReelItems : [];
  if (items.length === 0) {
    return { tracks: [], audioIdByShortcode };
  }

  const normalizedExtraTags = Array.from(
    new Set(
      (Array.isArray(extraTags) ? extraTags : [])
        .map((t) => (typeof t === 'string' ? t.trim().toLowerCase() : ''))
        .filter(Boolean)
    )
  );

  const grouped = new Map<string, AggregatedAudioBatch>();
  for (const item of items) {
    let candidate: ExtractedAudioCandidate | null = null;
    try {
      candidate = extractAudioFromRawReel(item);
    } catch {
      candidate = null;
    }
    if (!candidate || !candidate.audio_id) continue;
    if (opts?.skipGenericOriginal && isGenericOriginalAudio(candidate)) {
      continue;
    }

    if (candidate.sample_reel_shortcode) {
      audioIdByShortcode.set(candidate.sample_reel_shortcode, candidate.audio_id);
    }

    const existingGroup = grouped.get(candidate.audio_id);
    if (!existingGroup) {
      grouped.set(candidate.audio_id, {
        candidate,
        count: 1,
        viewSamples: candidate.reel_views ? [candidate.reel_views] : [],
      });
    } else {
      existingGroup.count += 1;
      if (candidate.reel_views) {
        existingGroup.viewSamples.push(candidate.reel_views);
      }
      // Prefer richer fields if earlier item lacked them
      existingGroup.candidate = {
        ...existingGroup.candidate,
        title:
          existingGroup.candidate.title !== 'Untitled Track' &&
          existingGroup.candidate.title !== 'Original Audio'
            ? existingGroup.candidate.title
            : candidate.title,
        artist:
          existingGroup.candidate.artist !== 'Unknown Artist' &&
          existingGroup.candidate.artist !== 'Original Creator'
            ? existingGroup.candidate.artist
            : candidate.artist,
        duration_ms: existingGroup.candidate.duration_ms ?? candidate.duration_ms,
        cover_url: existingGroup.candidate.cover_url ?? candidate.cover_url,
        audio_stream_url: existingGroup.candidate.audio_stream_url ?? candidate.audio_stream_url,
        sample_reel_shortcode:
          existingGroup.candidate.sample_reel_shortcode ?? candidate.sample_reel_shortcode,
        global_usage_count:
          Math.max(
            existingGroup.candidate.global_usage_count ?? 0,
            candidate.global_usage_count ?? 0
          ) || null,
        global_usage_label:
          (candidate.global_usage_count ?? 0) > (existingGroup.candidate.global_usage_count ?? 0)
            ? candidate.global_usage_label ?? existingGroup.candidate.global_usage_label ?? null
            : existingGroup.candidate.global_usage_label ?? candidate.global_usage_label ?? null,
        highlight_start_ms:
          existingGroup.candidate.highlight_start_ms ?? candidate.highlight_start_ms ?? null,
      };
    }
  }

  if (grouped.size === 0) {
    return { tracks: [], audioIdByShortcode };
  }

  const nowIso = opts?.nowIso || new Date().toISOString();
  const audioIds = Array.from(grouped.keys());

  if (!supabase) {
    const inMemoryTracks = audioIds.map((id) => {
      const grp = grouped.get(id)!;
      return mergeAudioTrackRow(null, grp.candidate, {
        extraTags: normalizedExtraTags,
        markTrending,
        nowIso,
        incrementUsageBy: grp.count,
        viewSamples: grp.viewSamples,
      });
    });
    return { tracks: inMemoryTracks, audioIdByShortcode };
  }

  try {
    const { data: existingRows, error: fetchError } = await supabase
      .from('global_audio_tracks')
      .select('*')
      .in('audio_id', audioIds);

    if (fetchError) {
      console.warn('[AudioExtractor] Could not read existing global_audio_tracks:', fetchError.message);
    }

    const existingMap = new Map<string, GlobalAudioTrackRow>(
      ((existingRows || []) as GlobalAudioTrackRow[]).map((row) => [row.audio_id, row])
    );

    const mergedTracks = audioIds.map((id) => {
      const grp = grouped.get(id)!;
      return mergeAudioTrackRow(existingMap.get(id), grp.candidate, {
        extraTags: normalizedExtraTags,
        markTrending,
        nowIso,
        incrementUsageBy: grp.count,
        viewSamples: grp.viewSamples,
      });
    });

    let payload = mergedTracks.map((track) => {
      const clean = { ...(track as unknown as Record<string, unknown>) };
      delete clean.is_saved;
      delete clean.source;
      delete clean.merged_audio_ids;
      delete clean.unique_creators;
      delete clean.global_usage_count;
      delete clean.global_usage_label;
      delete clean.highlight_start_ms;
      delete clean.dna_fit_reason;
      delete clean.most_downloaded_segment;
      return clean;
    });

    for (let attempt = 0; attempt < 5; attempt++) {
      const { error: upsertError } = await supabase
        .from('global_audio_tracks')
        .upsert(payload, { onConflict: 'audio_id' });
      if (!upsertError) {
        return { tracks: mergedTracks, audioIdByShortcode };
      }

      const { stripped, removedAny } = stripUnknownAudioColumns(
        payload,
        String(upsertError.message || '')
      );
      if (!removedAny) {
        console.warn('[AudioExtractor] global_audio_tracks upsert warning:', upsertError.message);
        return { tracks: mergedTracks, audioIdByShortcode };
      }
      payload = stripped;
    }

    return { tracks: mergedTracks, audioIdByShortcode };
  } catch (err) {
    console.warn(
      '[AudioExtractor] Non-fatal extraction error (Reel saving unaffected):',
      err instanceof Error ? err.message : err
    );
    return { tracks: [], audioIdByShortcode };
  }
}
