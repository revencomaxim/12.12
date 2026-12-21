import React, { useEffect, useState } from 'react';
import { Loader2, Plus, RotateCcw, Sparkles, UserRound, X } from 'lucide-react';
import { MobileSheet } from './layout/MobileSheet';
import {
  CREATOR_ON_CAMERA_PERSONA_OPTIONS,
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
} from '../types/creatorPersonalization';

export type FeedMemoryCategory = 'niche' | 'keyword' | 'format' | 'creator';
export type FeedMemoryAddCategory = 'niche' | 'keyword' | 'creator';

export interface FeedMemoryChipItem {
  key: string;
  label: string;
  weight: number;
  source: 'learned' | 'pinned';
}

export interface FeedMemoryCreatorChipItem {
  handle: string;
  weight: number;
  source: 'learned' | 'pinned';
}

export interface FeedMemoryDrawerState {
  memoryEnabled: boolean;
  signalCount: number;
  positiveSignalCount: number;
  negativeSignalCount: number;
  niches: FeedMemoryChipItem[];
  keywords: FeedMemoryChipItem[];
  formats: FeedMemoryChipItem[];
  creators: FeedMemoryCreatorChipItem[];
}

export interface FeedMemoryDrawerProps {
  open: boolean;
  onClose: () => void;
  memory: FeedMemoryDrawerState;
  creatorPersona: CreatorOnCameraPersona;
  diagnostics?: {
    tunedMode: 'tuned_65_35' | 'broad_100';
    personaMatchedCount: number;
    tasteGuidedCount: number;
    explorationCount: number;
  } | null;
  isUpdating?: boolean;
  isResetting?: boolean;
  onToggleEnabled: (enabled: boolean) => Promise<void> | void;
  onRemoveItem: (category: FeedMemoryCategory, value: string) => Promise<void> | void;
  onAddItem: (category: FeedMemoryAddCategory, value: string) => Promise<void> | void;
  onClearAll: () => Promise<void> | void;
  onChangeCreatorPersona?: (persona: CreatorOnCameraPersona) => void;
}

const ADD_CATEGORY_OPTIONS: ReadonlyArray<{
  id: FeedMemoryAddCategory;
  label: string;
  placeholder: string;
}> = [
  { id: 'niche', label: 'Niche', placeholder: 'e.g. clean beauty, skincare' },
  { id: 'keyword', label: 'Keyword', placeholder: 'e.g. lighting, B-roll' },
  { id: 'creator', label: 'Creator', placeholder: 'e.g. @handle' },
];

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  return isMobile;
}

export const FeedMemoryDrawer: React.FC<FeedMemoryDrawerProps> = ({
  open,
  onClose,
  memory,
  creatorPersona,
  diagnostics = null,
  isUpdating = false,
  isResetting = false,
  onToggleEnabled,
  onRemoveItem,
  onAddItem,
  onClearAll,
  onChangeCreatorPersona,
}) => {
  const isMobile = useIsMobileViewport();
  const [addCategory, setAddCategory] = useState<FeedMemoryAddCategory>('keyword');
  const [addValue, setAddValue] = useState<string>('');
  const [addError, setAddError] = useState<string | null>(null);
  const [confirmClearStep, setConfirmClearStep] = useState<boolean>(false);

  useEffect(() => {
    if (!open) {
      setConfirmClearStep(false);
      setAddError(null);
    }
  }, [open]);

  if (!open) return null;

  const normalizedPersona = normalizeCreatorOnCameraPersona(creatorPersona);
  const uniqueStoredKeys = new Set<string>([
    ...memory.niches.map((item) => item.key.replace(/^@+/, '').trim().toLowerCase()),
    ...memory.keywords.map((item) => item.key.replace(/^@+/, '').trim().toLowerCase()),
    ...memory.formats.map((item) => item.key.replace(/^@+/, '').trim().toLowerCase()),
    ...memory.creators.map((item) => item.handle.replace(/^@+/, '').trim().toLowerCase()),
  ]);
  uniqueStoredKeys.delete('');
  const totalStoredItems = uniqueStoredKeys.size;
  const hasAnyClearableMemory = totalStoredItems > 0 || memory.signalCount > 0;
  const activeAddOption =
    ADD_CATEGORY_OPTIONS.find((opt) => opt.id === addCategory) || ADD_CATEGORY_OPTIONS[1];

  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = addValue.trim();
    if (cleaned.length < 2) {
      setAddError('Enter at least 2 characters.');
      return;
    }
    setAddError(null);
    setAddValue('');
    await onAddItem(addCategory, cleaned);
  };

  const handleConfirmClear = async () => {
    setConfirmClearStep(false);
    await onClearAll();
  };

  const headerSubtitle = memory.memoryEnabled
    ? `${totalStoredItems} saved preference${totalStoredItems === 1 ? '' : 's'} · ~65% matched / ~35% fresh`
    : 'Paused · 100% broad niche discovery';

  const bodyContent = (
    <div className="space-y-4">
      {/* 1. Master Switch */}
      <div className="rounded-[10px] border border-[#222B35] bg-[#0F141A] p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-body text-[13px] font-semibold text-[#F3F5F7]">
              Use Feed Memory for VideoRadar
            </p>
            <p className="font-mono text-[11px] text-[#8D99A6] mt-0.5">
              {memory.memoryEnabled
                ? 'ON: ~65% matched / ~35% fresh discovery'
                : 'OFF: 100% broad niche discovery'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={memory.memoryEnabled}
            aria-label="Use Feed Memory for VideoRadar"
            data-testid="feed-memory-master-toggle"
            disabled={isUpdating}
            onClick={() => void onToggleEnabled(!memory.memoryEnabled)}
            className={`relative inline-flex items-center shrink-0 min-h-[44px] min-w-[56px] px-1.5 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
              memory.memoryEnabled
                ? 'bg-[#E89D3C]/20 border border-[#E89D3C]/60'
                : 'bg-[#1A212B] border border-[#2B3644]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full transition-transform ${
                memory.memoryEnabled
                  ? 'translate-x-5 bg-[#E89D3C]'
                  : 'translate-x-0 bg-[#64748B]'
              }`}
            />
          </button>
        </div>

        {diagnostics && memory.memoryEnabled && (
          <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 font-mono text-[10px] text-[#9BBAC0]">
            {diagnostics.tunedMode === 'broad_100' ? (
              <span data-testid="feed-memory-metric-sort-notice">
                Metric sort active · Switch to Fresh Mix for 65/35 Feed Memory
              </span>
            ) : (
              <>
                <span data-testid="feed-memory-matched-slots">
                  Matched slots: {diagnostics.tasteGuidedCount}
                </span>
                <span data-testid="feed-memory-fresh-slots">
                  Fresh discovery slots: {diagnostics.explorationCount}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* 2. Inline + Add Niche / Keyword / Creator */}
      <form
        onSubmit={(e) => void handleSubmitAdd(e)}
        data-testid="feed-memory-add-form"
        className="rounded-[10px] border border-[#222B35] bg-[#0F141A] p-3 space-y-2.5"
      >
        <div className="flex flex-col gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
            Add preference manually
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {ADD_CATEGORY_OPTIONS.map((opt) => {
              const selected = addCategory === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`feed-memory-add-cat-${opt.id}`}
                  onClick={() => {
                    setAddCategory(opt.id);
                    setAddError(null);
                  }}
                  className={`min-h-[44px] min-w-[44px] md:min-h-[30px] px-2.5 rounded-[7px] font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1D4D57] text-[#F3F5F7] border border-[#2C6F7D]'
                      : 'bg-[#161D25] text-[#8D99A6] border border-[#222B35] hover:text-[#F3F5F7]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={addValue}
            onChange={(e) => {
              setAddValue(e.target.value);
              if (addError) setAddError(null);
            }}
            placeholder={activeAddOption.placeholder}
            aria-label={`Add ${activeAddOption.label.toLowerCase()} to Feed Memory`}
            data-testid="feed-memory-add-input"
            maxLength={64}
            className="flex-1 min-w-0 min-h-[44px] md:min-h-[38px] px-3 rounded-[8px] border border-[#26303B] bg-[#141A21] text-[16px] md:text-[13px] text-[#F3F5F7] placeholder:text-[#64748B] focus:outline-none focus:border-[#E89D3C]/60"
          />
          <button
            type="submit"
            disabled={isUpdating || !addValue.trim()}
            data-testid="feed-memory-add-submit"
            className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] md:min-h-[38px] px-3.5 rounded-[8px] border border-[#E89D3C]/50 bg-[#E89D3C]/15 hover:bg-[#E89D3C] text-[#FDE3C2] hover:text-[#0B0E11] font-body text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>

        {addError && (
          <p className="font-mono text-[11px] text-[#FCA5A5]" role="alert">
            {addError}
          </p>
        )}
      </form>

      {/* 3. Stored Niches & Topics */}
      <div className="space-y-1.5" data-testid="feed-memory-section-niches">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
            Stored Niches & Topics
          </span>
          <span className="font-mono text-[10px] text-[#64748B]">{memory.niches.length}</span>
        </div>
        {memory.niches.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {memory.niches.map((item) => (
              <span
                key={`niche:${item.key}`}
                data-testid={`feed-memory-chip-niche-${item.key}`}
                className="inline-flex items-center max-w-full rounded-[8px] bg-[#123138]/85 border border-[#1D4D57] pl-2.5 pr-0.5 text-[#CBE7EC]"
              >
                {item.source === 'pinned' && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#E89D3C] mr-1.5 shrink-0"
                    title="Pinned preference"
                  />
                )}
                <span className="font-mono text-[11px] truncate max-w-[200px] py-1">
                  {item.label}
                </span>
                <button
                  type="button"
                  data-testid={`feed-memory-remove-niche-${item.key}`}
                  aria-label={`Remove niche ${item.label}`}
                  disabled={isUpdating}
                  onClick={() => void onRemoveItem('niche', item.key)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[26px] md:min-h-[26px] ml-0.5 rounded-[6px] text-[#9BBAC0] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="font-body text-[11px] text-[#64748B]">No niches saved yet.</p>
        )}
      </div>

      {/* 4. Stored Keywords & Angles */}
      <div className="space-y-1.5" data-testid="feed-memory-section-keywords">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
            Stored Keywords & Angles
          </span>
          <span className="font-mono text-[10px] text-[#64748B]">{memory.keywords.length}</span>
        </div>
        {memory.keywords.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {memory.keywords.map((item) => (
              <span
                key={`keyword:${item.key}`}
                data-testid={`feed-memory-chip-keyword-${item.key}`}
                className="inline-flex items-center max-w-full rounded-[8px] bg-[#182029] border border-[#2A3542] pl-2.5 pr-0.5 text-[#E2E8F0]"
              >
                {item.source === 'pinned' && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#E89D3C] mr-1.5 shrink-0"
                    title="Pinned preference"
                  />
                )}
                <span className="font-mono text-[11px] truncate max-w-[200px] py-1">
                  {item.label}
                </span>
                <button
                  type="button"
                  data-testid={`feed-memory-remove-keyword-${item.key}`}
                  aria-label={`Remove keyword ${item.label}`}
                  disabled={isUpdating}
                  onClick={() => void onRemoveItem('keyword', item.key)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[26px] md:min-h-[26px] ml-0.5 rounded-[6px] text-[#8D99A6] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="font-body text-[11px] text-[#64748B]">No keywords saved yet.</p>
        )}
      </div>

      {/* 5. Preferred Formats */}
      {memory.formats.length > 0 && (
        <div className="space-y-1.5" data-testid="feed-memory-section-formats">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
              Preferred Formats
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">{memory.formats.length}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {memory.formats.map((item) => (
              <span
                key={`format:${item.key}`}
                data-testid={`feed-memory-chip-format-${item.key}`}
                className="inline-flex items-center max-w-full rounded-[8px] bg-[#1B232C] border border-[#2A3542] pl-2.5 pr-0.5 text-[#F3F5F7]"
              >
                <span className="font-mono text-[11px] truncate max-w-[180px] py-1">
                  {item.label}
                </span>
                <button
                  type="button"
                  data-testid={`feed-memory-remove-format-${item.key}`}
                  aria-label={`Remove format ${item.label}`}
                  disabled={isUpdating}
                  onClick={() => void onRemoveItem('format', item.key)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[26px] md:min-h-[26px] ml-0.5 rounded-[6px] text-[#8D99A6] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 6. Saved Creators */}
      {memory.creators.length > 0 && (
        <div className="space-y-1.5" data-testid="feed-memory-section-creators">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
              Saved Creators
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">{memory.creators.length}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {memory.creators.map((item) => (
              <span
                key={`creator:${item.handle}`}
                data-testid={`feed-memory-chip-creator-${item.handle}`}
                className="inline-flex items-center max-w-full rounded-[8px] bg-[#1C1914] border border-[#3B2E1C] pl-2.5 pr-0.5 text-[#FDE3C2]"
              >
                {item.source === 'pinned' && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#E89D3C] mr-1.5 shrink-0"
                    title="Pinned creator"
                  />
                )}
                <span className="font-mono text-[11px] truncate max-w-[180px] py-1">
                  @{item.handle}
                </span>
                <button
                  type="button"
                  data-testid={`feed-memory-remove-creator-${item.handle}`}
                  aria-label={`Remove creator @${item.handle}`}
                  disabled={isUpdating}
                  onClick={() => void onRemoveItem('creator', item.handle)}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[26px] md:min-h-[26px] ml-0.5 rounded-[6px] text-[#C9A87C] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5 md:w-3 md:h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {totalStoredItems === 0 && (
        <div className="rounded-[10px] border border-dashed border-[#26303B] bg-[#0F141A]/70 px-3 py-2.5">
          <p className="font-body text-[12px] leading-relaxed text-[#94A3B8]">
            Click <span className="text-[#F3F5F7] font-medium">More like this</span> on any Reel or
            add a topic above. VideoRadar remembers your choices permanently across logins until you
            remove an item.
          </p>
        </div>
      )}

      {/* 7. On-Camera Persona */}
      <div className="space-y-2 pt-1 border-t border-white/[0.06]" data-testid="feed-memory-section-persona">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#8D99A6]">
            <UserRound className="w-3 h-3 text-[#E89D3C]" aria-hidden="true" />
            On-Camera Persona
          </span>
          <span className="font-mono text-[10px] text-[#64748B]">Synced with Creator DNA</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CREATOR_ON_CAMERA_PERSONA_OPTIONS.map((opt) => {
            const active = normalizedPersona === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`feed-memory-persona-${opt.id}`}
                aria-pressed={active}
                disabled={!onChangeCreatorPersona}
                onClick={() => onChangeCreatorPersona?.(opt.id)}
                className={`min-h-[44px] min-w-[44px] md:min-h-[30px] md:min-w-0 px-2.5 rounded-[8px] font-mono text-[11px] transition-colors cursor-pointer disabled:cursor-default ${
                  active
                    ? 'bg-[#E89D3C]/18 border border-[#E89D3C]/55 text-[#FDE3C2] font-semibold'
                    : 'bg-[#161D25] border border-[#222B35] text-[#8D99A6] hover:text-[#F3F5F7]'
                }`}
              >
                {opt.shortLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const footerContent = (
    <div className="space-y-2.5">
      <p className="font-mono text-[10px] leading-relaxed text-[#8D99A6]">
        Saved to your account · Used permanently for future batches until you remove an item
      </p>

      {hasAnyClearableMemory && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!confirmClearStep ? (
            <button
              type="button"
              data-testid="feed-memory-clear-all-btn"
              disabled={isResetting}
              onClick={() => setConfirmClearStep(true)}
              className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 rounded-[8px] border border-[#2E3947] bg-[#161D25] hover:border-[#E89D3C]/50 hover:text-[#FDE3C2] text-[#CBD5E1] font-body text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              {isResetting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{isResetting ? 'Clearing...' : 'Clear All Memory'}</span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2 w-full justify-between rounded-[8px] border border-[#E89D3C]/45 bg-[#1E170D] px-2.5 py-2">
              <span className="font-body text-[12px] text-[#FDE3C2]">
                Clear all saved items?
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="feed-memory-cancel-clear-btn"
                  onClick={() => setConfirmClearStep(false)}
                  className="inline-flex items-center justify-center min-h-[44px] md:min-h-[32px] px-3 rounded-[7px] border border-white/[0.12] bg-[#141A21] text-[#CBD5E1] font-body text-[11px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="feed-memory-confirm-clear-btn"
                  disabled={isResetting}
                  onClick={() => void handleConfirmClear()}
                  className="inline-flex items-center justify-center min-h-[44px] md:min-h-[32px] px-3 rounded-[7px] bg-[#E89D3C] hover:bg-[#F1AE56] text-[#0B0E11] font-body text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isResetting ? 'Clearing...' : 'Confirm Clear'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        title="Feed Memory"
        subtitle={headerSubtitle}
        overlayId="videoradar-feed-memory"
        testId="videoradar-feed-memory-sheet"
        heightMode="tall"
        footerContent={footerContent}
      >
        <div className="px-4 py-3">{bodyContent}</div>
      </MobileSheet>
    );
  }

  return (
    <div
      data-testid="videoradar-feed-memory-drawer"
      role="dialog"
      aria-label="VideoRadar Feed Memory"
      className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[380px] sm:w-[420px] max-w-[calc(100vw-2rem)] max-h-[min(78vh,680px)] flex flex-col rounded-[14px] border border-[#222B35] bg-[#13181E] shadow-2xl z-40 overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-white/[0.06] shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#E89D3C] shrink-0" aria-hidden="true" />
            <h3 className="font-body text-[14px] font-semibold text-[#F3F5F7]">Feed Memory</h3>
          </div>
          <p className="font-mono text-[10px] text-[#8D99A6] mt-0.5 truncate">{headerSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Feed Memory"
          data-testid="feed-memory-close-btn"
          className="inline-flex items-center justify-center min-w-[32px] min-h-[32px] rounded-[7px] text-[#8D99A6] hover:text-[#F3F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5">{bodyContent}</div>

      <div className="px-4 py-3 border-t border-white/[0.06] bg-[#10151B] shrink-0">
        {footerContent}
      </div>
    </div>
  );
};
