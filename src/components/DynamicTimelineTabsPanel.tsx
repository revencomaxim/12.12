import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Film,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  subscribeEcosystemEvent,
  updateLiveWorkspaceState,
  recordRecentWorkspaceAction,
} from '../utils/ecosystemBus';
import { LinkToAgentButton } from './LinkToAgentButton';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export interface TimelineCollectionItem {
  id: string;
  user_id?: string;
  tab_name: string;
  item_type: 'reel' | 'transcript' | 'script' | 'note' | 'task';
  title: string;
  ref_shortcode?: string | null;
  scheduled_for?: string | null;
  status: 'active' | 'done' | 'archived';
  payload?: Record<string, unknown>;
  created_at?: string;
}

interface DynamicTimelineTabsPanelProps {
  focusedTabName?: string | null;
  onConsumeFocusedTabName?: () => void;
  onOpenReelByShortcode?: (shortcode: string) => void;
}

const DEFAULT_TIMELINE_TAB = 'Upcoming';

function normalizeTabName(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return cleaned || DEFAULT_TIMELINE_TAB;
}

function extractPayloadString(
  payload: Record<string, unknown> | undefined,
  keys: string[]
): string {
  if (!payload || typeof payload !== 'object') return '';
  for (const key of keys) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function getSafeItemTypeLabel(itemType: TimelineCollectionItem['item_type']): string {
  switch (itemType) {
    case 'reel':
      return 'REEL';
    case 'transcript':
      return 'TRANSCRIPT';
    case 'script':
      return 'SCRIPT';
    case 'note':
      return 'NOTE';
    default:
      return 'TASK';
  }
}

export const DynamicTimelineTabsPanel: React.FC<DynamicTimelineTabsPanelProps> = ({
  focusedTabName,
  onConsumeFocusedTabName,
  onOpenReelByShortcode,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const [items, setItems] = useState<TimelineCollectionItem[]>([]);
  const [customTabs, setCustomTabs] = useState<string[]>([]);
  const [activeTabName, setActiveTabName] = useState<string>(DEFAULT_TIMELINE_TAB);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New tab inline form
  const [showNewTabForm, setShowNewTabForm] = useState(false);
  const [newTabDraft, setNewTabDraft] = useState('');

  // Quick-add item inline form
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemType, setNewItemType] = useState<TimelineCollectionItem['item_type']>('note');
  const [newItemShortcode, setNewItemShortcode] = useState('');
  const [newItemNotes, setNewItemNotes] = useState('');
  const [showExtraFields, setShowExtraFields] = useState(false);
  const [isSubmittingItem, setIsSubmittingItem] = useState(false);

  // Expanded inline preview
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [copiedTranscriptId, setCopiedTranscriptId] = useState<string | null>(null);

  const fetchTimelineItems = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    setErrorMsg(null);
    try {
      const resp = await aiFetch('/api/timeline/items', { method: 'GET' });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not load timeline tabs.');
      }
      const fetchedItems = Array.isArray(data.items)
        ? (data.items as TimelineCollectionItem[])
        : [];
      setItems(fetchedItems);
      const serverTabs = Array.isArray(data.tabs)
        ? (data.tabs as string[]).map(normalizeTabName)
        : [];
      if (serverTabs.length > 0) {
        setCustomTabs((prev) =>
          Array.from(new Set([...prev, ...serverTabs.filter((t) => t !== DEFAULT_TIMELINE_TAB)]))
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load timeline items.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTimelineItems(false);
  }, [fetchTimelineItems]);

  // Subscribe to Nervous System `timeline:updated` events (e.g. from AI Agent Brain)
  useEffect(() => {
    const unsubscribe = subscribeEcosystemEvent('timeline:updated', (payload) => {
      if (payload.tabName) {
        const cleanTab = normalizeTabName(payload.tabName);
        setCustomTabs((prev) =>
          cleanTab === DEFAULT_TIMELINE_TAB || prev.includes(cleanTab) ? prev : [...prev, cleanTab]
        );
        setActiveTabName(cleanTab);
      }
      void fetchTimelineItems(true);
    });
    return unsubscribe;
  }, [fetchTimelineItems]);

  // Honor deep-link focus from Action Receipts ("Open ↗")
  useEffect(() => {
    if (!focusedTabName) return;
    const cleanTab = normalizeTabName(focusedTabName);
    setCustomTabs((prev) =>
      cleanTab === DEFAULT_TIMELINE_TAB || prev.includes(cleanTab) ? prev : [...prev, cleanTab]
    );
    setActiveTabName(cleanTab);
    onConsumeFocusedTabName?.();
  }, [focusedTabName, onConsumeFocusedTabName]);

  // Sync live workspace state (0ms, 0 tokens)
  useEffect(() => {
    updateLiveWorkspaceState({ activeTimelineTab: activeTabName });
  }, [activeTabName]);

  const allTabNames = useMemo(() => {
    const ordered: string[] = [DEFAULT_TIMELINE_TAB];
    const seen = new Set<string>([DEFAULT_TIMELINE_TAB.toLowerCase()]);
    for (const tab of customTabs) {
      const normalized = normalizeTabName(tab);
      if (!seen.has(normalized.toLowerCase())) {
        seen.add(normalized.toLowerCase());
        ordered.push(normalized);
      }
    }
    for (const item of items) {
      const normalized = normalizeTabName(item.tab_name);
      if (!seen.has(normalized.toLowerCase())) {
        seen.add(normalized.toLowerCase());
        ordered.push(normalized);
      }
    }
    return ordered;
  }, [customTabs, items]);

  const tabCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const key = normalizeTabName(item.tab_name).toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [items]);

  const visibleItems = useMemo(() => {
    const targetLower = activeTabName.toLowerCase();
    return items.filter((item) => normalizeTabName(item.tab_name).toLowerCase() === targetLower);
  }, [items, activeTabName]);

  const handleCreateCustomTab = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeTabName(newTabDraft);
    if (!clean) return;
    setCustomTabs((prev) =>
      clean === DEFAULT_TIMELINE_TAB || prev.some((t) => t.toLowerCase() === clean.toLowerCase())
        ? prev
        : [...prev, clean]
    );
    setActiveTabName(clean);
    setNewTabDraft('');
    setShowNewTabForm(false);
    recordRecentWorkspaceAction(`Created Timeline tab "${clean}"`);
  };

  const handleAddTimelineItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newItemTitle.trim();
    if (!cleanTitle || isSubmittingItem) return;
    setIsSubmittingItem(true);
    setErrorMsg(null);
    try {
      const cleanShortcode = newItemShortcode.trim();
      const cleanNotes = newItemNotes.trim();
      const payload: Record<string, unknown> = {};
      if (cleanNotes) {
        if (newItemType === 'reel') {
          payload.transcript = cleanNotes;
        } else {
          payload.notes = cleanNotes;
        }
      }
      const resp = await aiFetch('/api/timeline/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tab_name: activeTabName,
          item_type: cleanShortcode ? 'reel' : newItemType,
          title: cleanTitle,
          ...(cleanShortcode ? { ref_shortcode: cleanShortcode } : {}),
          payload,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not save timeline item.');
      }
      if (data.item) {
        setItems((prev) => [data.item as TimelineCollectionItem, ...prev]);
        setExpandedItemId((data.item as TimelineCollectionItem).id);
      } else {
        await fetchTimelineItems(true);
      }
      setNewItemTitle('');
      setNewItemShortcode('');
      setNewItemNotes('');
      setShowExtraFields(false);
      recordRecentWorkspaceAction(`Added "${cleanTitle}" to Timeline · ${activeTabName}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add item.');
    } finally {
      setIsSubmittingItem(false);
    }
  };

  const handleToggleItemDone = async (item: TimelineCollectionItem) => {
    const nextStatus: TimelineCollectionItem['status'] =
      item.status === 'done' ? 'active' : 'done';
    setItems((prev) =>
      prev.map((entry) => (entry.id === item.id ? { ...entry, status: nextStatus } : entry))
    );
    try {
      const resp = await aiFetch(`/api/timeline/items/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!resp.ok) {
        throw new Error('Could not update item status.');
      }
    } catch {
      setItems((prev) =>
        prev.map((entry) => (entry.id === item.id ? { ...entry, status: item.status } : entry))
      );
    }
  };

  const handleDeleteItem = async (item: TimelineCollectionItem) => {
    const prevItems = items;
    setItems((curr) => curr.filter((entry) => entry.id !== item.id));
    if (expandedItemId === item.id) setExpandedItemId(null);
    try {
      const resp = await aiFetch(`/api/timeline/items/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (!resp.ok) {
        throw new Error('Could not delete item.');
      }
    } catch {
      setItems(prevItems);
      setErrorMsg('Could not delete timeline item.');
    }
  };

  const handleCopyTranscript = async (itemId: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedTranscriptId(itemId);
      window.setTimeout(() => {
        setCopiedTranscriptId((curr) => (curr === itemId ? null : curr));
      }, 1600);
    } catch {
      // Clipboard unavailable silently
    }
  };

  return (
    <section
      aria-label={tVis('visual:dynamicTimeline.dynamicTimelineTabs')}
      data-testid="dynamic-timeline-tabs-panel"
      className="w-full min-w-0 max-w-full overflow-hidden bg-[#13181E] border border-[#222B35] rounded-[12px] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] bg-[#123138] border border-[#1D4D57] text-[#38bdf8] shrink-0 mt-0.5">
            <Layers className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-label text-[13px] font-bold uppercase tracking-[0.08em] text-[#F3F5F7] break-words">{tVis('visual:dynamicTimeline.timelineTabsAmpSavedReferences')}</h3>
            <p className="font-body text-[12px] leading-[17px] text-[#8D99A6] break-words">{tVis('visual:dynamicTimeline.organizeReelsTranscriptsAndPrep')}</p>
          </div>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8D99A6] bg-[#0B0E11] border border-[#222B35] rounded-[6px] px-2.5 py-1 shrink-0">
          {tVis('visual:plurals.itemsUpper', { count: items.length })}
        </span>
      </div>

      {/* Dynamic Tab Bar + "+ New Tab" */}
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#222B35]">
        <div
          role="tablist"
          aria-label={tVis('visual:dynamicTimeline.timelineTabs')}
          className="flex flex-wrap items-center gap-1.5"
        >
          {allTabNames.map((tabName) => {
            const isSelected = tabName.toLowerCase() === activeTabName.toLowerCase();
            const count = tabCounts.get(tabName.toLowerCase()) || 0;
            return (
              <button
                key={tabName}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`timeline-tab-${tabName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => setActiveTabName(tabName)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border font-body text-[12px] font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#123138] border-[#1D4D57] text-[#F3F5F7]'
                    : 'bg-[#0B0E11] border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7] hover:border-[#1D4D57]'
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0"
                  />
                )}
                <span>{tabName}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-75">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {showNewTabForm ? (
          <form
            onSubmit={handleCreateCustomTab}
            className="inline-flex items-center gap-1.5 bg-[#0B0E11] border border-[#1D4D57] rounded-[8px] p-1"
          >
            <input
              type="text"
              value={newTabDraft}
              onChange={(e) => setNewTabDraft(e.target.value)}
              placeholder={tVis('visual:dynamicTimeline.eGInspiration')}
              aria-label={tVis('visual:dynamicTimeline.newTimelineTabName')}
              data-testid="timeline-new-tab-input"
              maxLength={60}
              autoFocus
              className="w-32 sm:w-40 bg-transparent px-2 py-1 text-[12px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="timeline-create-tab-submit"
              disabled={!newTabDraft.trim()}
              className="px-2.5 py-1 rounded-[6px] bg-[#38bdf8] text-[#0B0E11] text-[11px] font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >{tVis('visual:dynamicTimeline.create')}</button>
            <button
              type="button"
              onClick={() => {
                setShowNewTabForm(false);
                setNewTabDraft('');
              }}
              aria-label={tVis('visual:dynamicTimeline.cancelNewTab')}
              className="p-1 text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            data-testid="timeline-new-tab-btn"
            onClick={() => setShowNewTabForm(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] border border-dashed border-[#222B35] hover:border-[#38bdf8] text-[12px] font-medium text-[#8D99A6] hover:text-[#38bdf8] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{tVis('visual:dynamicTimeline.newTab')}</span>
          </button>
        )}
      </div>

      {/* Quick-Add Item Bar for Active Tab */}
      <form
        onSubmit={(e) => void handleAddTimelineItem(e)}
        data-testid="timeline-add-item-form"
        className="w-full min-w-0 bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-3 space-y-2.5"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
          <div className="w-full sm:w-32 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={tVis('visual:ariaLabels.timelineItemType')}
              value={newItemType}
              onChange={(val) =>
                setNewItemType(val as TimelineCollectionItem['item_type'])
              }
              options={[
                { value: 'note', label: 'Note' },
                { value: 'reel', label: 'Reel' },
                { value: 'transcript', label: 'Transcript' },
                { value: 'script', label: 'Script' },
                { value: 'task', label: 'Task' },
              ]}
            />
          </div>
          <input
            type="text"
            value={newItemTitle}
            onChange={(e) => setNewItemTitle(e.target.value)}
            placeholder={tVis('visual:auto.addItemTo', { v1: activeTabName })}
            aria-label={tVis('visual:auto.addItemTo2', { v1: activeTabName })}
            data-testid="timeline-add-item-title"
            maxLength={180}
            className="w-full sm:flex-1 min-w-0 bg-[#13181E] border border-[#222B35] rounded-[6px] px-3 py-2 text-base sm:text-[13px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none focus:border-[#38bdf8]"
          />
          <button
            type="button"
            onClick={() => setShowExtraFields((v) => !v)}
            data-testid="timeline-toggle-details-btn"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-[6px] border border-[#222B35] bg-[#13181E] hover:border-[#1D4D57] text-[11px] font-medium text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer whitespace-nowrap"
          >
            <span>{showExtraFields ? tVis('visual:auto.hideDetails') : tVis('visual:auto.reelTranscript')}</span>
          </button>
          <button
            type="submit"
            disabled={!newItemTitle.trim() || isSubmittingItem}
            data-testid="timeline-add-item-submit"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-[#38bdf8] text-[#0B0E11] text-[12px] font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            {isSubmittingItem ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>{tVis('visual:dynamicTimeline.addTo')}{' '}{activeTabName}</span>
          </button>
        </div>

        {showExtraFields && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <input
              type="text"
              value={newItemShortcode}
              onChange={(e) => setNewItemShortcode(e.target.value)}
              placeholder={tVis('visual:dynamicTimeline.reelShortcodeOptional')}
              aria-label={tVis('visual:dynamicTimeline.reelShortcode')}
              data-testid="timeline-add-item-shortcode"
              maxLength={64}
              className="bg-[#13181E] border border-[#222B35] rounded-[6px] px-3 py-1.5 font-mono text-[12px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none focus:border-[#38bdf8]"
            />
            <textarea
              value={newItemNotes}
              onChange={(e) => setNewItemNotes(e.target.value)}
              placeholder={tVis('visual:dynamicTimeline.pasteVerbatimTranscriptOrReference')}
              aria-label={tVis('visual:dynamicTimeline.transcriptOrNotes')}
              data-testid="timeline-add-item-notes"
              rows={2}
              className="sm:col-span-2 bg-[#13181E] border border-[#222B35] rounded-[6px] px-3 py-1.5 text-[12px] text-[#F3F5F7] placeholder:text-[#8D99A6] focus:outline-none focus:border-[#38bdf8] resize-y"
            />
          </div>
        )}
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="px-3 py-2 rounded-[8px] border border-[#E04F4F]/40 bg-[#E04F4F]/10 text-[12px] text-[#F3F5F7]"
        >
          {errorMsg}
        </div>
      )}

      {/* Items List */}
      {isLoading ? (
        <div className="flex items-center gap-2 py-6 justify-center text-[12px] text-[#8D99A6]">
          <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" />
          <span>{tVis('visual:dynamicTimeline.loadingTimelineTabs')}</span>
        </div>
      ) : visibleItems.length === 0 ? (
        <div
          data-testid="timeline-tab-empty-state"
          className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] p-5 text-center space-y-1.5"
        >
          <p className="font-body text-[13px] font-medium text-[#F3F5F7]">{tVis('visual:dynamicTimeline.noItemsInLdquo')}{activeTabName}{tVis('visual:dynamicTimeline.rdquoYet')}</p>
          <p className="font-body text-[12px] text-[#8D99A6]">{tVis('visual:dynamicTimeline.addAReferenceAboveOr')}</p>
        </div>
      ) : (
        <div data-testid="timeline-tab-items-list" className="space-y-2">
          {visibleItems.map((item) => {
            const isExpanded = expandedItemId === item.id;
            const transcriptText = extractPayloadString(item.payload, [
              'transcript',
              'full_spoken_script',
              'script',
            ]);
            const notesText = extractPayloadString(item.payload, [
              'notes',
              'summary',
              'reusableTakeaway',
              'whyItOutperformed',
              'hookMechanics',
            ]);
            const creatorHandle = extractPayloadString(item.payload, [
              'creator_handle',
              'creatorHandle',
            ]);
            const hasPreviewContent = Boolean(
              item.ref_shortcode || transcriptText || notesText
            );

            return (
              <div
                key={item.id}
                data-testid={`timeline-item-card-${item.id}`}
                className="bg-[#0B0E11] border border-[#222B35] rounded-[10px] overflow-hidden transition-colors hover:border-[#1D4D57]"
              >
                <div className="p-3 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => void handleToggleItemDone(item)}
                      aria-label={
                        item.status === 'done'
                          ? tVis('visual:auto.markActive', { v1: item.title })
                          : tVis('visual:auto.markDone', { v1: item.title })
                      }
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full border transition-colors shrink-0 cursor-pointer ${
                        item.status === 'done'
                          ? 'bg-[#38B27A]/20 border-[#38B27A] text-[#38B27A]'
                          : 'border-[#222B35] text-transparent hover:border-[#38bdf8]'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (hasPreviewContent) {
                          setExpandedItemId((curr) => (curr === item.id ? null : item.id));
                        }
                      }}
                      className={`min-w-0 flex-1 text-left flex flex-wrap items-center gap-2 ${
                        hasPreviewContent ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-[#123138] border border-[#1D4D57] font-mono text-[10px] text-[#38bdf8] shrink-0">
                        {getSafeItemTypeLabel(item.item_type)}
                      </span>
                      <span
                        className={`font-body text-[13px] font-medium truncate ${
                          item.status === 'done'
                            ? 'line-through text-[#8D99A6]'
                            : 'text-[#F3F5F7]'
                        }`}
                      >
                        {item.title}
                      </span>
                      {creatorHandle && (
                        <span className="font-mono text-[11px] text-[#8D99A6]">
                          @{creatorHandle.replace(/^@/, '')}
                        </span>
                      )}
                      {item.scheduled_for && (
                        <span className="font-mono text-[10px] text-[#8D99A6] tabular-nums">
                          · {item.scheduled_for}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <LinkToAgentButton
                      variant="compact"
                      asset={{
                        id: item.id,
                        type: 'timeline',
                        title: item.title,
                        subtitle: `${item.tab_name} · ${getSafeItemTypeLabel(item.item_type)}`,
                        ...(item.ref_shortcode ? { shortcode: item.ref_shortcode } : {}),
                        ...(item.ref_shortcode
                          ? {
                              thumbnail_url: `/api/reels/${encodeURIComponent(item.ref_shortcode)}/thumb`,
                            }
                          : {}),
                        payload: {
                          tab_name: item.tab_name,
                          item_type: item.item_type,
                          ...(item.payload || {}),
                        },
                      }}
                    />
                    {hasPreviewContent && (
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded
                            ? tVis('visual:auto.hidePreviewFor', { v1: item.title })
                            : tVis('visual:auto.preview', { v1: item.title })
                        }
                        data-testid={`timeline-preview-toggle-${item.id}`}
                        onClick={() =>
                          setExpandedItemId((curr) => (curr === item.id ? null : item.id))
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[#222B35] bg-[#13181E] hover:border-[#38bdf8] text-[11px] font-medium text-[#F3F5F7] cursor-pointer"
                      >
                        {item.ref_shortcode ? (
                          <Film className="w-3 h-3 text-[#38bdf8]" />
                        ) : (
                          <FileText className="w-3 h-3 text-[#38bdf8]" />
                        )}
                        <span>{tVis('visual:dynamicTimeline.preview')}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3 text-[#8D99A6]" />
                        ) : (
                          <ChevronDown className="w-3 h-3 text-[#8D99A6]" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteItem(item)}
                      aria-label={tVis('visual:auto.delete', { v1: item.title })}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-[#8D99A6] hover:text-[#E04F4F] hover:bg-[#13181E] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Reel Video + Full Transcript Preview */}
                <AnimatePresence initial={false}>
                  {isExpanded && hasPreviewContent && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                      data-testid="timeline-inline-preview"
                      className="border-t border-[#222B35] bg-[#13181E]/70 overflow-hidden"
                    >
                      <div className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                        {item.ref_shortcode && (
                          <div className="md:col-span-4 flex flex-col items-center gap-2">
                            <div className="w-full max-w-[200px] aspect-[9/16] rounded-[8px] overflow-hidden border border-[#222B35] bg-[#0B0E11]">
                              <video
                                controls
                                playsInline
                                preload="metadata"
                                poster={`/api/reels/${encodeURIComponent(item.ref_shortcode)}/thumb`}
                                src={`/api/reels/${encodeURIComponent(item.ref_shortcode)}/stream`}
                                className="w-full h-full object-contain bg-[#0B0E11]"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-[#8D99A6]">
                                {item.ref_shortcode}
                              </span>
                              {onOpenReelByShortcode && (
                                <button
                                  type="button"
                                  onClick={() => onOpenReelByShortcode(item.ref_shortcode!)}
                                  className="font-mono text-[10px] text-[#38bdf8] hover:underline cursor-pointer"
                                >{tVis('visual:dynamicTimeline.openInRadar')}</button>
                              )}
                            </div>
                          </div>
                        )}

                        <div
                          className={`${
                            item.ref_shortcode ? 'md:col-span-8' : 'md:col-span-12'
                          } space-y-3 min-w-0`}
                        >
                          {transcriptText && (
                            <div className="bg-[#0B0E11] border border-[#222B35] rounded-[8px] p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#38bdf8] inline-flex items-center gap-1.5">
                                  <Sparkles className="w-3 h-3" />
                                  <span>{tVis('visual:dynamicTimeline.spokenTranscript')}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyTranscript(item.id, transcriptText)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] border border-[#222B35] bg-[#13181E] text-[10px] font-mono text-[#8D99A6] hover:text-[#F3F5F7] cursor-pointer"
                                >
                                  {copiedTranscriptId === item.id ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 text-[#38B27A]" />
                                      <span className="text-[#38B27A]">{tVis('visual:dynamicTimeline.copied')}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>{tVis('visual:dynamicTimeline.copy')}</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <p className="font-body text-[13px] leading-[20px] text-[#F3F5F7] whitespace-pre-wrap break-words">
                                {transcriptText}
                              </p>
                            </div>
                          )}

                          {notesText && (
                            <div className="bg-[#0B0E11] border border-[#222B35] rounded-[8px] p-3 space-y-1.5">
                              <span className="font-label text-[11px] font-bold uppercase tracking-[0.08em] text-[#8D99A6]">{tVis('visual:dynamicTimeline.notesAmpBreakdown')}</span>
                              <p className="font-body text-[13px] leading-[19px] text-[#F3F5F7] whitespace-pre-wrap break-words">
                                {notesText}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
