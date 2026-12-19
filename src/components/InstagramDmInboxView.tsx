import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  Film,
  Inbox,
  Layers,
  Link2,
  Loader2,
  MessageSquare,
  Pin,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Unlink,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  VAULT_HOOK_BANK,
  VAULT_HOOK_CATEGORIES,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  saveCustomVaultHooks,
  saveSavedVaultHookIds,
  type VaultHookCategory,
  type VaultHookItem,
} from '../data/vaultHookBank';
import { PRODUCTION_FORMAT_META } from '../utils/productionFormatUtils';
import { getProxiedImageUrl } from '../utils/mediaProxy';
import {
  PAIRING_STATUS_POLL_INTERVAL_MS,
  buildInstagramDmBaseUrl,
  buildInstagramPairingQrUrl,
  createInstagramPairingPoller,
  generateLocalQrSvgModel,
  isValidFourDigitPairingCode,
  isValidInstagramDmUrl,
  normalizeInstagramBotHandle,
} from '../utils/instagramPairingUtils';
import {
  buildReusableHooksAndIdeas,
  computeDmInboxSummaryMetrics,
  filterDmInboxItems,
  loadPinnedDmHookIds,
  makeCustomVaultHookRecord,
  savePinnedDmHookIds,
  type ReusableIdeaHookItem,
} from '../utils/dmInboxHooksModel';
import { DmHooksLibraryPanel } from './DmHooksLibraryPanel';
import { DmGrowthAutomationPanel } from './DmGrowthAutomationPanel';
import { OverlayPortal } from './OverlayPortal';
import type { ProductionFormat, ScriptBlueprint } from '../types/script';
import type { AiBoard } from '../types/aiBoard';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';

export interface DmConceptBeatItem {
  id: string;
  label: string;
  timing: string;
  visualDirection: string;
  audioOrDialogue: string;
  onScreenText?: string;
}

export interface DmTailoredConceptItem {
  id: string;
  title: string;
  productionFormat: ProductionFormat;
  hook: string;
  angleSummary: string;
  beats: DmConceptBeatItem[];
  combinedIngredients?: string[];
}

export interface DmVisualBreakdownItem {
  formatDetected: ProductionFormat;
  hookMechanic: string;
  pacingNotes: string;
  lightingAndFraming: string;
  whyItWorked: string;
}

export interface DmExtractedHookTemplateItem {
  template: string;
  category: VaultHookCategory;
  formats: ProductionFormat[];
  psychologyTag: string;
}

export interface DmLightingBreakdownItem {
  lightDirectionAndPracticals: string;
  contrastRatio: string;
  focalLengthAndDepth: string;
  colorPalette: string;
  soloReplicationGearCues: string;
}

export type DmCommandMode = 'default' | 'hook' | 'lighting' | 'board';

export interface DmInboxItem {
  id: string;
  user_id: string;
  igsid: string;
  mid: string;
  media_type: 'ig_reel' | 'ig_post' | 'video' | 'image';
  source_url: string | null;
  sender_note: string | null;
  command_mode?: DmCommandMode;
  status: 'processing' | 'ready' | 'failed';
  error_message: string | null;
  blueprint_summary_json: DmVisualBreakdownItem | null;
  tailored_concepts_json: DmTailoredConceptItem[];
  extracted_hook_template_json?: DmExtractedHookTemplateItem | null;
  adapted_hooks_json?: string[];
  lighting_breakdown_json?: DmLightingBreakdownItem | null;
  auto_board_json?: AiBoard | null;
  thumbnail_url?: string | null;
  bot_reply_preview: string | null;
  is_simulated: boolean;
  archived: boolean;
  created_at: string;
}

interface DmBotStatusResponse {
  botHandle: string;
  botDmUrl: string;
  isWebhookConfigured: boolean;
  isOutboundConfigured: boolean;
  pairingStoreMode?: 'supabase_service_role' | 'cloud_sql' | 'ram_fallback';
  paired: boolean;
  pairedAt: string | null;
  lastMessageAt: string | null;
  igUsernameHint: string | null;
  igsidMasked: string | null;
  activePairingCode: {
    code: string;
    expiresAt: number;
    ttlSeconds: number;
  } | null;
  inboxCounts: {
    total: number;
    ready: number;
    processing: number;
  };
  quota?: {
    allowed: boolean;
    usedToday: number;
    limit: number;
    bypassedForAdmin: boolean;
  };
  analyzedDmCount?: number;
  visualTasteDnaRules?: string[];
}

export interface InstagramDmInboxViewProps {
  userId: string;
  scripts?: ScriptBlueprint[];
  onSendConceptToBoard: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  onOpenConceptInStudio: (payload: {
    concept: DmTailoredConceptItem;
    sourceUrl: string | null;
    senderNote: string | null;
    whyItWorked: string;
  }) => void;
  onOpenAutoCreatedBoard?: (board: AiBoard) => void;
  onUpdateCreatorMemory?: (updated: CreatorMemoryStore) => void;
  onOpenSettingsIntegrations?: () => void;
  onNotify?: (message: string) => void;
}

type InboxFilterTab = 'all' | 'ready' | 'processing' | 'archived';
type DmWorkspaceTab = 'inbox' | 'hooks' | 'automation';

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getCommandModeBadgeLabel(mode?: DmCommandMode): string {
  switch (mode) {
    case 'hook':
      return 'Mode: Hook';
    case 'lighting':
      return 'Mode: Lighting';
    case 'board':
      return 'Mode: Auto-Board';
    default:
      return 'Mode: Standard';
  }
}

function createFallbackDmBotStatus(
  overrides?: Partial<DmBotStatusResponse>
): DmBotStatusResponse {
  const safeHandle = normalizeInstagramBotHandle(overrides?.botHandle);
  return {
    botHandle: safeHandle,
    botDmUrl: overrides?.botDmUrl || buildInstagramDmBaseUrl(safeHandle),
    isWebhookConfigured: Boolean(overrides?.isWebhookConfigured),
    isOutboundConfigured: Boolean(overrides?.isOutboundConfigured),
    paired: Boolean(overrides?.paired),
    pairedAt: overrides?.pairedAt ?? null,
    lastMessageAt: overrides?.lastMessageAt ?? null,
    igUsernameHint: overrides?.igUsernameHint ?? null,
    igsidMasked: overrides?.igsidMasked ?? null,
    activePairingCode: overrides?.activePairingCode ?? null,
    inboxCounts: overrides?.inboxCounts ?? {
      total: 0,
      ready: 0,
      processing: 0,
    },
    quota: overrides?.quota,
    analyzedDmCount: overrides?.analyzedDmCount ?? 0,
    visualTasteDnaRules: Array.isArray(overrides?.visualTasteDnaRules)
      ? overrides.visualTasteDnaRules
      : [],
  };
}

function buildSafeQrModel(url: string) {
  if (!url) return null;
  try {
    return generateLocalQrSvgModel(url);
  } catch {
    return null;
  }
}

export const InstagramDmInboxView: React.FC<InstagramDmInboxViewProps> = ({
  userId,
  scripts = [],
  onSendConceptToBoard,
  onOpenConceptInStudio,
  onOpenAutoCreatedBoard,
  onUpdateCreatorMemory,
  onOpenSettingsIntegrations,
  onNotify,
}) => {
  const [status, setStatus] = useState<DmBotStatusResponse | null>(null);
  const [items, setItems] = useState<DmInboxItem[]>([]);
  const [filter, setFilter] = useState<InboxFilterTab>('all');
  const [workspaceTab, setWorkspaceTab] = useState<DmWorkspaceTab>('inbox');
  const [dmSearchQuery, setDmSearchQuery] = useState('');
  const [dmModeFilter, setDmModeFilter] = useState<'all' | DmCommandMode>('all');
  const [pinnedHookIds, setPinnedHookIds] = useState<string[]>(() => loadPinnedDmHookIds(userId));
  const [customHooksList, setCustomHooksList] = useState<VaultHookItem[]>([]);
  const [savedVaultIdsList, setSavedVaultIdsList] = useState<string[]>([]);
  const [copiedAdaptedHookKey, setCopiedAdaptedHookKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const [showMobileQr, setShowMobileQr] = useState(false);
  const [isPollingPairing, setIsPollingPairing] = useState(false);
  const [checkingPairingNow, setCheckingPairingNow] = useState(false);
  const [expandedItemIds, setExpandedItemIds] = useState<Record<string, boolean>>({});
  const [expandedReplyIds, setExpandedReplyIds] = useState<Record<string, boolean>>({});
  const [refreshingThumbIds, setRefreshingThumbIds] = useState<Record<string, boolean>>({});
  const [brokenThumbIds, setBrokenThumbIds] = useState<Record<string, boolean>>({});
  const autoBackfilledIdsRef = useRef<Set<string>>(new Set());
  const [savedHookKeys, setSavedHookKeys] = useState<Record<string, boolean>>({});
  const [savedPatternIds, setSavedPatternIds] = useState<Record<string, boolean>>({});
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const isRealThumbnailUrl = useCallback((url: string | null | undefined): boolean => {
    const trimmed = typeof url === 'string' ? url.trim() : '';
    return Boolean(trimmed && !trimmed.startsWith('data:image/svg+xml'));
  }, []);

  // Visual Taste DNA state
  const [refreshingTasteDna, setRefreshingTasteDna] = useState(false);
  const [tasteDnaRules, setTasteDnaRules] = useState<string[]>([]);
  const [showTasteDnaDrawer, setShowTasteDnaDrawer] = useState(false);

  // Cross-Reel Synthesis state
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [isSynthesizingBrief, setIsSynthesizingBrief] = useState(false);
  const [synthesizedBriefModal, setSynthesizedBriefModal] = useState<{
    open: boolean;
    flagshipConcepts: DmTailoredConceptItem[];
    sourceItemIds: string[];
  }>({
    open: false,
    flagshipConcepts: [],
    sourceItemIds: [],
  });

  // Sync already-saved custom hook pattern IDs, vault bookmarks & pinned hooks from localStorage on mount
  useEffect(() => {
    const customHooks = loadCustomVaultHooks(userId);
    const savedIds = loadSavedVaultHookIds(userId);
    setCustomHooksList(customHooks);
    setSavedVaultIdsList(savedIds);
    setPinnedHookIds(loadPinnedDmHookIds(userId));
    const map: Record<string, boolean> = {};
    for (const h of customHooks) {
      if (h.id.startsWith('custom-igdm-pattern-')) {
        const itemId = h.id.replace('custom-igdm-pattern-', '');
        map[itemId] = true;
      }
    }
    setSavedPatternIds(map);
  }, [userId]);

  const handleCopyPlainText = useCallback(
    async (text: string, message = 'Copied to clipboard.') => {
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        }
        onNotify?.(message);
      } catch {
        onNotify?.(message);
      }
    },
    [onNotify]
  );

  const handleTogglePinHook = useCallback(
    (hookId: string) => {
      setPinnedHookIds((prev) => {
        const exists = prev.includes(hookId);
        const next = exists ? prev.filter((id) => id !== hookId) : [hookId, ...prev];
        savePinnedDmHookIds(userId, next);
        return next;
      });
    },
    [userId]
  );

  const handleSaveCustomHook = useCallback(
    (params: { text: string; category: VaultHookCategory; psychologyTag?: string }) => {
      const record = makeCustomVaultHookRecord(params);
      const currentCustom = loadCustomVaultHooks(userId);
      const currentSaved = loadSavedVaultHookIds(userId);
      const updatedCustom = [record, ...currentCustom];
      const updatedSaved = [record.id, ...currentSaved];
      saveCustomVaultHooks(userId, updatedCustom);
      saveSavedVaultHookIds(userId, updatedSaved);
      setCustomHooksList(updatedCustom);
      setSavedVaultIdsList(updatedSaved);
      onNotify?.('Saved hook to your Vault & DM Quick Library.');
    },
    [userId, onNotify]
  );

  const handleSaveReusableHookToVault = useCallback(
    (hook: ReusableIdeaHookItem) => {
      const currentCustom = loadCustomVaultHooks(userId);
      const currentSaved = loadSavedVaultHookIds(userId);
      if (currentCustom.some((h) => h.template.toLowerCase() === hook.text.toLowerCase())) {
        onNotify?.('Already saved in your Hook Bank.');
        return;
      }
      const record = makeCustomVaultHookRecord({
        text: hook.text,
        category: VAULT_HOOK_CATEGORIES.includes(hook.category as VaultHookCategory)
          ? (hook.category as VaultHookCategory)
          : 'Curiosity Gap & Open Loop',
        psychologyTag: hook.badgeText || hook.sourceLabel,
      });
      const updatedCustom = [record, ...currentCustom];
      const updatedSaved = [record.id, ...currentSaved];
      saveCustomVaultHooks(userId, updatedCustom);
      saveSavedVaultHookIds(userId, updatedSaved);
      setCustomHooksList(updatedCustom);
      setSavedVaultIdsList(updatedSaved);
      onNotify?.('Saved hook to your Vault Hook Bank.');
    },
    [userId, onNotify]
  );

  const fetchStatusAndInbox = useCallback(
    async (activeFilter: InboxFilterTab = filter, isSilent = false) => {
      if (!isSilent) setRefreshing(true);
      try {
        const bust = Date.now();
        const [statusRes, inboxRes] = await Promise.all([
          aiFetch(`/api/instagram/status?t=${bust}`, { cache: 'no-store' }).catch(() => null),
          aiFetch(`/api/instagram/inbox?filter=${encodeURIComponent(activeFilter)}&t=${bust}`, {
            cache: 'no-store',
          }).catch(() => null),
        ]);

        if (statusRes && statusRes.ok) {
          const rawStatus = (await statusRes.json().catch(() => null)) as
            | Partial<DmBotStatusResponse>
            | null;
          if (rawStatus && typeof rawStatus === 'object') {
            const statusData = createFallbackDmBotStatus(rawStatus);
            setStatus(statusData);
            if (Array.isArray(statusData.visualTasteDnaRules)) {
              setTasteDnaRules(statusData.visualTasteDnaRules);
            }
            if (statusData.activePairingCode && statusData.activePairingCode.code) {
              const rem = Math.max(
                0,
                Math.floor((statusData.activePairingCode.expiresAt - Date.now()) / 1000)
              );
              setCountdownSeconds(rem);
            } else {
              setCountdownSeconds(0);
            }
          } else {
            setStatus((prev) => prev ?? createFallbackDmBotStatus());
          }
        } else {
          setStatus((prev) => prev ?? createFallbackDmBotStatus());
        }

        if (inboxRes && inboxRes.ok) {
          const inboxData = (await inboxRes.json().catch(() => null)) as
            | { items?: DmInboxItem[] }
            | null;
          setItems(Array.isArray(inboxData?.items) ? inboxData.items : []);
        }
      } catch {
        setStatus((prev) => prev ?? createFallbackDmBotStatus());
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [filter]
  );

  useEffect(() => {
    void fetchStatusAndInbox(filter);
  }, [fetchStatusAndInbox, filter]);

  const handleRefreshThumbnail = useCallback(
    async (item: DmInboxItem, silent = false) => {
      if (!item.source_url) return;
      setRefreshingThumbIds((prev) => ({ ...prev, [item.id]: true }));
      try {
        const res = await aiFetch(
          `/api/instagram/inbox/${encodeURIComponent(item.id)}/refresh-thumbnail`,
          { method: 'POST' }
        );
        if (!res.ok) {
          if (!silent) {
            onNotifyRef.current?.('Could not refresh Reel thumbnail right now.');
          }
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          item?: DmInboxItem;
          refreshed?: boolean;
        } | null;
        if (data?.item) {
          setItems((prev) =>
            prev.map((row) =>
              row.id === item.id
                ? { ...row, thumbnail_url: data.item?.thumbnail_url ?? null }
                : row
            )
          );
          if (data.item.thumbnail_url && !data.item.thumbnail_url.startsWith('data:image/svg+xml')) {
            setBrokenThumbIds((prev) => {
              const next = { ...prev };
              delete next[item.id];
              return next;
            });
          }
        }
        if (!silent) {
          onNotifyRef.current?.(
            data?.refreshed
              ? 'Reel cover thumbnail updated.'
              : 'Original Reel cover unavailable — keeping clean placeholder.'
          );
        }
      } catch {
        if (!silent) {
          onNotifyRef.current?.('Could not refresh Reel thumbnail right now.');
        }
      } finally {
        setRefreshingThumbIds((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
      }
    },
    []
  );

  // Lazy-backfill real R2-mirrored cover thumbnails for legacy items missing a real cover image
  useEffect(() => {
    const candidates = items
      .filter(
        (it) =>
          Boolean(it.source_url) &&
          !it.is_simulated &&
          !isRealThumbnailUrl(it.thumbnail_url) &&
          !autoBackfilledIdsRef.current.has(it.id)
      )
      .slice(0, 6);
    if (candidates.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const candidate of candidates) {
        if (cancelled) break;
        autoBackfilledIdsRef.current.add(candidate.id);
        await handleRefreshThumbnail(candidate, true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items, isRealThumbnailUrl, handleRefreshThumbnail]);

  const allExpanded = useMemo(
    () => items.length > 0 && items.every((it) => Boolean(expandedItemIds[it.id])),
    [items, expandedItemIds]
  );

  const handleToggleExpandAll = useCallback(() => {
    if (items.length === 0) return;
    if (allExpanded) {
      setExpandedItemIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const it of items) {
        next[it.id] = true;
      }
      setExpandedItemIds(next);
    }
  }, [allExpanded, items]);

  const hasActiveCountdown = countdownSeconds > 0;
  useEffect(() => {
    if (!hasActiveCountdown) return;
    const timer = window.setInterval(() => {
      setCountdownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveCountdown]);

  // Automatic Live Pairing Detection (polls GET /api/instagram/status every 2500ms with cache: no-store + cache-buster while code is active)
  const activePairingCodeValue = status?.activePairingCode?.code ?? null;
  const activePairingExpiresAt = status?.activePairingCode?.expiresAt ?? 0;
  const isCurrentlyPaired = Boolean(status?.paired);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  useEffect(() => {
    if (
      isCurrentlyPaired ||
      !activePairingCodeValue ||
      !activePairingExpiresAt ||
      activePairingExpiresAt <= Date.now()
    ) {
      setIsPollingPairing(false);
      return;
    }

    setIsPollingPairing(true);
    let disposed = false;

    const poller = createInstagramPairingPoller<DmBotStatusResponse>({
      expiresAtMs: activePairingExpiresAt,
      intervalMs: PAIRING_STATUS_POLL_INTERVAL_MS,
      fetchStatus: async () => {
        const res = await aiFetch(`/api/instagram/status?t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return null;
        return (await res.json()) as DmBotStatusResponse;
      },
      onStatus: (nextStatus) => {
        if (disposed) return;
        setStatus(nextStatus);
        if (Array.isArray(nextStatus.visualTasteDnaRules)) {
          setTasteDnaRules(nextStatus.visualTasteDnaRules);
        }
        if (nextStatus.activePairingCode && !nextStatus.paired) {
          const rem = Math.max(
            0,
            Math.floor((nextStatus.activePairingCode.expiresAt - Date.now()) / 1000)
          );
          setCountdownSeconds(rem);
        }
      },
      onPaired: (pairedStatus) => {
        if (disposed) return;
        setIsPollingPairing(false);
        setShowMobileQr(false);
        setCountdownSeconds(0);
        setStatus(pairedStatus);
        const connectedHandle = normalizeInstagramBotHandle(pairedStatus.botHandle);
        onNotifyRef.current?.(
          `Instagram connected — share any public Reel to @${connectedHandle}`
        );
        // Immediately fetch DM Inbox so any initial items appear without manual refresh
        void aiFetch(
          `/api/instagram/inbox?filter=${encodeURIComponent(filterRef.current)}&t=${Date.now()}`,
          {
            cache: 'no-store',
          }
        )
          .then(async (inboxRes) => {
            if (!disposed && inboxRes.ok) {
              const inboxData = (await inboxRes.json()) as { items?: DmInboxItem[] };
              setItems(Array.isArray(inboxData.items) ? inboxData.items : []);
            }
          })
          .catch(() => {});
      },
      onExpired: () => {
        if (disposed) return;
        setIsPollingPairing(false);
        setCountdownSeconds(0);
      },
    });

    const handleBeforeUnload = () => {
      poller.stop();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      disposed = true;
      poller.stop();
      setIsPollingPairing(false);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [isCurrentlyPaired, activePairingCodeValue, activePairingExpiresAt]);

  const handleGeneratePairingCode = async () => {
    setGeneratingCode(true);
    try {
      const res = await aiFetch('/api/instagram/pairing-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await res.json().catch(() => null)) as {
        code?: string;
        expiresAt?: number;
        ttlSeconds?: number;
        botHandle?: string;
        botDmUrl?: string;
        storeMode?: 'supabase_service_role' | 'cloud_sql' | 'ram_fallback';
        error?: string;
      } | null;

      if (
        res.ok &&
        data &&
        typeof data.code === 'string' &&
        isValidFourDigitPairingCode(data.code)
      ) {
        const safeTtl =
          typeof data.ttlSeconds === 'number' && data.ttlSeconds > 0 ? data.ttlSeconds : 900;
        const safeExpiresAt =
          typeof data.expiresAt === 'number' && data.expiresAt > Date.now()
            ? data.expiresAt
            : Date.now() + safeTtl * 1000;
        const nextHandle = normalizeInstagramBotHandle(data.botHandle || status?.botHandle);
        const targetDmUrl = isValidInstagramDmUrl(data.botDmUrl)
          ? data.botDmUrl!.trim()
          : buildInstagramDmBaseUrl(nextHandle);
        setStatus((prev) => {
          const base = prev ?? createFallbackDmBotStatus();
          return {
            ...base,
            botHandle: nextHandle,
            botDmUrl: targetDmUrl,
            ...(data.storeMode ? { pairingStoreMode: data.storeMode } : {}),
            activePairingCode: {
              code: data.code!.trim(),
              expiresAt: safeExpiresAt,
              ttlSeconds: safeTtl,
            },
          };
        });
        setCountdownSeconds(safeTtl);
        onNotify?.(`Generated 4-digit pairing code ${data.code.trim()} (valid for 15 minutes).`);
      } else {
        onNotify?.(data?.error || 'Could not generate pairing code right now.');
      }
    } catch {
      onNotify?.('Could not generate pairing code right now.');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCheckPairingNow = useCallback(async () => {
    setCheckingPairingNow(true);
    try {
      const res = await aiFetch(`/api/instagram/status?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        onNotifyRef.current?.('Could not check Instagram link status right now.');
        return;
      }
      const nextStatus = (await res.json()) as DmBotStatusResponse;
      setStatus(nextStatus);
      if (Array.isArray(nextStatus.visualTasteDnaRules)) {
        setTasteDnaRules(nextStatus.visualTasteDnaRules);
      }
      if (nextStatus.paired) {
        setIsPollingPairing(false);
        setShowMobileQr(false);
        setCountdownSeconds(0);
        const connectedHandle = normalizeInstagramBotHandle(nextStatus.botHandle);
        onNotifyRef.current?.(
          `Instagram connected — share any public Reel to @${connectedHandle}`
        );
        void fetchStatusAndInbox(filterRef.current, true);
      } else if (nextStatus.pairingStoreMode === 'ram_fallback') {
        onNotifyRef.current?.(
          'No link detected yet. Shared DM storage is not connected on this server — check Settings -> Instagram DM Bot.'
        );
      } else if (!nextStatus.activePairingCode) {
        setCountdownSeconds(0);
        onNotifyRef.current?.('That pairing code is no longer active. Click Generate Code for a fresh 4-digit code.');
      } else {
        onNotifyRef.current?.(
          `Still waiting for DM to @${normalizeInstagramBotHandle(nextStatus.botHandle)}. Verify the message was sent to the right handle.`
        );
      }
    } catch {
      onNotifyRef.current?.('Could not check Instagram link status right now.');
    } finally {
      setCheckingPairingNow(false);
    }
  }, [fetchStatusAndInbox]);

  const handleCopyPairingCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      onNotify?.(`Copied ${code} to clipboard.`);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleDisconnectInstagram = async () => {
    setUnlinking(true);
    try {
      const res = await aiFetch('/api/instagram/link', {
        method: 'DELETE',
      });
      if (res.ok) {
        await fetchStatusAndInbox(filter);
        onNotify?.('Disconnected Instagram DM link.');
      }
    } catch {
      onNotify?.('Could not unlink Instagram account.');
    } finally {
      setUnlinking(false);
    }
  };

  const handleToggleArchive = async (item: DmInboxItem) => {
    try {
      const res = await aiFetch(`/api/instagram/inbox/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: !item.archived }),
      });
      if (res.ok) {
        await fetchStatusAndInbox(filter, true);
        onNotify?.(item.archived ? 'Restored item to DM Inbox.' : 'Archived DM Inbox item.');
      }
    } catch {
      onNotify?.('Unable to update inbox item.');
    }
  };

  const handleDeleteItem = async (item: DmInboxItem) => {
    try {
      const res = await aiFetch(`/api/instagram/inbox/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
        setSelectedItemIds((prev) => prev.filter((id) => id !== item.id));
        onNotify?.('Deleted DM Inbox item.');
      }
    } catch {
      onNotify?.('Unable to delete inbox item.');
    }
  };

  const handleSaveHookToVault = (concept: DmTailoredConceptItem) => {
    const customHooks = loadCustomVaultHooks(userId);
    const savedIds = loadSavedVaultHookIds(userId);

    const newHookId = `custom-igdm-${concept.id}`;
    const alreadyExists = customHooks.some(
      (h) => h.id === newHookId || h.template.toLowerCase() === concept.hook.toLowerCase()
    );

    if (!alreadyExists) {
      const newHook: VaultHookItem = {
        id: newHookId,
        category:
          concept.productionFormat === 'cinematic_visual'
            ? 'Cinematic, Visual & Silent Pattern Interrupts'
            : 'Proof-First & Instant Visual Payoff',
        template: concept.hook,
        formats: [concept.productionFormat],
        psychologyTag: 'Instagram DM Inbox',
        isCustom: true,
        createdAt: new Date().toISOString(),
      };
      const updatedCustom = [newHook, ...customHooks];
      saveCustomVaultHooks(userId, updatedCustom);
      if (!savedIds.includes(newHookId)) {
        saveSavedVaultHookIds(userId, [newHookId, ...savedIds]);
      }
    }

    setSavedHookKeys((prev) => ({ ...prev, [concept.id]: true }));
    onNotify?.('Saved hook to your Vault Hook Bank.');
  };

  const handleSaveExtractedPatternToHookBank = (item: DmInboxItem) => {
    const pattern = item.extracted_hook_template_json;
    if (!pattern) return;

    const customHooks = loadCustomVaultHooks(userId);
    const savedIds = loadSavedVaultHookIds(userId);
    const patternId = `custom-igdm-pattern-${item.id}`;
    const normalizedTemplate = pattern.template.trim();

    const alreadyExists = customHooks.some(
      (h) =>
        h.id === patternId ||
        h.template.trim().toLowerCase() === normalizedTemplate.toLowerCase()
    );

    if (!alreadyExists) {
      const validCat = (VAULT_HOOK_CATEGORIES as readonly string[]).includes(pattern.category)
        ? pattern.category
        : 'Cinematic, Visual & Silent Pattern Interrupts';

      const newHook: VaultHookItem = {
        id: patternId,
        category: validCat,
        template: normalizedTemplate,
        formats:
          Array.isArray(pattern.formats) && pattern.formats.length > 0
            ? pattern.formats
            : ['cinematic_visual'],
        psychologyTag: pattern.psychologyTag || 'Instagram DM Pattern',
        isCustom: true,
        createdAt: new Date().toISOString(),
      };
      const updatedCustom = [newHook, ...customHooks];
      saveCustomVaultHooks(userId, updatedCustom);
      if (!savedIds.includes(patternId)) {
        saveSavedVaultHookIds(userId, [patternId, ...savedIds]);
      }
    }

    setSavedPatternIds((prev) => ({ ...prev, [item.id]: true }));
    onNotify?.('Saved [BRACKETED] structural pattern to your 210+ Vault Hook Bank.');
  };

  const handleRefreshVisualTasteDna = async () => {
    setRefreshingTasteDna(true);
    try {
      const res = await aiFetch('/api/instagram/taste-dna/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          distilledRules?: string[];
          updatedMemory?: CreatorMemoryStore;
        };
        if (Array.isArray(data.distilledRules)) {
          setTasteDnaRules(data.distilledRules);
          setShowTasteDnaDrawer(true);
        }
        if (data.updatedMemory && onUpdateCreatorMemory) {
          onUpdateCreatorMemory(data.updatedMemory);
        }
        onNotify?.('Refreshed Visual Taste DNA rules in Creator Memory.');
      } else {
        onNotify?.('Unable to refresh Visual Taste DNA right now.');
      }
    } catch {
      onNotify?.('Unable to refresh Visual Taste DNA right now.');
    } finally {
      setRefreshingTasteDna(false);
    }
  };

  const handleToggleSelectItem = (itemId: string) => {
    setSelectedItemIds((prev) => {
      if (prev.includes(itemId)) {
        return prev.filter((id) => id !== itemId);
      }
      if (prev.length >= 10) {
        onNotify?.('Select up to 10 DM items for Cross-Reel Synthesis.');
        return prev;
      }
      return [...prev, itemId];
    });
  };

  const readyItems = items.filter((item) => item.status === 'ready');
  const canSynthesizeBrief =
    (status?.inboxCounts?.ready ?? readyItems.length) >= 2 || readyItems.length >= 2;

  const handleSynthesizeRecentDms = async () => {
    if (!canSynthesizeBrief) {
      onNotify?.('Need at least 2 ready DM Inbox items to synthesize a Shoot Brief.');
      return;
    }
    setIsSynthesizingBrief(true);
    try {
      const payload =
        selectedItemIds.length >= 2
          ? { itemIds: selectedItemIds.slice(0, 10) }
          : { maxItems: 5 };

      const res = await aiFetch('/api/instagram/synthesize-brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        flagshipConcepts?: DmTailoredConceptItem[];
        sourceItemIds?: string[];
        error?: string;
      };

      if (!res.ok || !Array.isArray(data.flagshipConcepts)) {
        onNotify?.(data.error || 'Could not synthesize Cross-Reel Shoot Brief.');
        return;
      }

      setSynthesizedBriefModal({
        open: true,
        flagshipConcepts: data.flagshipConcepts,
        sourceItemIds: Array.isArray(data.sourceItemIds) ? data.sourceItemIds : [],
      });
    } catch {
      onNotify?.('Could not synthesize Cross-Reel Shoot Brief.');
    } finally {
      setIsSynthesizingBrief(false);
    }
  };

  const botHandle = normalizeInstagramBotHandle(status?.botHandle);
  const botDmUrl = isValidInstagramDmUrl(status?.botDmUrl)
    ? status!.botDmUrl.trim()
    : buildInstagramDmBaseUrl(botHandle);
  const activeCode =
    status?.activePairingCode &&
    countdownSeconds > 0 &&
    isValidFourDigitPairingCode(status.activePairingCode.code)
      ? status.activePairingCode.code.trim()
      : null;
  // Strictly build the QR model ONLY when a valid active 4-digit code AND valid https://ig.me/m/<handle> URL exist
  const pairingQrUrl = useMemo(() => {
    if (!activeCode) return null;
    const candidate = isValidInstagramDmUrl(status?.botDmUrl)
      ? status!.botDmUrl.trim()
      : buildInstagramPairingQrUrl(botHandle);
    return isValidInstagramDmUrl(candidate) ? candidate : null;
  }, [activeCode, status?.botDmUrl, botHandle]);
  const pairingQrModel = useMemo(
    () => (pairingQrUrl ? buildSafeQrModel(pairingQrUrl) : null),
    [pairingQrUrl]
  );

  const savedVaultHookItems = useMemo(() => {
    const savedSet = new Set(savedVaultIdsList);
    return VAULT_HOOK_BANK.filter((h) => savedSet.has(h.id));
  }, [savedVaultIdsList]);

  const savedVaultTextsLower = useMemo(() => {
    const set = new Set<string>();
    for (const h of customHooksList) set.add(h.template.toLowerCase());
    for (const h of savedVaultHookItems) set.add(h.template.toLowerCase());
    return set;
  }, [customHooksList, savedVaultHookItems]);

  const reusableHooks = useMemo(
    () =>
      buildReusableHooksAndIdeas({
        dmItems: items,
        scripts,
        savedVaultHooks: savedVaultHookItems,
        customVaultHooks: customHooksList,
      }),
    [items, scripts, savedVaultHookItems, customHooksList]
  );

  const summaryMetrics = useMemo(
    () =>
      computeDmInboxSummaryMetrics({
        dmItems: items,
        reusableHooks,
        pinnedIds: pinnedHookIds,
      }),
    [items, reusableHooks, pinnedHookIds]
  );

  const visibleDmItems = useMemo(
    () =>
      filterDmInboxItems(items, {
        query: dmSearchQuery,
        modeFilter: dmModeFilter,
      }),
    [items, dmSearchQuery, dmModeFilter]
  );

  return (
    <div className="space-y-5 overflow-x-hidden" data-testid="instagram-dm-inbox-view">
      {/* Top Connection Bar */}
      <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-4 sm:p-6">
        <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4 min-w-0">
          <div className="space-y-1.5 min-w-[260px] flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D6A662]">
                Send to @{botHandle}
              </span>
              {status?.paired ? (
                <span
                  data-testid="ig-dm-paired-badge"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.1] text-[11px] font-medium text-zinc-200"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D6A662]" />
                  Connected · Ready for shared Reels
                  {status.igUsernameHint ? ` (@${status.igUsernameHint})` : ''}
                </span>
              ) : (
                <span
                  data-testid="ig-dm-unpaired-badge"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-white/[0.03] border border-white/[0.08] text-[11px] text-zinc-400"
                >
                  Not paired yet
                </span>
              )}

              {status?.quota && (
                <span
                  data-testid="ig-dm-quota-pill"
                  className="px-2.5 py-0.5 rounded-md bg-white/[0.03] border border-white/[0.08] text-[11px] font-mono text-zinc-400"
                >
                  Daily Quota: {status.quota.usedToday}/{status.quota.limit} Reels
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-semibold text-zinc-100 tracking-tight">
              Instagram DM Inbox
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-2xl">
              DM any public Instagram Reel to{' '}
              <span className="text-zinc-200 font-medium">@{botHandle}</span> and it shows up here
              ready to save, analyze, or turn into a script. Add a quick note like{' '}
              <span className="font-mono text-zinc-300">hook</span>,{' '}
              <span className="font-mono text-zinc-300">lighting</span>, or{' '}
              <span className="font-mono text-zinc-300">board</span> if you want a specific focus.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 xl:max-w-[54%] xl:justify-end">
            {/* Cross-Reel Synthesis Button (Part 3) */}
            <button
              type="button"
              onClick={handleSynthesizeRecentDms}
              disabled={!canSynthesizeBrief || isSynthesizingBrief}
              data-testid="ig-dm-synthesize-brief-btn"
              title={
                canSynthesizeBrief
                  ? selectedItemIds.length >= 2
                    ? `Synthesize ${selectedItemIds.length} selected DM Reels into 2 original Flagship Shoot Concepts`
                    : 'Synthesize last 5 ready DM Reels into 2 original Flagship Shoot Concepts'
                  : 'Requires at least 2 ready DM Inbox items'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSynthesizingBrief ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Layers className="w-3.5 h-3.5" />
              )}
              {selectedItemIds.length >= 2
                ? `Synthesize Selected (${selectedItemIds.length})`
                : 'Synthesize Recent DMs'}
            </button>

            {/* Refresh Visual Taste DNA Button (Part 2) */}
            <button
              type="button"
              onClick={handleRefreshVisualTasteDna}
              disabled={refreshingTasteDna}
              data-testid="ig-dm-refresh-taste-dna-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              {refreshingTasteDna ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D6A662]" />
              ) : (
                <Wand2 className="w-3.5 h-3.5 text-[#D6A662]" />
              )}
              Refresh Visual Taste DNA
            </button>

            {!status?.paired ? (
              <button
                type="button"
                onClick={handleGeneratePairingCode}
                disabled={generatingCode}
                data-testid="ig-dm-generate-code-btn"
                className={`${activeCode ? 'inline-flex' : 'hidden sm:inline-flex'} items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-zinc-100 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50`}
              >
                {generatingCode ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D6A662]" />
                ) : (
                  <Link2 className="w-3.5 h-3.5 text-[#D6A662]" />
                )}
                {activeCode ? 'Regenerate Code' : 'Generate Code'}
              </button>
            ) : (
              <>
                <a
                  href={botDmUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors"
                >
                  Open @{botHandle} DM
                  <ExternalLink className="w-3.5 h-3.5 text-zinc-400" />
                </a>
                <button
                  type="button"
                  onClick={handleDisconnectInstagram}
                  disabled={unlinking}
                  data-testid="ig-dm-disconnect-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => fetchStatusAndInbox(filter)}
              disabled={refreshing}
              data-testid="ig-dm-refresh-btn"
              title="Refresh DM Inbox"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-zinc-300 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-[#D6A662]' : ''}`} />
            </button>
          </div>
        </div>

        {/* Distilled Visual Taste DNA Strip */}
        {tasteDnaRules.length > 0 && (
          <div
            data-testid="ig-dm-visual-taste-dna-strip"
            className="mt-4 pt-4 border-t border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowTasteDnaDrawer((prev) => !prev)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#D6A662] hover:underline cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Visual Taste DNA ({tasteDnaRules.length} Distilled Creator Memory Rules · Workspace
                Only)
                {showTasteDnaDrawer ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              <span className="text-[11px] text-zinc-500">
                Auto-distills every 5th DM Reel · Excluded in Discovery Mode
              </span>
            </div>

            {showTasteDnaDrawer && (
              <div className="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-2">
                {tasteDnaRules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-zinc-200 flex items-start gap-2"
                  >
                    <span className="font-mono text-[10px] text-[#D6A662] mt-0.5">
                      0{idx + 1}
                    </span>
                    <span>{rule}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Active 4-Digit Pairing Code Card OR Clean Intro Card (QR & Waiting state hidden until Generate Code is clicked) */}
        {!status?.paired && activeCode && pairingQrUrl && pairingQrModel ? (
          <div
            data-testid="ig-dm-pairing-code-card"
            className="mt-5 pt-5 border-t border-white/[0.08]"
          >
            <div className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center gap-5">
              {/* Mobile-first primary 1-tap action (< 768px) */}
              <div className="flex flex-col gap-3 md:hidden">
                <div className="flex items-center justify-between gap-2">
                  <span
                    data-testid="ig-dm-mobile-active-code"
                    className="font-mono text-xl font-bold tracking-[0.22em] text-[#D6A662] tabular-nums"
                  >
                    {activeCode}
                  </span>
                  <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    Expires in{' '}
                    <span className="text-zinc-200 font-semibold">
                      {formatCountdown(countdownSeconds)}
                    </span>
                  </span>
                </div>

                <p className="text-xs text-zinc-300">
                  Scan to open DM with{' '}
                  <span className="text-zinc-100 font-medium">@{botHandle}</span> and send{' '}
                  <span className="font-mono font-semibold text-[#D6A662]">{activeCode}</span>.
                </p>

                <a
                  href={pairingQrUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void handleCopyPairingCode(activeCode)}
                  data-testid="ig-dm-mobile-copy-open-btn"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D6A662] hover:bg-[#e0b370] text-[#0B0C0E] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Copy {activeCode} &amp; Open @{botHandle} DM &rarr;
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>

                <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                  <div className="inline-flex items-center gap-2">
                    <div
                      data-testid="ig-dm-mobile-waiting-indicator"
                      className="inline-flex items-center gap-2 text-xs text-zinc-400"
                    >
                      <span
                        className={`w-2 h-2 rounded-full bg-[#D6A662] ${
                          isPollingPairing ? 'animate-pulse' : ''
                        }`}
                      />
                      <span>Waiting for DM...</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckPairingNow()}
                      disabled={checkingPairingNow}
                      data-testid="ig-dm-mobile-check-now-btn"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {checkingPairingNow ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      Check now
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowMobileQr((prev) => !prev)}
                    data-testid="ig-dm-mobile-qr-toggle"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#D6A662]" />
                    {showMobileQr ? 'Hide QR code' : 'Show QR code'}
                  </button>
                </div>
                {status?.pairingStoreMode === 'ram_fallback' && (
                  <p className="text-[11px] text-amber-300/90 leading-snug">
                    Temporary storage mode: live webhook pairing requires shared database setup in Settings → Instagram DM Bot.
                  </p>
                )}
              </div>

              {/* Local SVG QR Code Matrix strictly for https://ig.me/m/<handle> */}
              <div
                data-testid="ig-dm-qr-container"
                className={`${
                  showMobileQr ? 'flex' : 'hidden'
                } md:flex flex-col items-center shrink-0 self-center md:self-auto`}
              >
                <div className="p-2.5 rounded-xl bg-[#121417] border border-white/[0.08]">
                  <div className="rounded-lg bg-white p-1.5">
                    <svg
                      role="img"
                      aria-label={`Scan to open DM with @${botHandle} and send ${activeCode}`}
                      data-testid="ig-dm-qr-svg"
                      data-encoded-url={pairingQrModel.encodedText}
                      viewBox={pairingQrModel.viewBox}
                      shapeRendering="crispEdges"
                      className="w-32 h-32 sm:w-36 sm:h-36 block"
                    >
                      <rect
                        width={pairingQrModel.totalSize}
                        height={pairingQrModel.totalSize}
                        fill="#FFFFFF"
                      />
                      <path d={pairingQrModel.svgPath} fill="#0B0C0E" />
                    </svg>
                  </div>
                </div>
                <span className="mt-2 text-[11px] text-zinc-500">
                  Scan to open @{botHandle} DM
                </span>
              </div>

              {/* Right Column: Copyable 4-Digit Code + Instructions + Live Detection Indicator */}
              <div className="flex-1 min-w-0 space-y-3.5">
                <div className="hidden md:flex items-center justify-between gap-3 flex-wrap">
                  <div className="inline-flex items-center gap-3 bg-[#121417] border border-white/[0.1] rounded-xl px-4 py-2">
                    <span
                      data-testid="ig-dm-active-code-text"
                      className="font-mono text-xl font-bold tracking-[0.22em] text-[#D6A662] tabular-nums"
                    >
                      {activeCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPairingCode(activeCode)}
                      data-testid="ig-dm-copy-code-btn"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#D6A662]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <a
                    href={pairingQrUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="ig-dm-open-ig-link"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-semibold text-zinc-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Open @{botHandle} DM &rarr;
                    <ExternalLink className="w-3.5 h-3.5 text-[#D6A662]" />
                  </a>
                </div>

                <p className="hidden md:block text-xs text-zinc-300">
                  Scan to open DM with{' '}
                  <span className="text-zinc-100 font-medium">@{botHandle}</span> and send{' '}
                  <span className="font-mono font-semibold text-[#D6A662]">{activeCode}</span>.
                </p>

                {/* 3 Ultra-Short Inline Micro-Steps */}
                <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs text-zinc-300">
                  <li className="flex items-start gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#D6A662] tabular-nums mt-0.5">
                      01.
                    </span>
                    <span className="leading-snug">
                      <strong className="text-zinc-100 font-medium">Scan QR on phone</strong>{' '}
                      <span className="text-zinc-400">
                        (opens @{botHandle} DM)
                      </span>
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#D6A662] tabular-nums mt-0.5">
                      02.
                    </span>
                    <span className="leading-snug">
                      <strong className="text-zinc-100 font-medium">
                        Send <span className="font-mono text-[#D6A662]">{activeCode}</span>
                      </strong>{' '}
                      <span className="text-zinc-400">as a DM message</span>
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#D6A662] tabular-nums mt-0.5">
                      03.
                    </span>
                    <span className="leading-snug">
                      <strong className="text-zinc-100 font-medium">Auto-connects live</strong>{' '}
                      <span className="text-zinc-400 font-mono tabular-nums">
                        · {formatCountdown(countdownSeconds)} left
                      </span>
                    </span>
                  </li>
                </ol>

                {/* Live Pairing Detection 1-Line Monochrome Indicator (Desktop) */}
                <div
                  data-testid="ig-dm-waiting-indicator"
                  className="hidden md:flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06] text-xs"
                >
                  <div className="inline-flex items-center gap-2.5 text-zinc-300">
                    <span
                      className={`w-2 h-2 rounded-full bg-[#D6A662] ${
                        isPollingPairing ? 'animate-pulse' : ''
                      }`}
                    />
                    <span>Waiting for DM...</span>
                    <button
                      type="button"
                      onClick={() => void handleCheckPairingNow()}
                      disabled={checkingPairingNow}
                      data-testid="ig-dm-check-now-btn"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {checkingPairingNow ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      Check now
                    </button>
                  </div>
                  <span className="text-[11px] text-zinc-500 font-mono tabular-nums">
                    Single-use 4-digit code · expires in {formatCountdown(countdownSeconds)}
                  </span>
                </div>
                {status?.pairingStoreMode === 'ram_fallback' && (
                  <p className="hidden md:block text-[11px] text-amber-300/90 leading-snug">
                    Temporary storage mode: live webhook pairing requires shared database setup in Settings → Instagram DM Bot.
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : !status?.paired ? (
          <div
            data-testid="ig-dm-pairing-onboarding-card"
            className="mt-3.5 pt-3.5 sm:mt-5 sm:pt-5 border-t border-white/[0.08]"
          >
            <div className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
              <div className="space-y-1 max-w-xl">
                <h3 className="text-sm font-semibold text-zinc-100">
                  Connect Your Instagram Account
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Click <strong className="text-zinc-200">Generate Code</strong> to get a one-time
                  4-digit pairing code and scannable QR code for{' '}
                  <span className="text-zinc-200 font-medium">@{botHandle}</span>. Send the 4-digit
                  code via Instagram DM and this page will connect automatically.
                </p>
              </div>

              <button
                type="button"
                onClick={handleGeneratePairingCode}
                disabled={generatingCode}
                data-testid="ig-dm-onboarding-generate-code-btn"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#D6A662] hover:bg-[#e0b370] text-[#0B0C0E] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                {generatingCode ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
                Generate Code
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* 4-Card Growth & Reusable Hooks KPI Strip */}
      <div
        data-testid="ig-dm-kpi-strip"
        className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
      >
        <button
          type="button"
          onClick={() => setWorkspaceTab('inbox')}
          className="text-left rounded-2xl bg-[#111419]/90 border border-white/[0.08] hover:border-[#E89D3C]/35 p-3.5 sm:p-4 space-y-1 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            <span>DM Reels Ready</span>
            <Inbox className="w-3.5 h-3.5 text-[#D6A662]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-zinc-100">
            {summaryMetrics.readyDmCount}
          </div>
          <p className="text-[11px] text-zinc-500">
            {summaryMetrics.processingDmCount > 0
              ? `${summaryMetrics.processingDmCount} analyzing now`
              : `${summaryMetrics.extractedPatternsCount} patterns extracted`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setWorkspaceTab('hooks')}
          className="text-left rounded-2xl bg-[#111419]/90 border border-white/[0.08] hover:border-[#E89D3C]/35 p-3.5 sm:p-4 space-y-1 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            <span>Reusable Hooks</span>
            <Sparkles className="w-3.5 h-3.5 text-[#E89D3C]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F5B153]">
            {summaryMetrics.reusableHooksCount}
          </div>
          <p className="text-[11px] text-zinc-500">Search &amp; reuse in 1 tap</p>
        </button>

        <button
          type="button"
          onClick={() => setWorkspaceTab('hooks')}
          className="text-left rounded-2xl bg-[#111419]/90 border border-white/[0.08] hover:border-emerald-400/35 p-3.5 sm:p-4 space-y-1 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            <span>Winning Ideas</span>
            <Bookmark className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-300">
            {summaryMetrics.winningHooksCount}
          </div>
          <p className="text-[11px] text-zinc-500">From proven Breakout posts</p>
        </button>

        <button
          type="button"
          onClick={() => setWorkspaceTab('automation')}
          className="text-left rounded-2xl bg-[#111419]/90 border border-white/[0.08] hover:border-[#7DE3ED]/35 p-3.5 sm:p-4 space-y-1 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            <span>Pinned &amp; Triggers</span>
            <Zap className="w-3.5 h-3.5 text-[#7DE3ED]" aria-hidden="true" />
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-zinc-100">
            {summaryMetrics.pinnedCount}
          </div>
          <p className="text-[11px] text-zinc-500">4 DM triggers · 4 reply scripts</p>
        </button>
      </div>

      {/* Unified DM Workspace Switcher */}
      <div
        data-testid="ig-dm-workspace-tabs"
        className="grid grid-cols-3 sm:flex sm:items-center gap-1.5"
      >
        <button
          type="button"
          data-testid="ig-dm-tab-inbox"
          onClick={() => setWorkspaceTab('inbox')}
          className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-4 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            workspaceTab === 'inbox'
              ? 'bg-[#E89D3C]/16 border-[#E89D3C]/45 text-[#F5B153]'
              : 'bg-[#111419] border-white/[0.08] text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Inbox className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">Reels</span>
          <span className="hidden sm:inline">DM Reels</span>
          <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[10px] font-mono">
            {summaryMetrics.totalDmItems}
          </span>
        </button>
        <button
          type="button"
          data-testid="ig-dm-tab-hooks"
          onClick={() => setWorkspaceTab('hooks')}
          className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-4 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            workspaceTab === 'hooks'
              ? 'bg-[#E89D3C]/16 border-[#E89D3C]/45 text-[#F5B153]'
              : 'bg-[#111419] border-white/[0.08] text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">Hooks</span>
          <span className="hidden sm:inline">Saved Hooks &amp; Ideas</span>
          <span className="px-1.5 py-0.2 rounded bg-white/[0.06] text-[10px] font-mono">
            {summaryMetrics.reusableHooksCount}
          </span>
        </button>
        <button
          type="button"
          data-testid="ig-dm-tab-automation"
          onClick={() => setWorkspaceTab('automation')}
          className={`inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2 sm:px-4 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            workspaceTab === 'automation'
              ? 'bg-[#E89D3C]/16 border-[#E89D3C]/45 text-[#F5B153]'
              : 'bg-[#111419] border-white/[0.08] text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">Growth</span>
          <span className="hidden sm:inline">Growth Commands</span>
        </button>
      </div>

      {workspaceTab === 'hooks' ? (
        <DmHooksLibraryPanel
          hooks={reusableHooks}
          pinnedIds={pinnedHookIds}
          onTogglePin={handleTogglePinHook}
          onCopyHook={(text, label) => void handleCopyPlainText(text, label)}
          onSaveCustomHook={handleSaveCustomHook}
          onSaveHookToVault={handleSaveReusableHookToVault}
          onSendConceptToBoard={onSendConceptToBoard}
          onOpenConceptInStudio={onOpenConceptInStudio}
          savedVaultTextsLower={savedVaultTextsLower}
        />
      ) : workspaceTab === 'automation' ? (
        <DmGrowthAutomationPanel
          botHandle={botHandle}
          botDmUrl={botDmUrl}
          isPaired={Boolean(status?.paired)}
          onCopyText={(text, msg) => void handleCopyPlainText(text, msg)}
          onOpenSettingsIntegrations={onOpenSettingsIntegrations}
        />
      ) : (
        <>
          {/* Filter & Instant Search Bar */}
          <div className="bg-[#111419]/80 border border-white/[0.08] rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="relative flex-1 min-w-0 lg:max-w-md">
                <Search
                  className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={dmSearchQuery}
                  onChange={(e) => setDmSearchQuery(e.target.value)}
                  placeholder="Search DM Reels, hooks, or notes..."
                  data-testid="ig-dm-search-input"
                  className="w-full min-h-[38px] pl-9 pr-8 rounded-xl bg-[#0B0C0E] border border-white/[0.1] focus:border-[#E89D3C] text-xs text-zinc-100 placeholder-zinc-500 outline-none"
                />
                {dmSearchQuery && (
                  <button
                    type="button"
                    aria-label="Clear DM search"
                    onClick={() => setDmSearchQuery('')}
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md text-zinc-400 hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1 bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-1 overflow-x-auto scrollbar-none max-w-full">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'ready', label: 'Ready' },
                      { id: 'processing', label: 'Processing' },
                      { id: 'archived', label: 'Archived' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      data-testid={`ig-dm-filter-${tab.id}`}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        filter === tab.id
                          ? 'bg-[#D6A662] text-[#0B0C0E]'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {selectedItemIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItemIds([])}
                    className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                  >
                    Clear selection ({selectedItemIds.length})
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-white/[0.06]">
              <div className="flex items-center gap-1.5 flex-wrap max-w-full">
                {(
                  [
                    { id: 'all', label: 'All Modes' },
                    { id: 'default', label: 'Standard' },
                    { id: 'hook', label: 'Hook' },
                    { id: 'lighting', label: 'Lighting' },
                    { id: 'board', label: 'Auto-Board' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`ig-dm-mode-filter-${m.id}`}
                    onClick={() => setDmModeFilter(m.id)}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      dmModeFilter === m.id
                        ? 'bg-white/[0.1] border-[#D6A662]/45 text-[#F5B153]'
                        : 'bg-[#0B0C0E] border-white/[0.07] text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {visibleDmItems.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleExpandAll}
                    data-testid="ig-dm-expand-collapse-all"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    {allExpanded ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-[#F59E0B]" />
                        Collapse All
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 text-[#F59E0B]" />
                        Expand All
                      </>
                    )}
                  </button>
                )}

                {onOpenSettingsIntegrations && (
                  <button
                    type="button"
                    onClick={onOpenSettingsIntegrations}
                    className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-4 cursor-pointer"
                  >
                    Webhook &amp; Simulator &rarr;
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Inbox Feed */}
          {loading ? (
            <div className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-[#D6A662]" />
              <p className="text-xs text-zinc-400">Loading your Instagram DM Inbox…</p>
            </div>
          ) : visibleDmItems.length === 0 ? (
            <div
              data-testid="ig-dm-empty-state"
              className="bg-[#111419]/90 border border-white/[0.08] rounded-2xl p-8 sm:p-10 flex flex-col items-center justify-center text-center max-w-2xl mx-auto space-y-3.5"
            >
              <div className="w-11 h-11 rounded-2xl bg-[#E89D3C]/12 border border-[#E89D3C]/30 flex items-center justify-center text-[#D6A662]">
                <Inbox className="w-5 h-5" />
              </div>
              <h3 className="text-base font-semibold text-zinc-100">
                {dmSearchQuery || dmModeFilter !== 'all'
                  ? 'No DM Reels match your search or mode filter'
                  : 'Forward any public Reel to turn it into scripts & hooks'}
              </h3>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-lg">
                {dmSearchQuery || dmModeFilter !== 'all'
                  ? 'Clear your filters to view all incoming Instagram DM Reels.'
                  : `Pair Instagram with a one-time 4-digit code and forward any Reel to @${botHandle}, or jump straight into your saved hooks and growth reply templates right now.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {dmSearchQuery || dmModeFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDmSearchQuery('');
                      setDmModeFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold cursor-pointer"
                  >
                    Reset Filters
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setWorkspaceTab('hooks')}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#E89D3C] hover:bg-[#F3AC4D] text-[#0B0E11] text-xs font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      Browse Saved Hooks ({summaryMetrics.reusableHooksCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setWorkspaceTab('automation')}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-zinc-100 text-xs font-semibold cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5 text-[#D6A662]" aria-hidden="true" />
                      Growth Commands
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleDmItems.map((item) => {
            const vb = item.blueprint_summary_json;
            const concepts = Array.isArray(item.tailored_concepts_json)
              ? item.tailored_concepts_json
              : [];
            const extractedPattern = item.extracted_hook_template_json;
            const adaptedHooks = Array.isArray(item.adapted_hooks_json)
              ? item.adapted_hooks_json
              : [];
            const lightingBreakdown = item.lighting_breakdown_json;
            const autoBoard = item.auto_board_json;
            const isExpanded = Boolean(expandedItemIds[item.id]);
            const isReplyOpen = Boolean(expandedReplyIds[item.id]);
            const isSelected = selectedItemIds.includes(item.id);
            const isPatternSaved = Boolean(savedPatternIds[item.id]);
            const isRefreshingThumb = Boolean(refreshingThumbIds[item.id]);
            const hasRealThumb =
              isRealThumbnailUrl(item.thumbnail_url) && !brokenThumbIds[item.id];
            const resolvedThumbSrc = hasRealThumb
              ? getProxiedImageUrl(item.thumbnail_url!) || item.thumbnail_url!
              : null;
            const cmdBadge = getCommandModeBadgeLabel(item.command_mode);
            const headline =
              concepts[0]?.title ||
              item.sender_note ||
              vb?.hookMechanic ||
              (item.media_type === 'ig_post'
                ? 'Shared Instagram Post'
                : item.media_type === 'video'
                  ? 'Shared Video Clip'
                  : 'Shared Instagram Reel');
            const detectedFormatLabel = vb?.formatDetected
              ? PRODUCTION_FORMAT_META[vb.formatDetected]?.shortLabel ||
                PRODUCTION_FORMAT_META[vb.formatDetected]?.label ||
                vb.formatDetected
              : null;

            return (
              <div
                key={item.id}
                data-testid={`ig-dm-inbox-card-${item.id}`}
                className={`bg-[#111419]/90 border rounded-2xl transition-colors ${
                  isExpanded
                    ? 'border-white/[0.12] p-4 sm:p-5'
                    : 'border-white/[0.08] hover:border-white/[0.14] px-4 py-3.5'
                }`}
              >
                {/* Compact Collapsible Summary Row */}
                <div className="flex items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {item.status === 'ready' && (
                      <button
                        type="button"
                        onClick={() => handleToggleSelectItem(item.id)}
                        data-testid={`ig-dm-select-item-${item.id}`}
                        title="Select for Cross-Reel Shoot Brief synthesis"
                        className="inline-flex items-center justify-center text-zinc-400 hover:text-[#F59E0B] transition-colors cursor-pointer shrink-0"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#F59E0B]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    {/* Real 9:16 Reel Cover Thumbnail (or crisp dark film placeholder — never fake SVG card) */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedItemIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      aria-label={isExpanded ? 'Collapse Reel details' : 'Expand Reel details'}
                      className="relative w-12 h-16 sm:w-14 sm:h-20 rounded-xl overflow-hidden border border-white/[0.10] bg-[#0B0C0E] shrink-0 flex items-center justify-center group cursor-pointer"
                    >
                      {resolvedThumbSrc ? (
                        <img
                          src={resolvedThumbSrc}
                          alt={headline}
                          data-testid={`ig-dm-cover-thumb-${item.id}`}
                          onError={() =>
                            setBrokenThumbIds((prev) => ({ ...prev, [item.id]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : isRefreshingThumb ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#F59E0B]" />
                      ) : (
                        <Film className="w-5 h-5 text-zinc-600" />
                      )}
                    </button>

                    {/* Center: 1-line Headline + Format/Status/Timestamp Meta */}
                    <div
                      onClick={() =>
                        setExpandedItemIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      className="min-w-0 flex-1 space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="text-sm font-semibold text-[#F8FAFC] truncate">
                          {headline}
                        </h3>
                        {item.is_simulated && (
                          <span
                            data-testid="ig-dm-simulated-badge"
                            className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[10px] font-mono uppercase tracking-wider text-zinc-400 shrink-0"
                          >
                            Sim
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {item.status === 'ready' ? (
                          <span className="px-2 py-0.5 rounded-md bg-[#F59E0B]/15 border border-[#F59E0B]/30 text-[11px] font-semibold text-[#F59E0B]">
                            {item.command_mode === 'hook'
                              ? '5 Hooks + Template Ready'
                              : item.command_mode === 'board'
                                ? '3-Zone Strategy Board Ready'
                                : `${concepts.length || 3} Tailored Concepts Ready`}
                          </span>
                        ) : item.status === 'processing' ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.1] text-[11px] text-zinc-300">
                            <Loader2 className="w-3 h-3 animate-spin text-[#F59E0B]" />
                            Analyzing Reel…
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.1] text-[11px] text-zinc-400">
                            Needs Public Reel
                          </span>
                        )}

                        {detectedFormatLabel && (
                          <span className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-[11px] text-zinc-300">
                            {detectedFormatLabel}
                          </span>
                        )}

                        <span
                          data-testid={`ig-dm-command-badge-${item.id}`}
                          className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-white/[0.03] border border-white/[0.08] text-[10px] font-mono text-zinc-400"
                        >
                          {cmdBadge}
                        </span>

                        <span className="text-xs text-zinc-500">
                          {formatRelativeTime(item.created_at)}
                        </span>

                        {item.source_url && (
                          <a
                            href={item.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-[#F59E0B] transition-colors"
                          >
                            Source Reel
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.source_url && !hasRealThumb && !item.is_simulated && (
                      <button
                        type="button"
                        onClick={() => void handleRefreshThumbnail(item, false)}
                        disabled={isRefreshingThumb}
                        title="Refresh real Reel cover thumbnail"
                        data-testid={`ig-dm-refresh-thumb-${item.id}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-400 hover:text-[#F59E0B] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isRefreshingThumb ? 'animate-spin text-[#F59E0B]' : ''}`}
                        />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleToggleArchive(item)}
                      title={item.archived ? 'Restore to Inbox' : 'Archive'}
                      className="inline-flex items-center justify-center w-8 h-8 sm:w-auto sm:px-2.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer gap-1.5"
                    >
                      {item.archived ? (
                        <>
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          <span className="hidden lg:inline">Restore</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          <span className="hidden lg:inline">Archive</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item)}
                      title="Delete item"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedItemIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      aria-expanded={isExpanded}
                      data-testid={`ig-dm-toggle-expand-${item.id}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        isExpanded
                          ? 'bg-[#F59E0B]/15 border-[#F59E0B]/40 text-[#F59E0B]'
                          : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.10] text-zinc-100'
                      }`}
                    >
                      {isExpanded ? (
                        <>
                          Collapse
                          <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          Details
                          <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Breakdown & Concepts Drawer */}
                {isExpanded && (
                  <div className="mt-4 pt-4 border-t border-white/[0.08] space-y-5">
                    {autoBoard && onOpenAutoCreatedBoard && (
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => onOpenAutoCreatedBoard(autoBoard)}
                          data-testid={`ig-dm-open-auto-board-${item.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Open 3-Zone Strategy Board
                        </button>
                      </div>
                    )}

                    {/* Optional Sender Note */}
                    {item.sender_note && (
                      <div className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl px-4 py-3 flex items-start gap-3">
                        <MessageSquare className="w-4 h-4 text-[#D6A662] shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Your DM Note ({cmdBadge})
                          </div>
                          <p className="text-xs sm:text-sm text-zinc-200">{item.sender_note}</p>
                        </div>
                      </div>
                    )}

                    {/* Error Message if Failed */}
                    {item.status === 'failed' && item.error_message && (
                      <div className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 text-xs text-zinc-300">
                        {item.error_message}
                      </div>
                    )}

                    {/* Compact Why It Worked Visual Breakdown + Real R2-Mirrored Reel Cover */}
                    {vb && (
                      <div className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 space-y-3">
                        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                          <div className="space-y-2 flex-1">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#D6A662]">
                                Why This Reel Worked
                              </span>
                              <span className="text-[11px] text-zinc-400">
                                Detected Format:{' '}
                                <span className="text-zinc-200 font-medium">
                                  {PRODUCTION_FORMAT_META[vb.formatDetected]?.label ||
                                    vb.formatDetected}
                                </span>
                              </span>
                            </div>
                            <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                              {vb.whyItWorked}
                            </p>
                          </div>

                          {resolvedThumbSrc ? (
                            <img
                              src={resolvedThumbSrc}
                              alt="Instagram Reel Cover"
                              data-testid={`ig-dm-keyframe-thumb-${item.id}`}
                              onError={() =>
                                setBrokenThumbIds((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="w-28 h-44 md:w-32 md:h-48 object-cover rounded-xl border border-white/[0.10] shrink-0"
                            />
                          ) : (
                            <div
                              data-testid={`ig-dm-keyframe-placeholder-${item.id}`}
                              className="w-28 h-40 md:w-32 md:h-44 rounded-xl border border-white/[0.08] bg-[#111419] flex flex-col items-center justify-center gap-2 text-zinc-500 shrink-0"
                            >
                              <Film className="w-6 h-6 text-zinc-600" />
                              <span className="text-[10px] font-medium text-zinc-500">
                                Reel Preview
                              </span>
                            </div>
                          )}
                        </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-white/[0.06]">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Hook Mechanic (0–3s)
                        </div>
                        <div className="text-xs text-zinc-300 mt-0.5">{vb.hookMechanic}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Pacing &amp; Cuts
                        </div>
                        <div className="text-xs text-zinc-300 mt-0.5">{vb.pacingNotes}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Look &amp; Framing
                        </div>
                        <div className="text-xs text-zinc-300 mt-0.5">{vb.lightingAndFraming}</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Part 4 — Auto-Extracted Structural [BRACKETED] Hook Template */}
                {extractedPattern && (
                  <div
                    data-testid={`ig-dm-extracted-pattern-card-${item.id}`}
                    className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#D6A662]">
                          Extracted Structural Hook Pattern
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[10px] text-zinc-300">
                          {extractedPattern.category}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white/[0.03] border border-white/[0.06] text-[10px] font-mono text-zinc-400">
                          {extractedPattern.psychologyTag}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-mono text-zinc-100 leading-relaxed">
                        {extractedPattern.template}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSaveExtractedPatternToHookBank(item)}
                      disabled={isPatternSaved}
                      data-testid={`ig-dm-save-pattern-${item.id}`}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                        isPatternSaved
                          ? 'bg-white/[0.04] border border-white/[0.08] text-zinc-400 cursor-default'
                          : 'bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-zinc-100'
                      }`}
                    >
                      {isPatternSaved ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#D6A662]" />
                          Saved to Hook Bank
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3.5 h-3.5 text-[#D6A662]" />
                          Save Pattern to Hook Bank
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Part 1 (`hook` mode) — 5 Brand-Adapted Hooks */}
                {item.command_mode === 'hook' && adaptedHooks.length > 0 && (
                  <div
                    data-testid={`ig-dm-adapted-hooks-list-${item.id}`}
                    className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 space-y-2.5"
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#D6A662]">
                      5 Brand-Adapted Hooks (Mode: Hook)
                    </div>
                    <div className="space-y-2">
                      {adaptedHooks.map((hookLine, hIdx) => {
                        const hookKey = `dm-adapted-${item.id}-${hIdx}`;
                        const isPinned = pinnedHookIds.includes(hookKey);
                        const isCopied = copiedAdaptedHookKey === hookKey;
                        return (
                          <div
                            key={hIdx}
                            className="bg-[#121417] border border-white/[0.06] rounded-lg px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="text-xs text-zinc-100 leading-relaxed min-w-0">
                              <span className="font-mono text-[#D6A662] mr-2">0{hIdx + 1}</span>
                              {hookLine}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleTogglePinHook(hookKey)}
                                aria-label={isPinned ? 'Unpin hook' : 'Pin hook'}
                                className={`inline-flex items-center justify-center w-7 h-7 rounded-md border cursor-pointer ${
                                  isPinned
                                    ? 'bg-[#E89D3C]/20 border-[#E89D3C]/50 text-[#F5B153]'
                                    : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-white'
                                }`}
                              >
                                <Pin className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void handleCopyPlainText(hookLine, 'Copied adapted hook.');
                                  setCopiedAdaptedHookKey(hookKey);
                                  window.setTimeout(() => {
                                    setCopiedAdaptedHookKey((prev) => (prev === hookKey ? null : prev));
                                  }, 1600);
                                }}
                                className="inline-flex items-center gap-1 min-h-[28px] px-2.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-200 cursor-pointer"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Part 1 (`lighting` mode) — Surgical Lighting, Look & Solo Gear Breakdown */}
                {item.command_mode === 'lighting' && lightingBreakdown && (
                  <div
                    data-testid={`ig-dm-lighting-breakdown-${item.id}`}
                    className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 space-y-3"
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#D6A662]">
                      Lighting, Look &amp; Solo Gear Replication Breakdown
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="bg-[#090C11] border border-white/[0.08] rounded-xl p-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Key Direction &amp; Practicals
                        </div>
                        <div className="text-zinc-200 mt-1">
                          {lightingBreakdown.lightDirectionAndPracticals}
                        </div>
                      </div>
                      <div className="bg-[#090C11] border border-white/[0.08] rounded-xl p-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Contrast Ratio &amp; Fill
                        </div>
                        <div className="text-zinc-200 mt-1">{lightingBreakdown.contrastRatio}</div>
                      </div>
                      <div className="bg-[#090C11] border border-white/[0.08] rounded-xl p-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Focal Length &amp; Depth
                        </div>
                        <div className="text-zinc-200 mt-1">
                          {lightingBreakdown.focalLengthAndDepth}
                        </div>
                      </div>
                      <div className="bg-[#090C11] border border-white/[0.08] rounded-xl p-3">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                          Color Grade &amp; Palette
                        </div>
                        <div className="text-zinc-200 mt-1">{lightingBreakdown.colorPalette}</div>
                      </div>
                    </div>
                    <div className="bg-[#090C11] border border-white/[0.08] rounded-xl p-3 text-xs">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D6A662]">
                        Solo Replication Cues (Adapted to Your Saved Gear)
                      </div>
                      <div className="text-zinc-100 mt-1">
                        {lightingBreakdown.soloReplicationGearCues}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3 Brand-Tailored Concepts */}
                {concepts.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {concepts.map((concept, idx) => {
                      const formatMeta = PRODUCTION_FORMAT_META[concept.productionFormat];
                      const isSavedHook = Boolean(savedHookKeys[concept.id]);

                      return (
                        <div
                          key={concept.id || idx}
                          data-testid={`ig-dm-concept-card-${idx}`}
                          className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                                Concept 0{idx + 1}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] font-medium text-[#D6A662]">
                                {formatMeta?.shortLabel || concept.productionFormat}
                              </span>
                            </div>

                            <h4 className="text-sm font-semibold text-zinc-100 leading-snug">
                              {concept.title}
                            </h4>

                            <div className="bg-[#121417] border border-white/[0.06] rounded-lg p-3 space-y-1">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D6A662]">
                                {concept.productionFormat === 'cinematic_visual'
                                  ? 'Visual Pattern-Interrupt Hook'
                                  : 'Opening Hook'}
                              </div>
                              <p className="text-xs text-zinc-100 leading-relaxed">
                                {concept.hook}
                              </p>
                            </div>

                            <p className="text-xs text-zinc-400 leading-relaxed">
                              {concept.angleSummary}
                            </p>

                            {/* Beats Preview */}
                            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Shoot-Ready Beats ({concept.beats.length})
                              </div>
                              {concept.beats.slice(0, 4).map((beat) => (
                                <div
                                  key={beat.id}
                                  className="text-[11px] text-zinc-300 bg-white/[0.02] rounded-lg px-2.5 py-1.5 border border-white/[0.04]"
                                >
                                  <span className="font-mono text-[#D6A662] mr-1.5">
                                    {beat.timing}
                                  </span>
                                  <span className="font-medium text-zinc-200 mr-1">
                                    {beat.label}:
                                  </span>
                                  <span className="text-zinc-400">{beat.visualDirection}</span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* 1-Click Actions */}
                          <div className="pt-3 border-t border-white/[0.08] flex flex-col gap-2">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  onSendConceptToBoard({
                                    concept,
                                    sourceUrl: item.source_url,
                                    senderNote: item.sender_note,
                                    whyItWorked: vb?.whyItWorked || '',
                                  })
                                }
                                data-testid={`ig-dm-send-to-board-${idx}`}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Send to Board
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  onOpenConceptInStudio({
                                    concept,
                                    sourceUrl: item.source_url,
                                    senderNote: item.sender_note,
                                    whyItWorked: vb?.whyItWorked || '',
                                  })
                                }
                                data-testid={`ig-dm-open-studio-${idx}`}
                                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-semibold text-zinc-100 transition-colors cursor-pointer"
                              >
                                <Film className="w-3.5 h-3.5 text-[#D6A662]" />
                                Open in Studio
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleSaveHookToVault(concept)}
                              data-testid={`ig-dm-save-hook-${idx}`}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
                            >
                              {isSavedHook ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#D6A662]" />
                                  Saved to Hook Bank
                                </>
                              ) : (
                                <>
                                  <Bookmark className="w-3.5 h-3.5 text-zinc-400" />
                                  Save Hook to Vault
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Collapsible Bot DM Reply Preview */}
                {item.bot_reply_preview && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedReplyIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      data-testid={`ig-dm-reply-toggle-${item.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                    >
                      {isReplyOpen ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[#D6A662]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[#D6A662]" />
                      )}
                      Bot DM Reply Preview ({new TextEncoder().encode(item.bot_reply_preview).length}{' '}
                      / 1000 UTF-8 bytes)
                    </button>

                      {isReplyOpen && (
                        <pre
                          data-testid={`ig-dm-reply-preview-${item.id}`}
                          className="mt-2.5 bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-3.5 text-xs text-zinc-300 font-mono whitespace-pre-wrap leading-relaxed"
                        >
                          {item.bot_reply_preview}
                        </pre>
                      )}
                    </div>
                  )}
                  </div>
                )}
              </div>
            );
          })}
            </div>
          )}
        </>
      )}

      {/* Part 3 — Portaled Cross-Reel Synthesis Modal (<OverlayPortal tier="MODAL_DIALOG">) */}
      {synthesizedBriefModal.open && (
        <OverlayPortal tier="MODAL_DIALOG">
          <div
            data-testid="ig-dm-cross-reel-synthesis-modal"
            className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() =>
              setSynthesizedBriefModal((prev) => ({ ...prev, open: false }))
            }
          >
            <div
              className="bg-[#111419]/95 border border-white/[0.1] rounded-2xl max-w-4xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/[0.08]">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D6A662]">
                    Cross-Reel Synthesis · Weekly Shoot Brief
                  </div>
                  <h3 className="text-lg font-semibold text-zinc-100">
                    2 Original Flagship Concepts Fused Across{' '}
                    {synthesizedBriefModal.sourceItemIds.length} Reference Reels
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Each concept combines distinct mechanics (hook structure, lighting/grade, and
                    cut pacing) from multiple DM references—never cloning a single Reel.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setSynthesizedBriefModal((prev) => ({ ...prev, open: false }))
                  }
                  data-testid="ig-dm-close-synthesis-modal-btn"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {synthesizedBriefModal.flagshipConcepts.map((concept, idx) => {
                  const formatMeta = PRODUCTION_FORMAT_META[concept.productionFormat];
                  const ingredients = Array.isArray(concept.combinedIngredients)
                    ? concept.combinedIngredients
                    : [];

                  return (
                    <div
                      key={concept.id || idx}
                      data-testid={`ig-dm-synthesized-concept-${idx}`}
                      className="bg-[#0B0C0E] border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                            Flagship Brief 0{idx + 1}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] text-[10px] font-medium text-[#D6A662]">
                            {formatMeta?.shortLabel || concept.productionFormat}
                          </span>
                        </div>

                        <h4 className="text-sm font-semibold text-zinc-100 leading-snug">
                          {concept.title}
                        </h4>

                        {ingredients.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              Combined Reference Mechanics
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {ingredients.map((ing, iIdx) => (
                                <span
                                  key={iIdx}
                                  className="px-2 py-0.5 rounded bg-[#121417] border border-white/[0.08] text-[10px] text-zinc-300"
                                >
                                  {ing}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="bg-[#121417] border border-white/[0.06] rounded-lg p-3 space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#D6A662]">
                            Opening Hook
                          </div>
                          <p className="text-xs text-zinc-100 leading-relaxed">{concept.hook}</p>
                        </div>

                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {concept.angleSummary}
                        </p>

                        <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                            Shoot-Ready Beats ({concept.beats.length})
                          </div>
                          {concept.beats.map((beat) => (
                            <div
                              key={beat.id}
                              className="text-[11px] text-zinc-300 bg-white/[0.02] rounded-lg px-2.5 py-1.5 border border-white/[0.04]"
                            >
                              <span className="font-mono text-[#D6A662] mr-1.5">{beat.timing}</span>
                              <span className="font-medium text-zinc-200 mr-1">{beat.label}:</span>
                              <span className="text-zinc-400">{beat.visualDirection}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-white/[0.08] grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSynthesizedBriefModal((prev) => ({ ...prev, open: false }));
                            onSendConceptToBoard({
                              concept,
                              sourceUrl: null,
                              senderNote: 'Cross-Reel Shoot Brief Synthesis',
                              whyItWorked: (concept.combinedIngredients || []).join(' + '),
                            });
                          }}
                          data-testid={`ig-dm-synth-send-to-board-${idx}`}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#D6A662] text-[#0B0C0E] text-xs font-semibold hover:bg-[#e0b370] transition-colors cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Send to Board
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSynthesizedBriefModal((prev) => ({ ...prev, open: false }));
                            onOpenConceptInStudio({
                              concept,
                              sourceUrl: null,
                              senderNote: 'Cross-Reel Shoot Brief Synthesis',
                              whyItWorked: (concept.combinedIngredients || []).join(' + '),
                            });
                          }}
                          data-testid={`ig-dm-synth-open-studio-${idx}`}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-semibold text-zinc-100 transition-colors cursor-pointer"
                        >
                          <Film className="w-3.5 h-3.5 text-[#D6A662]" />
                          Open in Studio
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};
