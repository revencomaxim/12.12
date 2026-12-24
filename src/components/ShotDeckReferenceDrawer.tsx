import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckSquare,
  Film,
  Layers,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CameraMovementKind,
  CanvasBoardItem,
  CanvasChecklistTask,
  CanvasItemKind,
  ShotSizeCode,
  StoryboardBeatLane,
} from '../types/script';
import {
  SHOT_DECK_LENS_FILTERS,
  SHOT_DECK_MOOD_FILTERS,
  SHOT_DECK_REFERENCES,
  SHOT_DECK_SHOT_FILTERS,
  buildShotDeckPlateSvgDataUrl,
  filterShotDeckReferences,
  type ShotDeckMoodCategory,
  type ShotDeckReferencePlate,
} from '../utils/shotDeckReferences';
import { STORYBOARD_LANES } from '../utils/storyboardCanvasUtils';
import { ObsidianSelect } from './ObsidianSelect';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

export type InspectorDrawerTab = 'specs' | 'references';

interface ShotDeckReferenceDrawerProps {
  open: boolean;
  activeTab: InspectorDrawerTab;
  selectedCard: CanvasBoardItem | null;
  hasActiveFrame: boolean;
  boardTheme?: 'dark' | 'white';
  focusMode?: boolean;
  variant?: 'drawer' | 'dock';
  onChangeTab: (tab: InspectorDrawerTab) => void;
  onClose: () => void;
  onUpdateCard: (cardId: string, patch: Partial<CanvasBoardItem>) => void;
  onPinReferencePlate: (plate: ShotDeckReferencePlate) => void;
  onApplyReferenceLook: (plate: ShotDeckReferencePlate) => void;
  onPromoteCardToTimelineCue?: (card: CanvasBoardItem) => void;
}

const SHOT_SIZES: ShotSizeCode[] = ['ECU', 'CU', 'MCU', 'MS', 'WS', 'OTS', 'POV', 'TOP_DOWN'];
const CAMERA_MOVES: CameraMovementKind[] = [
  'Static',
  'Push-In',
  'Slide',
  'Handheld',
  'Whip-Pan',
  'Orbit',
];
const CARD_COLORS = ['#38bdf8', '#2BB3C0', '#38BDF8', '#34D399', '#7dd3fc', '#F87171'];

export const ShotDeckReferenceDrawer: React.FC<ShotDeckReferenceDrawerProps> = ({
  open,
  activeTab,
  selectedCard,
  hasActiveFrame,
  boardTheme = 'dark',
  focusMode = false,
  variant = 'drawer',
  onChangeTab,
  onClose,
  onUpdateCard,
  onPinReferencePlate,
  onApplyReferenceLook,
  onPromoteCardToTimelineCue,
}) => {
  useRequireNamespace('visual');
  const { t: tVis } = useLanguage();
  const isDock = variant === 'dock';
  const isWhite = !isDock && boardTheme === 'white';
  const [searchQuery, setSearchQuery] = useState('');
  const [shotFilter, setShotFilter] = useState<ShotSizeCode | 'ALL'>('ALL');
  const [moodFilter, setMoodFilter] = useState<ShotDeckMoodCategory | 'ALL'>('ALL');
  const [lensFilter, setLensFilter] = useState<'24mm' | '35mm' | '50mm' | '85mm' | 'ALL'>('ALL');
  const [newTaskText, setNewTaskText] = useState('');

  const filteredRefs = useMemo(
    () =>
      filterShotDeckReferences(SHOT_DECK_REFERENCES, {
        query: searchQuery,
        shotSize: shotFilter,
        lightingMood: moodFilter,
        lensMm: lensFilter,
      }),
    [searchQuery, shotFilter, moodFilter, lensFilter]
  );

  const plateThumbnails = useMemo(() => {
    const map = new Map<string, string>();
    for (const plate of SHOT_DECK_REFERENCES) {
      map.set(plate.id, buildShotDeckPlateSvgDataUrl(plate));
    }
    return map;
  }, []);

  if (!open) return null;

  const handleAddChecklistTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard) return;
    const text = newTaskText.trim();
    if (!text) return;
    const existing: CanvasChecklistTask[] = Array.isArray(selectedCard.checklistItems)
      ? selectedCard.checklistItems
      : [];
    const nextItems: CanvasChecklistTask[] = [
      ...existing,
      { id: `chk-${Date.now().toString(36)}`, text: text.slice(0, 140), done: false },
    ];
    onUpdateCard(selectedCard.id, {
      kind: 'checklist',
      checklistItems: nextItems,
    });
    setNewTaskText('');
  };

  const labelClass = isWhite
    ? 'block text-[11px] font-medium text-[#475569] mb-1'
    : 'block text-[11px] font-medium text-[#8CA0AB] mb-1';
  const inputClass = isWhite
    ? 'w-full px-2.5 py-1.5 text-xs text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0E7490]'
    : 'w-full px-2.5 py-1.5 text-xs text-[#F1F5F6] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]';
  const compactSelectClass = isWhite
    ? 'w-full px-2 py-1.5 text-xs text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded focus:outline-none focus:border-[#0E7490]'
    : 'w-full px-2 py-1.5 text-xs text-[#E2EBEE] bg-[#070B0E] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]';

  const innerBody = (
    <div className={isDock ? 'space-y-3' : 'flex-1 min-h-0 overflow-y-auto p-3.5 pb-10 space-y-4'}>
        {activeTab === 'specs' ? (
          !selectedCard ? (
            <div className={isDock ? 'py-4 px-3 flex flex-col sm:flex-row items-center justify-between gap-3 bg-[#070B0E] border border-[#1A2830] rounded-lg' : 'py-10 px-3 text-center space-y-2.5'}>
              <div className={isDock ? 'flex items-center gap-3 min-w-0' : 'space-y-2'}>
                <Layers className={`w-6 h-6 text-[#2BB3C0] opacity-75 shrink-0 ${isDock ? '' : 'mx-auto'}`} aria-hidden="true" />
                <div className={isDock ? 'text-left min-w-0' : 'space-y-1'}>
                  <p className={`text-xs font-medium ${isWhite ? 'text-[#0F172A]' : 'text-[#E2EBEE]'}`}>{tVis('visual:shotDeck.selectACardOnThe')}</p>
                  <p className={`text-xs leading-relaxed ${isWhite ? 'text-[#64748B]' : 'text-[#7D939E]'}`}>{tVis('visual:shotDeck.tapOrClickAnyMemo')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onChangeTab('references')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#38bdf8] border border-[#38bdf8]/40 rounded hover:border-[#38bdf8] cursor-pointer whitespace-nowrap shrink-0 ${
                  isWhite ? 'bg-[#FFF7ED]' : 'bg-[#16120D]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />{tVis('visual:shotDeck.browseShotdeckRefs')}</button>
            </div>
          ) : (
            <div
              className={isDock ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-start' : 'space-y-3.5'}
              data-testid="card-specs-editor"
            >
              <div>
                <label htmlFor="insp-card-title" className={labelClass}>{tVis('visual:shotDeck.cardTitle')}</label>
                <input
                  id="insp-card-title"
                  type="text"
                  value={selectedCard.title}
                  onChange={(e) => onUpdateCard(selectedCard.id, { title: e.target.value })}
                  className={`${inputClass} font-semibold`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="insp-card-kind" className={labelClass}>{tVis('visual:shotDeck.cardType')}</label>
                  <ObsidianSelect
                    id="insp-card-kind"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.cardType')}
                    value={selectedCard.kind}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        kind: val as CanvasItemKind,
                        ...(val === 'checklist' && !selectedCard.checklistItems?.length
                          ? {
                              checklistItems: [
                                { id: `chk-${Date.now()}`, text: 'Lock exposure & shutter', done: false },
                              ],
                            }
                          : {}),
                      })
                    }
                    options={[
                      { value: 'memo', label: 'Memo' },
                      { value: 'cue-card', label: 'Cue Card' },
                      { value: 'checklist', label: 'Checklist' },
                      { value: 'image', label: 'Reference Pin' },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="insp-card-lane" className={labelClass}>{tVis('visual:shotDeck.storyBeat')}</label>
                  <ObsidianSelect
                    id="insp-card-lane"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.storyBeat')}
                    value={selectedCard.lane || 'unsorted'}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        lane: val as StoryboardBeatLane,
                      })
                    }
                    options={[
                      ...STORYBOARD_LANES.map((lane) => ({
                        value: lane.id,
                        label: `${lane.indexLabel} ${lane.title}`,
                      })),
                      { value: 'unsorted', label: 'Unsorted' },
                    ]}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="insp-shot-size" className={labelClass}>{tVis('visual:shotDeck.shotSize')}</label>
                  <ObsidianSelect
                    id="insp-shot-size"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.shotSize')}
                    value={selectedCard.shotSize || ''}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        shotSize: (val || undefined) as ShotSizeCode | undefined,
                      })
                    }
                    options={[
                      { value: '', label: 'Auto' },
                      ...SHOT_SIZES.map((s) => ({ value: s, label: s })),
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="insp-lens-mm" className={labelClass}>{tVis('visual:shotDeck.lens')}</label>
                  <ObsidianSelect
                    id="insp-lens-mm"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.lens')}
                    value={selectedCard.lensMm || ''}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        lensMm: val || undefined,
                      })
                    }
                    options={[
                      { value: '', label: 'Any' },
                      ...SHOT_DECK_LENS_FILTERS.map((l) => ({ value: l, label: l })),
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="insp-linked-sec" className={labelClass}>{tVis('visual:shotDeck.cueSec')}</label>
                  <input
                    id="insp-linked-sec"
                    type="number"
                    min={0}
                    max={600}
                    step={0.5}
                    value={selectedCard.linkedSecond ?? 0}
                    onChange={(e) =>
                      onUpdateCard(selectedCard.id, {
                        linkedSecond: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className={`${compactSelectClass} font-mono tabular-nums ${
                      isWhite ? 'text-[#0E7490]' : 'text-[#2BB3C0]'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="insp-camera-move" className={labelClass}>{tVis('visual:shotDeck.cameraMove')}</label>
                  <ObsidianSelect
                    id="insp-camera-move"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.cameraMove')}
                    value={selectedCard.cameraMove || ''}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        cameraMove: (val || undefined) as CameraMovementKind | undefined,
                      })
                    }
                    options={[
                      { value: '', label: 'None' },
                      ...CAMERA_MOVES.map((m) => ({ value: m, label: m })),
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="insp-lighting-mood" className={labelClass}>{tVis('visual:shotDeck.lightingMood')}</label>
                  <ObsidianSelect
                    id="insp-lighting-mood"
                    size="sm"
                    ariaLabel={tVis('visual:ariaLabels.lightingMood')}
                    value={selectedCard.lightingMood || ''}
                    onChange={(val) =>
                      onUpdateCard(selectedCard.id, {
                        lightingMood: val || undefined,
                      })
                    }
                    options={[
                      { value: '', label: 'Unset' },
                      ...SHOT_DECK_MOOD_FILTERS.map((mood) => ({
                        value: mood,
                        label: mood,
                      })),
                    ]}
                  />
                </div>
              </div>

              <div>
                <span className={labelClass}>{tVis('visual:shotDeck.cardSizeOrDragBottom')}</span>
                <div className="grid grid-cols-4 gap-1 mb-2">
                  {[
                    { label: 'Compact', w: 192, h: 144 },
                    { label: 'Default', w: 232, h: 170 },
                    { label: 'Wide', w: 320, h: 208 },
                    { label: 'Poster', w: 384, h: 288 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        onUpdateCard(selectedCard.id, { width: preset.w, height: preset.h })
                      }
                      className={`px-1.5 py-1 text-[11px] rounded border cursor-pointer whitespace-nowrap ${
                        Math.abs((selectedCard.width || 232) - preset.w) <= 12 &&
                        Math.abs((selectedCard.height || 170) - preset.h) <= 12
                          ? isWhite
                            ? 'bg-[#E0F2FE] text-[#0E7490] border-[#0E7490]/60 font-medium'
                            : 'bg-[#13222B] text-[#2BB3C0] border-[#2BB3C0]/60 font-medium'
                          : isWhite
                            ? 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:text-[#0F172A]'
                            : 'bg-[#070B0E] text-[#8CA0AB] border-[#24353F] hover:text-[#E2EBEE]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="insp-card-width" className={`block text-[10px] font-mono mb-0.5 ${isWhite ? 'text-[#64748B]' : 'text-[#7D939E]'}`}>{tVis('visual:shotDeck.widthPx')}</label>
                    <input
                      id="insp-card-width"
                      data-testid="card-width-input"
                      type="number"
                      min={176}
                      max={640}
                      step={16}
                      value={Math.round(selectedCard.width || 232)}
                      onChange={(e) =>
                        onUpdateCard(selectedCard.id, {
                          width: Math.max(176, Math.min(640, Number(e.target.value) || 232)),
                        })
                      }
                      className={`${inputClass} font-mono tabular-nums py-1`}
                    />
                  </div>
                  <div>
                    <label htmlFor="insp-card-height" className={`block text-[10px] font-mono mb-0.5 ${isWhite ? 'text-[#64748B]' : 'text-[#7D939E]'}`}>{tVis('visual:shotDeck.heightPx')}</label>
                    <input
                      id="insp-card-height"
                      data-testid="card-height-input"
                      type="number"
                      min={120}
                      max={680}
                      step={16}
                      value={Math.round(selectedCard.height || 170)}
                      onChange={(e) =>
                        onUpdateCard(selectedCard.id, {
                          height: Math.max(120, Math.min(680, Number(e.target.value) || 170)),
                        })
                      }
                      className={`${inputClass} font-mono tabular-nums py-1`}
                    />
                  </div>
                </div>
              </div>

              <div>
                <span className={labelClass}>{tVis('visual:shotDeck.cardColorMarker')}</span>
                <div className="flex items-center gap-2">
                  {CARD_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={tVis('visual:auto.setCardAccent', { v1: hex })}
                      onClick={() => onUpdateCard(selectedCard.id, { accentColor: hex })}
                      className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                        selectedCard.accentColor === hex
                          ? isWhite
                            ? 'ring-2 ring-[#0F172A] scale-110'
                            : 'ring-2 ring-white scale-110'
                          : ''
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="insp-card-body" className={labelClass}>{tVis('visual:shotDeck.directorNotes')}</label>
                <textarea
                  id="insp-card-body"
                  rows={3}
                  value={selectedCard.body}
                  onChange={(e) => onUpdateCard(selectedCard.id, { body: e.target.value })}
                  className={`${inputClass} resize-none`}
                />
              </div>

              {/* Checklist Tasks Editor */}
              <div className={`pt-2 border-t space-y-2 ${isWhite ? 'border-[#E2E8F0]' : 'border-[#1A2830]'}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[11px] font-medium inline-flex items-center gap-1 ${isWhite ? 'text-[#334155]' : 'text-[#A2B3BC]'}`}>
                    <CheckSquare className="w-3.5 h-3.5 text-[#34D399]" aria-hidden="true" />{tVis('visual:shotDeck.actionChecklist')}</span>
                </div>
                {(selectedCard.checklistItems || []).map((task) => (
                  <div key={task.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={task.done}
                      aria-label={tVis('visual:auto.toggleTask', { v1: task.text })}
                      onChange={(e) =>
                        onUpdateCard(selectedCard.id, {
                          checklistItems: (selectedCard.checklistItems || []).map((t) =>
                            t.id === task.id ? { ...t, done: e.target.checked } : t
                          ),
                        })
                      }
                      className={`rounded text-[#34D399] ${isWhite ? 'border-[#CBD5E1] bg-white' : 'border-[#2A3B45] bg-[#070B0E]'}`}
                    />
                    <span
                      className={`flex-1 text-xs truncate ${
                        task.done ? 'line-through opacity-55' : isWhite ? 'text-[#0F172A]' : 'text-[#D7E2E7]'
                      }`}
                    >
                      {task.text}
                    </span>
                    <button
                      type="button"
                      aria-label={tVis('visual:auto.removeTask', { v1: task.text })}
                      onClick={() =>
                        onUpdateCard(selectedCard.id, {
                          checklistItems: (selectedCard.checklistItems || []).filter(
                            (t) => t.id !== task.id
                          ),
                        })
                      }
                      className={`p-0.5 hover:text-[#F87171] cursor-pointer ${isWhite ? 'text-[#64748B]' : 'text-[#6D828D]'}`}
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <form onSubmit={handleAddChecklistTask} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label={tVis('visual:shotDeck.addChecklistItem')}
                    value={newTaskText}
                    onChange={(e) => setNewTaskText(e.target.value)}
                    placeholder={tVis('visual:shotDeck.addPrepStep')}
                    className={`flex-1 min-w-0 px-2 py-1 text-xs border rounded focus:outline-none focus:border-[#2BB3C0] ${
                      isWhite
                        ? 'text-[#0F172A] bg-[#F8FAFC] border-[#CBD5E1]'
                        : 'text-[#E2EBEE] bg-[#070B0E] border-[#24353F]'
                    }`}
                  />
                  <button
                    type="submit"
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border rounded hover:border-[#2BB3C0] cursor-pointer whitespace-nowrap shrink-0 ${
                      isWhite
                        ? 'text-[#0E7490] bg-[#E0F2FE] border-[#0E7490]/45'
                        : 'text-[#E2EBEE] bg-[#13222B] border-[#2BB3C0]/45'
                    }`}
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />{tVis('visual:shotDeck.add')}</button>
                </form>
              </div>

              {onPromoteCardToTimelineCue && (
                <div className={`pt-2 border-t ${isWhite ? 'border-[#E2E8F0]' : 'border-[#1A2830]'}`}>
                  <button
                    type="button"
                    onClick={() => onPromoteCardToTimelineCue(selectedCard)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#49C7D4] rounded cursor-pointer whitespace-nowrap"
                  >
                    <Pin className="w-3.5 h-3.5" aria-hidden="true" />{tVis('visual:shotDeck.addToShootTimeline')}{selectedCard.linkedSecond ?? 0}s
                  </button>
                </div>
              )}
            </div>
          )
        ) : (
          /* ShotDeck-Style Visual Reference Library */
          <div className="space-y-3" data-testid="shotdeck-reference-library">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#6D828D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label={tVis('visual:shotDeck.searchShotdeckReferences')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tVis('visual:shotDeck.searchShotLensMoodB')}
                className={`w-full pl-8 pr-2.5 py-1.5 text-xs border rounded focus:outline-none focus:border-[#2BB3C0] ${
                  isWhite
                    ? 'text-[#0F172A] placeholder:text-[#94A3B8] bg-[#F8FAFC] border-[#CBD5E1]'
                    : 'text-[#F1F5F6] placeholder:text-[#5B707B] bg-[#070B0E] border-[#24353F]'
                }`}
              />
            </div>

            {/* Shot Size Filter Row */}
            <div className="space-y-1.5">
              <div className={`text-[11px] font-medium ${isWhite ? 'text-[#475569]' : 'text-[#7D939E]'}`}>{tVis('visual:shotDeck.shotSize')}</div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setShotFilter('ALL')}
                  className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer whitespace-nowrap ${
                    shotFilter === 'ALL'
                      ? isWhite
                        ? 'bg-[#E0F2FE] text-[#0F172A] border-[#0E7490]'
                        : 'bg-[#13222B] text-[#F1F5F6] border-[#2BB3C0]'
                      : isWhite
                        ? 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:text-[#0F172A]'
                        : 'bg-[#070B0E] text-[#8CA0AB] border-[#1E2E37] hover:text-[#E2EBEE]'
                  }`}
                >{tVis('visual:shotDeck.all')}</button>
                {SHOT_DECK_SHOT_FILTERS.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setShotFilter(sz)}
                    className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer whitespace-nowrap ${
                      shotFilter === sz
                        ? isWhite
                          ? 'bg-[#E0F2FE] text-[#0E7490] border-[#0E7490]'
                          : 'bg-[#13222B] text-[#2BB3C0] border-[#2BB3C0]'
                        : isWhite
                          ? 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:text-[#0F172A]'
                          : 'bg-[#070B0E] text-[#8CA0AB] border-[#1E2E37] hover:text-[#E2EBEE]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            {/* Mood & Lens Dropdowns */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="shotdeck-mood-filter" className={labelClass}>{tVis('visual:shotDeck.lightingMood')}</label>
                <ObsidianSelect
                  id="shotdeck-mood-filter"
                  size="sm"
                  ariaLabel={tVis('visual:ariaLabels.filterByLightingMood')}
                  value={moodFilter}
                  onChange={(val) => setMoodFilter(val as ShotDeckMoodCategory | 'ALL')}
                  options={[
                    { value: 'ALL', label: 'All Moods' },
                    ...SHOT_DECK_MOOD_FILTERS.map((m) => ({ value: m, label: m })),
                  ]}
                />
              </div>
              <div>
                <label htmlFor="shotdeck-lens-filter" className={labelClass}>{tVis('visual:shotDeck.lens')}</label>
                <ObsidianSelect
                  id="shotdeck-lens-filter"
                  size="sm"
                  ariaLabel={tVis('visual:ariaLabels.filterByLens')}
                  value={lensFilter}
                  onChange={(val) =>
                    setLensFilter(val as '24mm' | '35mm' | '50mm' | '85mm' | 'ALL')
                  }
                  options={[
                    { value: 'ALL', label: 'All Lenses' },
                    ...SHOT_DECK_LENS_FILTERS.map((l) => ({ value: l, label: l })),
                  ]}
                />
              </div>
            </div>

            <div className="text-[11px] font-mono tabular-nums text-[#7D939E]">
              {filteredRefs.length}{tVis('visual:shotDeck.referencePlates')}</div>

            {filteredRefs.length === 0 ? (
              <div className="py-8 text-center space-y-2 border border-[#1A2830] rounded-md bg-[#090F13]">
                <p className="text-xs text-[#8CA0AB]">{tVis('visual:shotDeck.noPlatesMatchTheseFilters')}</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setShotFilter('ALL');
                    setMoodFilter('ALL');
                    setLensFilter('ALL');
                  }}
                  className="px-2.5 py-1 text-xs text-[#2BB3C0] hover:underline cursor-pointer"
                >{tVis('visual:shotDeck.resetFilters')}</button>
              </div>
            ) : (
              <div className={isDock ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5' : 'space-y-3'}>
                {filteredRefs.map((plate) => (
                  <article
                    key={plate.id}
                    data-testid={`shotdeck-plate-${plate.id}`}
                    className={`rounded-md border overflow-hidden ${
                      isWhite ? 'border-[#CBD5E1] bg-white' : 'border-[#1E2E37] bg-[#070B0E]'
                    }`}
                  >
                    <img
                      src={plateThumbnails.get(plate.id)}
                      alt={plate.title}
                      className={`w-full ${isDock ? 'h-20' : 'h-28'} object-cover border-b ${
                        isWhite ? 'border-[#E2E8F0]' : 'border-[#1A2830]'
                      }`}
                    />
                    <div className="p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-mono tabular-nums ${isWhite ? 'text-[#475569]' : 'text-[#8CA0AB]'}`}>
                          {plate.shotSize} · {plate.lensMm} · {plate.cameraMove} · {plate.keyToFillRatio}
                        </span>
                        <div className="flex items-center gap-1 shrink-0" aria-label={tVis('visual:shotDeck.colorPalette')}>
                          {plate.paletteHexes.map((hex) => (
                            <span
                              key={hex}
                              className={`w-2.5 h-2.5 rounded-xs border ${isWhite ? 'border-slate-300' : 'border-white/15'}`}
                              style={{ backgroundColor: hex }}
                              title={hex}
                            />
                          ))}
                        </div>
                      </div>

                      <h4 className={`text-xs font-semibold leading-snug ${isWhite ? 'text-[#0F172A]' : 'text-[#F1F5F6]'}`}>
                        {plate.title}
                      </h4>
                      <p className={`text-[11px] leading-relaxed ${isWhite ? 'text-[#475569]' : 'text-[#8CA0AB]'}`}>
                        {plate.lightingRecipe}
                      </p>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => onPinReferencePlate(plate)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer whitespace-nowrap"
                        >
                          <Pin className="w-3 h-3" aria-hidden="true" />{tVis('visual:shotDeck.pinToCanvas')}</button>
                        {(selectedCard || hasActiveFrame) && (
                          <button
                            type="button"
                            onClick={() => onApplyReferenceLook(plate)}
                            className={`px-2.5 py-1.5 text-xs font-medium border rounded cursor-pointer whitespace-nowrap ${
                              isWhite
                                ? 'text-[#0E7490] bg-[#E0F2FE] hover:bg-[#BAE6FD] border-[#0E7490]/45'
                                : 'text-[#2BB3C0] bg-[#10242A] hover:bg-[#153139] border-[#2BB3C0]/45'
                            }`}
                          >{tVis('visual:shotDeck.applyLook')}</button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
    </div>
  );

  if (isDock) {
    return (
      <div
        aria-label={tVis('visual:shotDeck.storyboardCardInspectorAndShotdeck')}
        data-testid="storyboard-inspector-drawer"
      >
        {innerBody}
      </div>
    );
  }

  return (
    <aside
      aria-label={tVis('visual:shotDeck.storyboardCardInspectorAndShotdeck')}
      data-testid="storyboard-inspector-drawer"
      className={`shrink-0 border flex flex-col overflow-hidden transition-colors ${
        focusMode
          ? 'rounded-lg absolute inset-y-1.5 right-1.5 z-40 w-[min(328px,calc(100%-12px))] max-h-full shadow-2xl lg:static lg:w-[356px] lg:shadow-none lg:h-full'
          : 'w-full lg:w-[360px] h-full min-h-0 border-y-0 border-r-0 rounded-none'
      } ${
        isWhite ? 'bg-white border-[#CBD5E1]' : 'bg-[#0B1115] border-[#1E2E37]'
      }`}
    >
      {/* Top Tab Bar */}
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2.5 border-b ${
          isWhite ? 'border-[#E2E8F0] bg-[#F8FAFC]' : 'border-[#1A2830] bg-[#090F13]'
        }`}
      >
        <div
          className={`inline-flex items-center gap-1 border rounded-md p-0.5 ${
            isWhite ? 'bg-white border-[#CBD5E1]' : 'bg-[#070B0E] border-[#1E2E37]'
          }`}
          role="tablist"
          aria-label={tVis('visual:shotDeck.inspectorSections')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'specs'}
            data-testid="inspector-tab-specs"
            onClick={() => onChangeTab('specs')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'specs'
                ? isWhite
                  ? 'bg-[#E0F2FE] text-[#0F172A] border border-[#0E7490]/45'
                  : 'bg-[#13222B] text-[#F1F5F6] border border-[#2BB3C0]/45'
                : isWhite
                  ? 'text-[#64748B] hover:text-[#0F172A]'
                  : 'text-[#8CA0AB] hover:text-[#E2EBEE]'
            }`}
          >
            <Camera className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
            <span>{tVis('visual:shotDeck.cardSpecs')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'references'}
            data-testid="inspector-tab-references"
            onClick={() => onChangeTab('references')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'references'
                ? isWhite
                  ? 'bg-[#FFF7ED] text-[#0F172A] border border-[#38bdf8]/60'
                  : 'bg-[#13222B] text-[#F1F5F6] border border-[#38bdf8]/45'
                : isWhite
                  ? 'text-[#64748B] hover:text-[#0F172A]'
                  : 'text-[#8CA0AB] hover:text-[#E2EBEE]'
            }`}
          >
            <Film className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
            <span>{tVis('visual:shotDeck.shotdeckRefs')}</span>
          </button>
        </div>

        <button
          type="button"
          aria-label={tVis('visual:shotDeck.closeInspectorDrawer')}
          onClick={onClose}
          className={`p-1.5 rounded cursor-pointer shrink-0 ${
            isWhite
              ? 'text-[#64748B] hover:text-[#0F172A] hover:bg-[#E2E8F0]'
              : 'text-[#7D939E] hover:text-[#F1F5F6] hover:bg-[#132028]'
          }`}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {innerBody}
    </aside>
  );
};
