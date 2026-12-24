import React, { useEffect, useState } from 'react';
import {
  Archive,
  BookmarkPlus,
  Check,
  ExternalLink,
  Flame,
  Maximize2,
  Megaphone,
  Minimize2,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { DISCOVERY_CREATORS, STARTER_META_ADS } from '../data/aiBoardTemplates';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal, useOverlay } from './OverlayPortal';
import type {
  BoardThemeMode,
  CreatorProfileData,
  MetaAdLibraryItem,
  SocialPlatform,
  VaultItem,
} from '../types/aiBoard';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type RightDockPanelKind = 'discover' | 'vault' | 'meta-ads';

interface DiscoveredCreatorItem {
  id: string;
  handle: string;
  displayName: string;
  platform: 'youtube' | 'instagram' | 'tiktok' | 'linkedin';
  niche: string;
  followersLabel: string;
  medianViewsLabel: string;
  topPostTitle: string;
  topPostViews: string;
  outlierMultiplier: string;
  hookFormula: string;
  sourceUrl: string;
}

interface AgentDiscoveryPanelsProps {
  activePanel: RightDockPanelKind | null;
  onClose: () => void;
  vaultItems: VaultItem[];
  brandName: string;
  activeBrandId?: string;
  onDropCreatorProfile: (creator: CreatorProfileData, title: string, sourceUrl: string) => void;
  onDropTopPost: (post: { title: string; content: string; platform: SocialPlatform; sourceUrl?: string }) => void;
  onDropVaultItem: (item: VaultItem) => void;
  onDropMetaAd: (ad: MetaAdLibraryItem) => void;
  onSaveToVault?: (item: VaultItem) => void;
  theme: BoardThemeMode;
}

export const AgentDiscoveryPanels: React.FC<AgentDiscoveryPanelsProps> = ({
  activePanel,
  onClose,
  vaultItems,
  brandName,
  activeBrandId = 'brand-ottercrew',
  onDropCreatorProfile,
  onDropTopPost,
  onDropVaultItem,
  onDropMetaAd,
  onSaveToVault,
  theme,
}) => {
  useRequireNamespace('board');
  const { t: tUi } = useLanguage();
  const isLight = theme === 'light';

  // Discover state
  const [discPlatform, setDiscPlatform] = useState<'all' | 'youtube' | 'instagram' | 'tiktok' | 'linkedin'>('all');
  const [discSort, setDiscSort] = useState<'outliers' | 'relevant' | 'latest'>('outliers');
  const [discMinViews, setDiscMinViews] = useState<'all' | '100K+' | '500K+' | '1M+'>('all');
  const [discQuery, setDiscQuery] = useState('');
  const [creators, setCreators] = useState<DiscoveredCreatorItem[]>(DISCOVERY_CREATORS);
  const [discLoading, setDiscLoading] = useState(false);
  const [hasSearchedCreators, setHasSearchedCreators] = useState(false);

  // Vault drawer search
  const [vaultQuery, setVaultQuery] = useState('');
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  // Meta Ads state
  const [adQuery, setAdQuery] = useState('');
  const [adSearchMode, setAdSearchMode] = useState<'keyword' | 'facebook-page'>('keyword');
  const [ads, setAds] = useState<MetaAdLibraryItem[]>(STARTER_META_ADS);
  const [adsLoading, setAdsLoading] = useState(false);
  const [adsExpanded, setAdsExpanded] = useState(false);

  useEffect(() => {
    if (activePanel === 'discover' && creators.length === 0) {
      setCreators(DISCOVERY_CREATORS);
    }
  }, [activePanel, creators.length]);

  if (!activePanel) return null;

  const runCreatorSearch = async (
    plat = discPlatform,
    sort = discSort,
    minV = discMinViews
  ) => {
    setDiscLoading(true);
    setHasSearchedCreators(true);
    try {
      const r = await aiFetch('/api/agent/discover-creators', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: discQuery,
          platform: plat,
          sortBy: sort,
          minViews: minV === 'all' ? '' : minV,
        }),
      });
      const d = await r.json();
      if (Array.isArray(d.creators)) {
        setCreators(d.creators);
      }
    } catch {
      // keep existing
    } finally {
      setDiscLoading(false);
    }
  };

  const runMetaAdsSearch = async (mode = adSearchMode) => {
    setAdsLoading(true);
    try {
      const r = await aiFetch('/api/agent/meta-ads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: adQuery,
          brandName,
          searchMode: mode,
        }),
      });
      const d = await r.json();
      if (Array.isArray(d.ads)) {
        setAds(d.ads);
      }
    } catch {
      // keep starter
    } finally {
      setAdsLoading(false);
    }
  };

  const handleSaveCreatorToVault = (c: DiscoveredCreatorItem) => {
    if (!onSaveToVault) return;
    const nowIso = new Date().toISOString();
    onSaveToVault({
      id: `vault-find-${c.id}-${Date.now()}`,
      brandId: activeBrandId,
      kind: 'creator',
      title: `${c.topPostTitle} (${c.displayName})`,
      platform: c.platform,
      sourceUrl: c.sourceUrl,
      creatorHandle: c.handle,
      content: `Creator: ${c.displayName} (${c.handle}) · ${c.followersLabel}\nNiche: ${c.niche}\nTop Post: ${c.topPostTitle} (${c.topPostViews}, ${c.outlierMultiplier})\nHook Formula: ${c.hookFormula}`,
      whyItWorks: `${c.outlierMultiplier} outlier in ${c.niche}: ${c.hookFormula}`,
      tags: ['find', c.platform, c.outlierMultiplier],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setSavedIds((prev) => ({ ...prev, [c.id]: true }));
  };

  const handleSaveAdToVault = (ad: MetaAdLibraryItem) => {
    if (!onSaveToVault) return;
    const nowIso = new Date().toISOString();
    onSaveToVault({
      id: `vault-ad-${ad.id}-${Date.now()}`,
      brandId: activeBrandId,
      kind: 'hook',
      title: `${ad.brandName}: ${ad.headline}`,
      platform: ad.platform,
      ...(ad.landingUrl ? { sourceUrl: ad.landingUrl } : {}),
      creatorHandle: ad.pageHandle,
      content: `${ad.primaryText}\n\nCTA: ${ad.ctaLabel} · Format: ${ad.format} · Active: ${ad.activeDays}d`,
      whyItWorks: `${ad.hookAngle} — ${ad.whyItConverts}`,
      tags: ['meta-ad', ad.format.toLowerCase()],
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    setSavedIds((prev) => ({ ...prev, [ad.id]: true }));
  };

  const buildProfilePayload = (c: DiscoveredCreatorItem): CreatorProfileData => ({
    handle: c.handle,
    displayName: c.displayName,
    platform: c.platform,
    followersLabel: c.followersLabel || 'Unverified',
    postsCountLabel: 'Live search match',
    mode: 'latest-outliers',
    limit: 10,
    lastSyncedLabel: 'Fetched live',
    autoRefreshDaily: false,
    posts: [
      {
        id: `${c.id}-p1`,
        title: c.topPostTitle,
        viewsLabel: c.topPostViews || 'Unverified',
        likesLabel: 'Unverified',
        outlierMultiplier: c.outlierMultiplier || 'Live Match',
        isOutlier: c.outlierMultiplier !== 'Unverified' && c.outlierMultiplier !== 'Live Match',
        publishedLabel: 'Live match',
        sourceUrl: c.sourceUrl,
      },
    ],
  });

  const filteredVault = vaultItems.filter((item) => {
    const q = vaultQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q) ||
      (item.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const isExpandedModal = activePanel === 'meta-ads' && adsExpanded;
  useOverlay(`agent-discovery-drawer-${activePanel}`, 'drawer', !isExpandedModal);

  const containerClass = isExpandedModal
    ? `fixed inset-6 ${LAYER_CLASS.MODAL_DIALOG} rounded-2xl border shadow-2xl flex flex-col`
    : `fixed inset-y-14 right-0 ${LAYER_CLASS.SIDE_DRAWER} sm:static sm:inset-auto sm:h-full w-[min(92vw,376px)] shrink-0 border-l flex flex-col`;

  const panelBody = (
    <div
      data-testid={`agent-discovery-panel-${activePanel}`}
      className={`${containerClass} ${
        isLight
          ? 'bg-white border-slate-200 text-slate-900'
          : 'bg-[#0B1115] border-[#1E2C36] text-slate-100'
      }`}
    >
      {/* Header */}
      <div
        className={`flex items-center justify-between px-4 py-3 border-b ${
          activePanel === 'meta-ads' && adsExpanded ? 'rounded-t-2xl ' : ''
        }${isLight ? 'border-slate-200 bg-slate-50/80' : 'border-[#1B2832] bg-[#0F171D]'}`}
      >
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-violet-400 flex items-center gap-1.5">
            {activePanel === 'discover' && (
              <>
                <Flame size={14} />{' '}{tUi('board:discoveryPanels.findSaveTopCreatorsD')}{' '}</>
            )}
            {activePanel === 'vault' && (
              <>
                <Archive size={14} />{' '}{tUi('board:discoveryPanels.crossBoardVaultDrawerV')}{' '}</>
            )}
            {activePanel === 'meta-ads' && (
              <>
                <Megaphone size={14} />{' '}{tUi('board:discoveryPanels.searchOurAdsLibraryAds')}{' '}</>
            )}
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {activePanel === 'discover' && tUi('board:auto.youtubeInstagramTiktokLinkedinOnly')}
            {activePanel === 'vault' && tUi('board:auto.k1ClickDropSavedHooks')}
            {activePanel === 'meta-ads' && tUi('board:auto.breakDownSaveWinningFacebook')}
          </p>
        </div>

        <div className="flex items-center gap-1">
          {activePanel === 'meta-ads' && (
            <button
              type="button"
              onClick={() => setAdsExpanded((e) => !e)}
              title={adsExpanded ? tUi('board:auto.dockSidePanel') : tUi('board:auto.openAsModal')}
              aria-label={tUi('board:discoveryPanels.toggleModalSize')}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800/30 cursor-pointer"
            >
              {adsExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={tUi('board:discoveryPanels.closeRightDockDrawer')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800/30 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Body */}
      {activePanel === 'discover' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className={`p-3 border-b space-y-2.5 ${isLight ? 'border-slate-200' : 'border-[#1B2832]'}`}>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', 'All'],
                  ['youtube', 'YouTube'],
                  ['instagram', 'Instagram'],
                  ['tiktok', 'TikTok'],
                  ['linkedin', 'LinkedIn'],
                ] as const
              ).map(([pid, label]) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    setDiscPlatform(pid);
                    void runCreatorSearch(pid, discSort, discMinViews);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    discPlatform === pid
                      ? 'border-violet-400 bg-violet-500/15 text-violet-400'
                      : isLight
                        ? 'border-slate-200 text-slate-600'
                        : 'border-[#1F2E38] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  type="text"
                  data-testid="discover-creators-input"
                  value={discQuery}
                  onChange={(e) => setDiscQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void runCreatorSearch();
                  }}
                  placeholder={tUi('board:discoveryPanels.searchCreatorHandleTopicOrNiche')}
                  className={`w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs focus:outline-none ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-900'
                      : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                  }`}
                />
              </div>
              <button
                type="button"
                data-testid="discover-creators-search-btn"
                onClick={() => void runCreatorSearch()}
                className="px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-xs font-bold shrink-0 cursor-pointer"
              >
                {discLoading ? '...' : tUi('board:auto.search')}
              </button>
            </div>

            {/* Min Views Filter Pills */}
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="text-slate-400 font-semibold uppercase">{tUi('board:discoveryPanels.minViews')}</span>
              <div className="flex items-center gap-1">
                {(['all', '100K+', '500K+', '1M+'] as const).map((mv) => (
                  <button
                    key={mv}
                    type="button"
                    onClick={() => {
                      setDiscMinViews(mv);
                      void runCreatorSearch(discPlatform, discSort, mv);
                    }}
                    className={`px-2 py-0.5 rounded border cursor-pointer ${
                      discMinViews === mv
                        ? 'border-violet-400/60 bg-violet-500/15 text-violet-300 font-semibold'
                        : isLight
                          ? 'border-slate-200 text-slate-600'
                          : 'border-[#1E2C36] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mv === 'all' ? tUi('board:auto.allViews') : mv}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1">
                {(['outliers', 'relevant', 'latest'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setDiscSort(s);
                      void runCreatorSearch(discPlatform, s, discMinViews);
                    }}
                    className={`px-2 py-0.5 rounded capitalize cursor-pointer ${
                      discSort === s
                        ? 'bg-cyan-500/20 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {onSaveToVault && (
                  <button
                    type="button"
                    data-testid="discover-save-all-vault-btn"
                    onClick={() => creators.slice(0, 4).forEach((c) => handleSaveCreatorToVault(c))}
                    className="text-[11px] font-bold text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <BookmarkPlus size={11} />{' '}{tUi('board:discoveryPanels.saveTop4')}{' '}</button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    creators.slice(0, 4).forEach((c) =>
                      onDropTopPost({
                        title: c.topPostTitle,
                        content: `${c.hookFormula}\n\nCreator: ${c.handle} (${c.outlierMultiplier})`,
                        platform: c.platform,
                        sourceUrl: c.sourceUrl,
                      })
                    );
                  }}
                  className="text-[11px] font-bold text-violet-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={11} />{' '}{tUi('board:discoveryPanels.boardTop4')}{' '}</button>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {creators.length === 0 && !discLoading ? (
              <div
                className={`rounded-xl border border-dashed p-5 text-center space-y-2 ${
                  isLight ? 'border-slate-300 bg-slate-50 text-slate-600' : 'border-[#1E2E37] bg-[#0B1217] text-slate-400'
                }`}
              >
                <Search size={18} className="mx-auto text-violet-400" />
                <div className="text-xs font-semibold text-slate-200">
                  {hasSearchedCreators && discQuery.trim()
                    ? tUi('board:auto.noVerifiedPlatformResults', {
                        v1:
                          discPlatform === 'all'
                            ? 'YouTube, Instagram, TikTok, LinkedIn'
                            : discPlatform.charAt(0).toUpperCase() + discPlatform.slice(1),
                        v2: discQuery.trim(),
                      })
                    : tUi('board:auto.searchLiveCreatorsInYour')}
                </div>
                <p className="text-[11px] leading-relaxed">
                  {hasSearchedCreators && discQuery.trim()
                    ? tUi('board:auto.onlyVerifiedYoutubeInstagramTiktok')
                    : tUi('board:auto.enterACreatorHandleName')}
                </p>
              </div>
            ) : null}
            {creators.map((c) => {
              const isSaved = Boolean(savedIds[c.id]);
              return (
                <div
                  key={c.id}
                  data-testid={`discover-creator-card-${c.id}`}
                  className={`rounded-xl border p-3 space-y-2 ${
                    isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1C2A33] bg-[#0F171D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate flex items-center gap-1.5">
                        <span>{c.displayName}</span>
                        {c.sourceUrl && (
                          <a
                            href={c.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={tUi('board:discoveryPanels.openCreatorPostLink')}
                            className="text-slate-400 hover:text-violet-400"
                          >
                            <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {c.handle} · {c.platform.toUpperCase()} · {c.followersLabel} · {c.topPostViews}
                      </div>
                    </div>
                    <span className="text-[11px] font-bold text-emerald-400 tabular-nums shrink-0">
                      {c.outlierMultiplier}
                    </span>
                  </div>
                  <p className={`text-xs font-medium leading-snug ${isLight ? 'text-slate-800' : 'text-slate-200'}`}>
                    {c.topPostTitle}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{c.hookFormula}</p>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {onSaveToVault && (
                      <button
                        type="button"
                        data-testid={`discover-save-vault-${c.id}`}
                        onClick={() => handleSaveCreatorToVault(c)}
                        className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isSaved
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                            : isLight
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        }`}
                      >
                        {isSaved ? <Check size={12} /> : <BookmarkPlus size={12} />}
                        <span>{isSaved ? tUi('board:copilotDrawer.saved') : tUi('board:chatNode.saveToVault')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onDropCreatorProfile(
                          buildProfilePayload(c),
                          `${c.displayName} (${c.handle})`,
                          c.sourceUrl
                        )
                      }
                      className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        isLight
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                          : 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                      }`}
                    >
                      <UserPlus size={12} />{' '}{tUi('board:discoveryPanels.creatorCard')}{' '}</button>
                    <button
                      type="button"
                      onClick={() =>
                        onDropTopPost({
                          title: c.topPostTitle,
                          content: `${c.hookFormula}\n\n${c.topPostViews} (${c.outlierMultiplier})`,
                          platform: c.platform,
                          sourceUrl: c.sourceUrl,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-[11px] font-bold cursor-pointer"
                    >{tUi('board:discoveryPanels.post')}{' '}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activePanel === 'vault' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className={`p-3 border-b ${isLight ? 'border-slate-200' : 'border-[#1B2832]'}`}>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
              <input
                type="text"
                value={vaultQuery}
                onChange={(e) => setVaultQuery(e.target.value)}
                placeholder={tUi('board:discoveryPanels.searchSavedHooksVideosGroups')}
                className={`w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs focus:outline-none ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-900'
                    : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                }`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {filteredVault.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-6">{tUi('board:discoveryPanels.noMatchingVaultItemsYetSelect')}{' '}</div>
            ) : (
              filteredVault.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3 space-y-1.5 ${
                    isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1C2A33] bg-[#0F171D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
                      {item.kind} · {item.platform}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDropVaultItem(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-[11px] font-bold cursor-pointer"
                    >
                      <Plus size={11} />{' '}{tUi('board:discoveryPanels.dropOnBoard')}{' '}</button>
                  </div>
                  <div className="text-xs font-bold">{item.title}</div>
                  <p className="text-[11px] text-slate-400 line-clamp-3">{item.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activePanel === 'meta-ads' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className={`p-3 border-b space-y-2 ${isLight ? 'border-slate-200' : 'border-[#1B2832]'}`}>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAdSearchMode('keyword')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  adSearchMode === 'keyword'
                    ? 'border-violet-400 bg-violet-500/15 text-violet-400'
                    : isLight
                      ? 'border-slate-200 text-slate-600'
                      : 'border-[#1F2E38] text-slate-400'
                }`}
              >{tUi('board:discoveryPanels.keywordBrand')}{' '}</button>
              <button
                type="button"
                onClick={() => setAdSearchMode('facebook-page')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  adSearchMode === 'facebook-page'
                    ? 'border-violet-400 bg-violet-500/15 text-violet-400'
                    : isLight
                      ? 'border-slate-200 text-slate-600'
                      : 'border-[#1F2E38] text-slate-400'
                }`}
              >{tUi('board:discoveryPanels.facebookPageUrl')}{' '}</button>
            </div>

            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={adQuery}
                  onChange={(e) => setAdQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void runMetaAdsSearch();
                  }}
                  placeholder={
                    adSearchMode === 'facebook-page'
                      ? tUi('board:auto.pasteFacebookPageUrlOr')
                      : tUi('board:auto.searchAdsByKeywordOr')
                  }
                  className={`w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs focus:outline-none ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-900'
                      : 'bg-[#070B0E] border-[#22323D] text-slate-100'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={() => void runMetaAdsSearch()}
                className="px-3 py-1.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-xs font-bold shrink-0 cursor-pointer"
              >
                {adsLoading ? '...' : tUi('board:auto.search')}
              </button>
            </div>
          </div>

          <div
            className={`flex-1 overflow-y-auto p-3 ${
              adsExpanded ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 content-start' : 'space-y-2.5'
            }`}
          >
            {ads.map((ad) => {
              const isSaved = Boolean(savedIds[ad.id]);
              return (
                <div
                  key={ad.id}
                  className={`rounded-xl border p-3.5 space-y-2 ${
                    isLight ? 'border-slate-200 bg-slate-50/70' : 'border-[#1C2A33] bg-[#0F171D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-violet-400">
                      {ad.brandName} · {ad.format}
                    </span>
                    <span className="text-slate-400 tabular-nums">{ad.activeDays}{tUi('board:discoveryPanels.dActive')}</span>
                  </div>
                  <div className="text-xs font-bold leading-snug">{ad.headline}</div>
                  <p className={`text-[11px] leading-relaxed ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                    {ad.primaryText}
                  </p>
                  <div className="text-[11px] text-cyan-400">{tUi('board:discoveryPanels.hook')}{' '}{ad.hookAngle}</div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-400 truncate">{tUi('board:discoveryPanels.cta')}{' '}{ad.ctaLabel}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onSaveToVault && (
                        <button
                          type="button"
                          onClick={() => handleSaveAdToVault(ad)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            isSaved
                              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                          }`}
                        >
                          {isSaved ? <Check size={11} /> : <BookmarkPlus size={11} />}
                          <span>{isSaved ? tUi('board:copilotDrawer.saved') : tUi('board:copilotDrawer.save')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDropMetaAd(ad)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-slate-950 text-[11px] font-bold cursor-pointer"
                      >
                        <Plus size={11} />{' '}{tUi('board:discoveryPanels.board')}{' '}</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  if (isExpandedModal) {
    return (
      <OverlayPortal
        tier="MODAL_DIALOG"
        overlayId="agent-discovery-meta-ads-modal"
        onForceClose={() => setAdsExpanded(false)}
        lockScroll
      >
        {panelBody}
      </OverlayPortal>
    );
  }

  return panelBody;
};
