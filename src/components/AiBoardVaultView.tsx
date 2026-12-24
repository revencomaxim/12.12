import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { LinkToAgentButton } from './LinkToAgentButton';
import {
  ExternalLink,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BrandProfile,
  CopilotSelectedContext,
  SocialPlatform,
  VaultItem,
  VaultItemKind,
} from '../types/aiBoard';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { aiFetch } from '../utils/aiClientUtils';
import { extractInstagramShortcode } from '../utils/instagramEnrichmentPipeline';
import { ObsidianSelect } from './ObsidianSelect';
import { subscribeEcosystemEvent } from '../utils/ecosystemBus';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatCompactNumber } from '../i18n/formatters';
import type { UiLanguage } from '../i18n/supportedLanguages';

interface AiBoardVaultViewProps {
  items: VaultItem[];
  activeBrand: BrandProfile;
  onAddVaultItem: (item: VaultItem) => void;
  onDeleteVaultItem: (id: string) => void;
  onDropVaultItemOnBoard: (item: VaultItem) => void;
  onOpenVaultItemAsDedicatedBoard?: (item: VaultItem) => void;
  onSelectCopilotContext?: (ctx: CopilotSelectedContext) => void;
}

const KIND_FILTERS: Array<{ id: 'all' | VaultItemKind; label: string }> = [
  { id: 'all', label: 'All Swipes' },
  { id: 'hook', label: 'Hooks' },
  { id: 'video', label: 'Videos' },
  { id: 'carousel', label: 'Carousels' },
  { id: 'script', label: 'Scripts' },
  { id: 'creator', label: 'Creators' },
  { id: 'note', label: 'Notes' },
];

interface CachedVaultIgMetric {
  views: number | null;
  enrichmentStatus?: 'pending' | 'enriched' | 'unavailable';
}

function formatCompactViews(
  n: number,
  lang: UiLanguage,
  tUi: (key: string, params?: Record<string, string | number>) => string
): string {
  return tUi('board:vaultView.viewsCompact', {
    count: n,
    formatted: formatCompactNumber(n, lang),
  });
}

export const AiBoardVaultView: React.FC<AiBoardVaultViewProps> = ({
  items,
  activeBrand,
  onAddVaultItem,
  onDeleteVaultItem,
  onDropVaultItemOnBoard,
  onOpenVaultItemAsDedicatedBoard,
  onSelectCopilotContext,
}) => {
  useRequireNamespace('board');
  const { t: tUi, language: uiLanguage } = useLanguage();
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | VaultItemKind>('all');
  const [brandScope, setBrandScope] = useState<'active' | 'all'>('active');
  const [adding, setAdding] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<VaultItemKind>('hook');
  const [platform, setPlatform] = useState<SocialPlatform>('instagram');
  const [sourceUrl, setSourceUrl] = useState('');
  const [content, setContent] = useState('');
  const [whyItWorks, setWhyItWorks] = useState('');

  const [igMetricsByShortcode, setIgMetricsByShortcode] = useState<Record<string, CachedVaultIgMetric>>({});
  const [isSyncingIgViews, setIsSyncingIgViews] = useState(false);
  const [igSyncMessage, setIgSyncMessage] = useState<string | null>(null);

  const instagramShortcodeItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ shortcode: string; url: string; title: string; kind: 'reel' | 'p' }> = [];
    for (const item of items) {
      if (item.platform !== 'instagram' || !item.sourceUrl) continue;
      const ext = extractInstagramShortcode(item.sourceUrl);
      if (!ext || seen.has(ext.shortcode)) continue;
      seen.add(ext.shortcode);
      list.push({
        shortcode: ext.shortcode,
        url: ext.canonicalUrl,
        title: item.title,
        kind: ext.kind,
      });
    }
    return list;
  }, [items]);

  const hydrateCachedVaultIgMetrics = useCallback(async (shortcodes: string[]): Promise<number> => {
    if (shortcodes.length === 0) return 0;
    try {
      const resp = await aiFetch(
        `/api/instagram/videos/metrics?shortcodes=${encodeURIComponent(shortcodes.slice(0, 40).join(','))}`
      );
      if (!resp.ok) return 0;
      const payload = (await resp.json()) as {
        metrics?: Record<string, CachedVaultIgMetric>;
        pendingCount?: number;
      };
      if (payload.metrics) {
        setIgMetricsByShortcode((prev) => ({ ...prev, ...payload.metrics }));
      }
      return Number(payload.pendingCount || 0);
    } catch {
      return 0;
    }
  }, []);

  useEffect(() => {
    return subscribeEcosystemEvent('vault:updated', () => {
      const codes = instagramShortcodeItems.map((i) => i.shortcode);
      if (codes.length > 0) {
        void hydrateCachedVaultIgMetrics(codes);
      }
    });
  }, [instagramShortcodeItems, hydrateCachedVaultIgMetrics]);

  // Cache-only hydration on mount / list change — NEVER triggers Bright Data scraping on page load
  useEffect(() => {
    const codes = instagramShortcodeItems.map((i) => i.shortcode);
    if (codes.length > 0) {
      void hydrateCachedVaultIgMetrics(codes);
    }
  }, [instagramShortcodeItems, hydrateCachedVaultIgMetrics]);

  const pollVaultIgMetrics = useCallback(
    (codes: string[], attempt = 1) => {
      if (attempt > 36 || codes.length === 0) {
        setIsSyncingIgViews(false);
        return;
      }
      const delayMs = attempt === 1 ? 3000 : 6000;
      window.setTimeout(() => {
        void hydrateCachedVaultIgMetrics(codes).then((pending) => {
          if (pending > 0) {
            pollVaultIgMetrics(codes, attempt + 1);
          } else {
            setIsSyncingIgViews(false);
          }
        });
      }, delayMs);
    },
    [hydrateCachedVaultIgMetrics]
  );

  // Batch all Swipe Vault Instagram links into ONE Bright Data `/trigger` async collection call
  const handleBatchSyncIgViews = async () => {
    if (isSyncingIgViews || instagramShortcodeItems.length === 0) return;
    setIsSyncingIgViews(true);
    setIgSyncMessage(null);
    try {
      const resp = await aiFetch('/api/instagram/videos/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: instagramShortcodeItems.map((it) => ({
            shortcode: it.shortcode,
            url: it.url,
            kind: it.kind,
            title: it.title,
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        records?: Array<{
          shortcode: string;
          views: number | null;
          enrichmentStatus?: 'pending' | 'enriched' | 'unavailable';
        }>;
        queuedCount?: number;
        brightDataConfigured?: boolean;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Could not sync Instagram views.');
      }
      if (Array.isArray(data.records)) {
        const nextMap: Record<string, CachedVaultIgMetric> = {};
        for (const r of data.records) {
          nextMap[r.shortcode] = { views: r.views, enrichmentStatus: r.enrichmentStatus };
        }
        setIgMetricsByShortcode((prev) => ({ ...prev, ...nextMap }));
      }
      if (data.brightDataConfigured === false) {
        setIgSyncMessage('Add BRIGHTDATA_API_KEY in AI Studio Secrets to pull live Instagram views.');
        setIsSyncingIgViews(false);
        return;
      }
      if (data.queuedCount && data.queuedCount > 0) {
        setIgSyncMessage(tUi('board:vaultView.enrichingLinks', { count: data.queuedCount }));
        pollVaultIgMetrics(instagramShortcodeItems.map((i) => i.shortcode));
      } else {
        setIgSyncMessage('All Swipe Vault Instagram metrics are up to date (24h cache cooldown active).');
        setIsSyncingIgViews(false);
      }
    } catch (err) {
      setIgSyncMessage(err instanceof Error ? err.message : 'Failed to sync Instagram views.');
      setIsSyncingIgViews(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (brandScope === 'active' && item.brandId !== activeBrand.id) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.content.toLowerCase().includes(q) ||
        item.whyItWorks.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, brandScope, activeBrand.id, kindFilter, search]);

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const nowIso = new Date().toISOString();
    const cleanSourceUrl = sourceUrl.trim();
    onAddVaultItem({
      id: `vault-${Date.now()}`,
      brandId: activeBrand.id,
      kind,
      title: title.trim(),
      platform,
      ...(cleanSourceUrl ? { sourceUrl: cleanSourceUrl } : {}),
      creatorHandle: activeBrand.handle,
      content: content.trim(),
      whyItWorks: whyItWorks.trim() || 'Saved as a proven high-retention swipe reference.',
      tags: [kind, platform],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // If an Instagram post/reel link was saved, ingest shortcode & enrich asynchronously once (respects 24h cooldown)
    if (platform === 'instagram' && cleanSourceUrl) {
      const ext = extractInstagramShortcode(cleanSourceUrl);
      if (ext) {
        void aiFetch('/api/instagram/videos/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: [
              {
                shortcode: ext.shortcode,
                url: ext.canonicalUrl,
                kind: ext.kind,
                title: title.trim(),
              },
            ],
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.queuedCount > 0) {
              pollVaultIgMetrics([ext.shortcode]);
            }
          })
          .catch(() => {});
      }
    }

    setTitle('');
    setSourceUrl('');
    setContent('');
    setWhyItWorks('');
    setAdding(false);
  };

  return (
    <div
      data-testid="ai-board-vault-view"
      className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 md:pt-16 pb-20 lg:pb-8"
      style={{ backgroundColor: 'var(--ab-canvas-bg)', color: 'var(--ab-text)' }}
    >
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold tracking-tight">{tUi('board:vaultView.swipeVault')}</h1>
            <p className="text-xs sm:text-sm text-[var(--ab-muted)] mt-0.5">{tUi('board:vaultView.saveWinningHooksBreakoutReelsCarousels')}{' '}</p>
          </div>
          <div className="flex items-center gap-2">
            {instagramShortcodeItems.length > 0 && (
              <button
                type="button"
                data-testid="vault-sync-ig-views-btn"
                disabled={isSyncingIgViews}
                onClick={() => void handleBatchSyncIgViews()}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] hover:border-[var(--ab-accent)] text-xs font-semibold text-[var(--ab-text)] cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {isSyncingIgViews ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--ab-accent)]" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--ab-accent)]" />
                )}
                {isSyncingIgViews ? tUi('board:auto.syncingIgViews') : tUi('board:auto.syncIgViews')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
              style={{ backgroundColor: 'var(--ab-accent)' }}
            >
              <Plus className="w-4 h-4" />{tUi('board:vaultView.saveSwipe')}{' '}</button>
          </div>
        </div>

        {igSyncMessage && (
          <div className="rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] px-3 py-2 text-xs text-[var(--ab-muted)]">
            {igSyncMessage}
          </div>
        )}

        {/* Manual Add Form */}
        {adding && (
          <form
            onSubmit={handleSaveManual}
            className="rounded-2xl border border-[var(--ab-border)] p-4 space-y-3"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <AutoResizeTextarea
                required
                minHeight={36}
                maxHeight={120}
                rows={1}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tUi('board:vaultView.swipeTitleEG2Second')}
                className="md:col-span-2 px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
              <ObsidianSelect
                size="sm"
                ariaLabel={tUi('board:ariaLabels.vaultItemKind')}
                value={kind}
                onChange={(val) => setKind(val as VaultItemKind)}
                options={[
                  { value: 'hook', label: 'Hook' },
                  { value: 'video', label: 'Video' },
                  { value: 'carousel', label: 'Carousel' },
                  { value: 'script', label: 'Script' },
                  { value: 'creator', label: 'Creator' },
                  { value: 'note', label: 'Note' },
                ]}
              />
              <ObsidianSelect
                size="sm"
                ariaLabel={tUi('board:ariaLabels.socialPlatform')}
                value={platform}
                onChange={(val) => setPlatform(val as SocialPlatform)}
                options={[
                  { value: 'instagram', label: 'Instagram' },
                  { value: 'youtube', label: 'YouTube' },
                  { value: 'tiktok', label: 'TikTok' },
                  { value: 'linkedin', label: 'LinkedIn' },
                  { value: 'web', label: 'Web' },
                ]}
              />
            </div>
            <input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder={tUi('board:vaultView.optionalReferenceUrlHttps')}
              className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
            />
            <AutoResizeTextarea
              required
              minHeight={84}
              maxHeight={360}
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={tUi('board:vaultView.pasteTheExactHookTranscriptExcerpt')}
              className="w-full px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs leading-relaxed focus:outline-none focus:border-[var(--ab-accent)]"
            />
            <div className="flex flex-wrap items-start gap-3">
              <AutoResizeTextarea
                minHeight={36}
                maxHeight={160}
                rows={1}
                value={whyItWorks}
                onChange={(e) => setWhyItWorks(e.target.value)}
                placeholder={tUi('board:vaultView.whyItWorksRetentionTriggerPsychology')}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface-subtle)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
              />
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--ab-accent)' }}
              >{tUi('board:vaultView.saveToVault')}{' '}</button>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-xl border border-[var(--ab-border)] text-xs text-[var(--ab-muted)] cursor-pointer"
              >{tUi('board:vaultView.cancel')}{' '}</button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-[var(--ab-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tUi('board:vaultView.searchSavedHooksVideosCarousels')}
              className="w-full pl-9 pr-3 py-2.5 sm:py-2 rounded-xl border border-[var(--ab-border)] bg-[var(--ab-surface)] text-base sm:text-xs focus:outline-none focus:border-[var(--ab-accent)]"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setKindFilter(f.id)}
                className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 ${
                  kindFilter === f.id
                    ? 'border-[var(--ab-accent)] text-white'
                    : 'border-[var(--ab-border)] text-[var(--ab-muted)] hover:text-[var(--ab-text)]'
                }`}
                style={
                  kindFilter === f.id
                    ? { backgroundColor: 'var(--ab-accent)' }
                    : { backgroundColor: 'var(--ab-surface)' }
                }
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setBrandScope((s) => (s === 'active' ? 'all' : 'active'))}
              className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-mono border border-[var(--ab-border)] bg-[var(--ab-surface)] text-[var(--ab-muted)] hover:text-[var(--ab-text)] cursor-pointer whitespace-nowrap shrink-0"
            >
              {brandScope === 'active' ? tUi('board:auto.only', { v1: activeBrand.name }) : tUi('board:auto.allBrands')}
            </button>
          </div>
        </div>

        {/* Grid */}
        {filtered.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-[var(--ab-border)] p-10 text-center space-y-2"
            style={{ backgroundColor: 'var(--ab-surface)' }}
          >
            <p className="text-sm font-semibold">{tUi('board:vaultView.noSwipesMatchThisFilterYet')}</p>
            <p className="text-xs text-[var(--ab-muted)]">{tUi('board:vaultView.saveWinningHooksFromYoutumaxAi')}{' '}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => {
              const igExt = item.platform === 'instagram' && item.sourceUrl
                ? extractInstagramShortcode(item.sourceUrl)
                : null;
              const igViews = igExt ? igMetricsByShortcode[igExt.shortcode]?.views : null;
              const hasValidIgViews = typeof igViews === 'number' && igViews > 0;

              return (
                <article
                  key={item.id}
                  onClick={() =>
                    onSelectCopilotContext?.({
                      kind: 'note',
                      id: item.id,
                      title: item.title,
                      subtitle: `${item.kind.toUpperCase()} · ${item.platform}`,
                      snippet: `${item.content.slice(0, 140)}${item.whyItWorks ? ` | ${item.whyItWorks}` : ''}`,
                      platform: item.platform,
                      sourceUrl: item.sourceUrl,
                    })
                  }
                  className="rounded-2xl border border-[var(--ab-border)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--ab-accent)]/60 transition-colors"
                  style={{ backgroundColor: 'var(--ab-surface)' }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold leading-snug">{item.title}</h3>
                        <div className="text-[11px] font-mono text-[var(--ab-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            {item.kind.toUpperCase()} · {item.platform}
                            {item.creatorHandle ? ` · ${item.creatorHandle}` : ''}
                          </span>
                          {hasValidIgViews && (
                            <span
                              data-testid={`vault-item-views-${item.id}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold"
                            >
                              <Eye className="w-3 h-3 shrink-0" />
                              {formatCompactViews(igViews, uiLanguage, tUi)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <LinkToAgentButton
                          variant="compact"
                          testId={`vault-link-agent-${item.id}`}
                          asset={{
                            id: item.id,
                            type: 'hook',
                            title: item.title,
                            subtitle: `${item.kind.toUpperCase()} · ${item.platform}`,
                            payload: {
                              content: item.content,
                              whyItWorks: item.whyItWorks,
                              platform: item.platform,
                              creatorHandle: item.creatorHandle,
                              sourceUrl: item.sourceUrl,
                            },
                          }}
                        />
                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={tUi('board:vaultView.openReferenceLink')}
                            onClick={(e) => e.stopPropagation()}
                            className="p-1 text-[var(--ab-muted)] hover:text-[var(--ab-accent)]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          aria-label={tUi('board:auto.deleteSwipe', { v1: item.title })}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteVaultItem(item.id);
                          }}
                          className="p-1 text-[var(--ab-muted)] hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed line-clamp-4 whitespace-pre-wrap">
                      {item.content}
                    </p>
                    {item.whyItWorks && (
                      <p className="text-[11px] text-[var(--ab-muted)] leading-snug border-t border-[var(--ab-border)] pt-2">
                        {item.whyItWorks}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch gap-2">
                    {onOpenVaultItemAsDedicatedBoard && (
                      <button
                        type="button"
                        data-testid={`vault-open-new-board-${item.id}`}
                        onClick={() => onOpenVaultItemAsDedicatedBoard(item)}
                        className="min-h-[42px] sm:min-h-0 flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: 'var(--ab-accent)' }}
                      >
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />{tUi('board:vaultView.openAsNewBoard')}{' '}</button>
                    )}
                    <button
                      type="button"
                      data-testid={`vault-drop-active-${item.id}`}
                      onClick={() => onDropVaultItemOnBoard(item)}
                      className={`min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        onOpenVaultItemAsDedicatedBoard
                          ? 'border border-[var(--ab-border)] text-[var(--ab-text)] hover:border-[var(--ab-accent)]'
                          : 'w-full text-white'
                      }`}
                      style={
                        onOpenVaultItemAsDedicatedBoard
                          ? { backgroundColor: 'var(--ab-surface-subtle)' }
                          : { backgroundColor: 'var(--ab-accent)' }
                      }
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      {onOpenVaultItemAsDedicatedBoard ? tUi('board:auto.dropOnActive') : tUi('board:auto.dropOnActiveBoard')}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
