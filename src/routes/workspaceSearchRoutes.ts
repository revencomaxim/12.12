import express, { type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import { getSupabaseAdminClient } from '../services/reelsDatabaseService.ts';
import type { LinkedAgentAsset, LinkedAssetType } from '../utils/ecosystemBus.ts';
import {
  buildHydratedLinkedAssetsBlock,
  type WorkspaceSearchMatch,
  type WorkspaceSearchTypeFilter,
} from '../utils/rootNetworkUtils.ts';

export interface WorkspaceSearchRouterDependencies {
  getSupabase?: () => SupabaseClient | null;
  authMiddleware?: typeof requireVerifiedUserOrGuest;
}

const VALID_TYPE_FILTERS = new Set<WorkspaceSearchTypeFilter>([
  'all',
  'reel',
  'template',
  'script',
  'hook',
  'timeline',
  'board',
]);

function getActorId(req: AuthRequest): string {
  return String(req.verifiedActor?.id || req.user?.uid || '').trim();
}

export function sanitizeSearchQuery(raw: unknown): string {
  return String(raw || '')
    .replace(/[%_*(),"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

export function normalizeSearchTypeFilter(raw: unknown): WorkspaceSearchTypeFilter {
  const lower = String(raw || 'all').trim().toLowerCase() as WorkspaceSearchTypeFilter;
  return VALID_TYPE_FILTERS.has(lower) ? lower : 'all';
}

function formatCompactViews(views: unknown): string {
  const num = Number(views);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M views`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K views`;
  return `${Math.round(num)} views`;
}

function formatReelBreakdownForPrompt(raw: Record<string, unknown>): string {
  const parts: string[] = [];
  const handle = typeof raw.creator_handle === 'string' && raw.creator_handle.trim()
    ? `@${raw.creator_handle.replace(/^@/, '').trim()}`
    : '';
  const views = formatCompactViews(raw.views);
  const outlier =
    typeof raw.outlier_score === 'number' && Number.isFinite(raw.outlier_score) && raw.outlier_score > 0
      ? `${raw.outlier_score.toFixed(1)}x outlier`
      : '';
  const metaLine = [handle, views, outlier].filter(Boolean).join(' · ');
  if (metaLine) parts.push(`Metrics: ${metaLine}`);

  if (typeof raw.caption === 'string' && raw.caption.trim()) {
    parts.push(`Caption: ${raw.caption.trim().slice(0, 800)}`);
  }

  const aiBreakdown = raw.ai_breakdown;
  if (aiBreakdown && typeof aiBreakdown === 'object') {
    const bd = aiBreakdown as Record<string, unknown>;
    if (typeof bd.transcript === 'string' && bd.transcript.trim()) {
      parts.push(`Transcript: ${bd.transcript.trim().slice(0, 1600)}`);
    } else if (typeof raw.transcript === 'string' && raw.transcript.trim()) {
      parts.push(`Transcript: ${raw.transcript.trim().slice(0, 1600)}`);
    }
    if (typeof bd.hook === 'string' && bd.hook.trim()) {
      parts.push(`Hook Analysis: ${bd.hook.trim().slice(0, 400)}`);
    } else if (typeof bd.hookBreakdown === 'string' && bd.hookBreakdown.trim()) {
      parts.push(`Hook Analysis: ${bd.hookBreakdown.trim().slice(0, 400)}`);
    }
    if (typeof bd.whyItWorked === 'string' && bd.whyItWorked.trim()) {
      parts.push(`Why It Worked: ${bd.whyItWorked.trim().slice(0, 500)}`);
    }
    if (typeof bd.structure === 'string' && bd.structure.trim()) {
      parts.push(`Structure: ${bd.structure.trim().slice(0, 500)}`);
    } else if (Array.isArray(bd.beats) && bd.beats.length > 0) {
      parts.push(`Beats: ${JSON.stringify(bd.beats).slice(0, 900)}`);
    }
    if (parts.length <= 2) {
      parts.push(`AI Breakdown: ${JSON.stringify(bd).slice(0, 1400)}`);
    }
  } else if (typeof raw.transcript === 'string' && raw.transcript.trim()) {
    parts.push(`Transcript: ${raw.transcript.trim().slice(0, 1600)}`);
  }

  return parts.join('\n').trim();
}

function formatPayloadFallback(asset: LinkedAgentAsset): string {
  const payload = asset.payload;
  if (!payload || typeof payload !== 'object') {
    return [asset.title, asset.subtitle].filter(Boolean).join(' — ');
  }
  const lines: string[] = [];
  const candidateKeys: Array<[string, string]> = [
    ['full_spoken_script', 'Full Spoken Script'],
    ['spokenScript', 'Spoken Script'],
    ['transcript', 'Transcript'],
    ['hook', 'Hook'],
    ['caption', 'Caption'],
    ['body', 'Content'],
    ['content', 'Content'],
    ['description', 'Description'],
    ['prompt', 'Prompt Template'],
    ['notes', 'Notes'],
    ['structure', 'Structure'],
    ['whyItWorks', 'Why It Works'],
    ['ai_breakdown', 'AI Breakdown'],
    ['timeline', 'Timeline'],
    ['date', 'Scheduled Date'],
    ['category', 'Category'],
    ['status', 'Status'],
    ['format', 'Format'],
  ];

  for (const [key, label] of candidateKeys) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim()) {
      lines.push(`${label}: ${val.trim().slice(0, 1800)}`);
    } else if (Array.isArray(val) && val.length > 0) {
      lines.push(`${label}: ${JSON.stringify(val).slice(0, 1400)}`);
    } else if (val && typeof val === 'object') {
      lines.push(`${label}: ${JSON.stringify(val).slice(0, 1200)}`);
    }
  }

  if (lines.length === 0) {
    return JSON.stringify(payload).slice(0, 1200);
  }
  return lines.join('\n').slice(0, 3200);
}

/**
 * Exact server-side hydration of linkedAssets for Tier 2 AI Agent injection.
 * Queries ONLY internal Supabase tables (0 external API calls) and gracefully blends
 * verified local payloads for scripts, templates, hooks, and schedule items.
 */
export async function hydrateLinkedAssetsForAgent(params: {
  linkedAssets: LinkedAgentAsset[];
  userId?: string;
  supabase?: SupabaseClient | null;
}): Promise<{
  block: string;
  hydratedCount: number;
  resolvedSummaries: Array<{ id: string; type: LinkedAssetType; title: string; source: 'supabase' | 'payload' }>;
}> {
  const assets = Array.isArray(params.linkedAssets) ? params.linkedAssets.slice(0, 12) : [];
  if (assets.length === 0) {
    return { block: '', hydratedCount: 0, resolvedSummaries: [] };
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  const userId = String(params.userId || '').trim();

  const entries = await Promise.all(
    assets.map(async (asset) => {
      let hydratedContent = '';
      let source: 'supabase' | 'payload' = 'payload';

      if (supabase) {
        try {
          if (asset.type === 'reel') {
            const lookupShortcode = String(asset.shortcode || asset.id || '').trim();
            if (lookupShortcode) {
              const { data } = await supabase
                .from('global_reels')
                .select('shortcode, title, creator_handle, caption, views, outlier_score, transcript, ai_breakdown')
                .eq('shortcode', lookupShortcode)
                .limit(1)
                .maybeSingle();
              if (data) {
                hydratedContent = formatReelBreakdownForPrompt(data as Record<string, unknown>);
                source = 'supabase';
              }
            }
          } else if (asset.type === 'board_item' && userId) {
            const { data } = await supabase
              .from('strategy_board_items')
              .select('id, title, body, item_type, payload')
              .eq('id', asset.id)
              .eq('user_id', userId)
              .limit(1)
              .maybeSingle();
            if (data) {
              const row = data as Record<string, unknown>;
              const pieces = [
                typeof row.body === 'string' && row.body.trim() ? row.body.trim().slice(0, 2200) : '',
                row.payload && typeof row.payload === 'object' && Object.keys(row.payload as object).length > 0
                  ? `Details: ${JSON.stringify(row.payload).slice(0, 900)}`
                  : '',
              ].filter(Boolean);
              if (pieces.length > 0) {
                hydratedContent = pieces.join('\n');
                source = 'supabase';
              }
            }
          } else if (asset.type === 'timeline' && userId) {
            const { data, error } = await supabase
              .from('timeline_items')
              .select('*')
              .eq('id', asset.id)
              .eq('user_id', userId)
              .limit(1)
              .maybeSingle();
            if (!error && data) {
              hydratedContent = formatPayloadFallback({
                ...asset,
                payload: data as Record<string, unknown>,
              });
              source = 'supabase';
            }
          }
        } catch {
          // Graceful fallback to local payload if table does not exist or lookup fails
        }
      }

      if (!hydratedContent) {
        hydratedContent = formatPayloadFallback(asset);
      }

      return {
        asset,
        hydratedContent,
        source,
      };
    })
  );

  return {
    block: buildHydratedLinkedAssetsBlock(
      entries.map((e) => ({ asset: e.asset, hydratedContent: e.hydratedContent }))
    ),
    hydratedCount: entries.length,
    resolvedSummaries: entries.map((e) => ({
      id: e.asset.id,
      type: e.asset.type,
      title: e.asset.title,
      source: e.source,
    })),
  };
}

/**
 * Lightweight, read-only local workspace search endpoint (ZERO external ScrapeCreators API calls).
 * Mounts: GET /api/workspace/search?q=<query>&type=<all|reel|template|script|hook|timeline|board>
 */
export function createWorkspaceSearchRouter(deps?: WorkspaceSearchRouterDependencies) {
  const router = express.Router();
  const resolveSupabase = deps?.getSupabase ?? (() => getSupabaseAdminClient());
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;

  router.get('/api/workspace/search', authGuard, async (req: AuthRequest, res: Response) => {
    const query = sanitizeSearchQuery(req.query.q);
    const typeFilter = normalizeSearchTypeFilter(req.query.type);
    const userId = getActorId(req);
    const supabase = resolveSupabase();

    if (!supabase) {
      return res.json({ matches: [], source: 'local-only' });
    }

    const matches: WorkspaceSearchMatch[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: WorkspaceSearchMatch) => {
      if (!item.id || !item.title) return;
      const key = `${item.type}:${item.id}`;
      if (seen.has(key) || matches.length >= 8) return;
      seen.add(key);
      matches.push(item);
    };

    const tasks: Array<Promise<void>> = [];

    // 1. VideoRadar Reels (`global_reels` + user's `user_vault_reels` prioritized)
    if (typeFilter === 'all' || typeFilter === 'reel') {
      tasks.push(
        (async () => {
          try {
            let q = supabase
              .from('global_reels')
              .select('shortcode, title, creator_handle, views, outlier_score, thumb_r2_url, media_unavailable')
              .gt('views', 0)
              .order('outlier_score', { ascending: false, nullsFirst: false })
              .limit(typeFilter === 'reel' ? 14 : 8);

            if (query) {
              q = q.or(`title.ilike.%${query}%,creator_handle.ilike.%${query}%,shortcode.ilike.%${query}%`);
            }

            const { data, error } = await q;
            if (!error && Array.isArray(data)) {
              for (const row of data as Array<Record<string, unknown>>) {
                if (row.media_unavailable === true) continue;
                const sc = String(row.shortcode || '').trim();
                if (!sc) continue;
                const handle = typeof row.creator_handle === 'string' && row.creator_handle.trim()
                  ? `@${row.creator_handle.replace(/^@/, '').trim()}`
                  : '';
                const viewsLabel = formatCompactViews(row.views);
                const sub = [handle, viewsLabel].filter(Boolean).join(' · ');
                const thumb =
                  typeof row.thumb_r2_url === 'string' && row.thumb_r2_url.trim()
                    ? row.thumb_r2_url.trim()
                    : `/api/reels/${encodeURIComponent(sc)}/thumb`;
                pushUnique({
                  id: sc,
                  type: 'reel',
                  title: String(row.title || handle || `Reel ${sc}`).trim().slice(0, 120),
                  subtitle: sub || 'VideoRadar Reel',
                  shortcode: sc,
                  ...(thumb ? { thumbnail_url: thumb } : {}),
                });
              }
            }
          } catch {
            // Non-fatal
          }
        })()
      );
    }

    // 2. Saved Vault Reels (`user_vault_reels`)
    if ((typeFilter === 'all' || typeFilter === 'reel' || typeFilter === 'hook') && userId) {
      tasks.push(
        (async () => {
          try {
            const { data: vaultLinks, error } = await supabase
              .from('user_vault_reels')
              .select('shortcode')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(12);
            if (error || !Array.isArray(vaultLinks) || vaultLinks.length === 0) return;

            const shortcodes = vaultLinks
              .map((v) => String((v as Record<string, unknown>).shortcode || '').trim())
              .filter(Boolean);
            if (shortcodes.length === 0) return;

            let q = supabase
              .from('global_reels')
              .select('shortcode, title, creator_handle, views, thumb_r2_url, media_unavailable')
              .in('shortcode', shortcodes)
              .limit(8);
            if (query) {
              q = q.or(`title.ilike.%${query}%,creator_handle.ilike.%${query}%`);
            }
            const { data: reelsData } = await q;
            if (Array.isArray(reelsData)) {
              for (const row of reelsData as Array<Record<string, unknown>>) {
                if (row.media_unavailable === true) continue;
                const sc = String(row.shortcode || '').trim();
                if (!sc) continue;
                const handle = typeof row.creator_handle === 'string' && row.creator_handle.trim()
                  ? `@${row.creator_handle.replace(/^@/, '').trim()}`
                  : '';
                pushUnique({
                  id: sc,
                  type: 'reel',
                  title: String(row.title || handle || `Vault Reel ${sc}`).trim().slice(0, 120),
                  subtitle: [handle, 'Saved Vault'].filter(Boolean).join(' · '),
                  shortcode: sc,
                  thumbnail_url:
                    typeof row.thumb_r2_url === 'string' && row.thumb_r2_url.trim()
                      ? row.thumb_r2_url.trim()
                      : `/api/reels/${encodeURIComponent(sc)}/thumb`,
                });
              }
            }
          } catch {
            // Non-fatal
          }
        })()
      );
    }

    // 3. Strategy Board Items (`strategy_board_items`)
    if ((typeFilter === 'all' || typeFilter === 'board' || typeFilter === 'script') && userId) {
      tasks.push(
        (async () => {
          try {
            let q = supabase
              .from('strategy_board_items')
              .select('id, title, body, item_type, ref_id')
              .eq('user_id', userId)
              .order('updated_at', { ascending: false })
              .limit(6);
            if (query) {
              q = q.or(`title.ilike.%${query}%,body.ilike.%${query}%`);
            }
            const { data, error } = await q;
            if (!error && Array.isArray(data)) {
              for (const row of data as Array<Record<string, unknown>>) {
                const rawItemType = String(row.item_type || 'note');
                const mappedType: LinkedAssetType =
                  rawItemType === 'script' ? 'script' : 'board_item';
                if (typeFilter === 'script' && mappedType !== 'script') continue;
                if (typeFilter === 'board' && mappedType !== 'board_item') continue;
                pushUnique({
                  id: String(row.id || '').trim(),
                  type: mappedType,
                  title: String(row.title || 'Board Item').trim().slice(0, 120),
                  subtitle:
                    typeof row.body === 'string' && row.body.trim()
                      ? row.body.trim().slice(0, 72)
                      : 'AI Agent Board',
                });
              }
            }
          } catch {
            // Non-fatal
          }
        })()
      );
    }

    // 4. Timeline Items (`timeline_items` — optional table, gracefully ignored if unprovisioned)
    if ((typeFilter === 'all' || typeFilter === 'timeline') && userId) {
      tasks.push(
        (async () => {
          try {
            let q = supabase
              .from('timeline_items')
              .select('id, title, tab_name, status, scheduled_date, notes')
              .eq('user_id', userId)
              .limit(6);
            if (query) {
              q = q.or(`title.ilike.%${query}%,notes.ilike.%${query}%`);
            }
            const { data, error } = await q;
            if (!error && Array.isArray(data)) {
              for (const row of data as Array<Record<string, unknown>>) {
                const sub = [
                  typeof row.tab_name === 'string' ? row.tab_name : '',
                  typeof row.scheduled_date === 'string' ? row.scheduled_date : '',
                  typeof row.status === 'string' ? row.status : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                pushUnique({
                  id: String(row.id || '').trim(),
                  type: 'timeline',
                  title: String(row.title || 'Timeline Item').trim().slice(0, 120),
                  subtitle: sub || 'Schedule & Focus',
                });
              }
            }
          } catch {
            // Optional table; ignore cleanly if not provisioned
          }
        })()
      );
    }

    await Promise.all(tasks);

    return res.json({
      matches: matches.slice(0, 8),
      source: 'supabase',
    });
  });

  return router;
}
