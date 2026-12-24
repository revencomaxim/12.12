import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Lamp,
  Lightbulb,
  Play,
  Plus,
  RotateCcw,
  Square,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import type { LightingFixtureNode, LightingNodeKind } from '../types/script';
import {
  generateThreeMinuteSetupChecklist,
  kelvinToColorHex,
  LIGHTING_PRESETS,
} from '../utils/storyboardUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface LightingFloorplanCanvasProps {
  nodes: LightingFixtureNode[];
  presetName: string;
  onChangeNodes: (nodes: LightingFixtureNode[], nextPresetName?: string) => void;
  showChecklistDefault?: boolean;
  stacked?: boolean;
}

const NODE_KIND_LABELS: Record<LightingNodeKind, string> = {
  key: 'Key Light',
  fill: 'Fill / Negative',
  rim: 'Rim / Hair',
  practical: 'Practical Bulb',
  camera: 'Camera',
  subject: 'Subject',
  backdrop: 'Backdrop',
  prop: 'Prop',
};

export const LightingFloorplanCanvas: React.FC<LightingFloorplanCanvasProps> = ({
  nodes,
  presetName,
  onChangeNodes,
  showChecklistDefault = true,
  stacked = false,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => nodes[2]?.id ?? nodes[0]?.id ?? '');
  const [draggingId, setDraggingId] = useState<string | null>(null);

  // 3-Minute Solo Setup Timer + Interactive Checkboxes
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [checklistOpen, setChecklistOpen] = useState(showChecklistDefault);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId]
  );

  const checklist = useMemo(() => generateThreeMinuteSetupChecklist(nodes), [nodes]);
  const completedStepsCount = useMemo(
    () => checklist.filter((item) => checkedSteps[item.id]).length,
    [checklist, checkedSteps]
  );

  const updateNode = (nodeId: string, patch: Partial<LightingFixtureNode>) => {
    onChangeNodes(nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)));
  };

  const handleAddNode = (kind: LightingNodeKind) => {
    const defaults: Record<LightingNodeKind, Partial<LightingFixtureNode>> = {
      key: { x: 26, y: 58, rotationDeg: 55, kelvin: 5200, intensity: 80, beamAngleDeg: 55, modifier: '60cm Softbox' },
      fill: { x: 76, y: 60, rotationDeg: 305, kelvin: 5600, intensity: 25, beamAngleDeg: 75, modifier: 'Negative Flag / Bounce' },
      rim: { x: 78, y: 24, rotationDeg: 225, kelvin: 6200, intensity: 50, beamAngleDeg: 50, modifier: 'LED Tube' },
      practical: { x: 24, y: 22, rotationDeg: 145, kelvin: 2700, intensity: 55, beamAngleDeg: 95, modifier: '2700K Practical Bulb' },
      camera: { x: 50, y: 80, rotationDeg: 0, kelvin: 5600, intensity: 100, beamAngleDeg: 56, lensMm: 28, modifier: 'B-Cam Tripod' },
      subject: { x: 50, y: 45, rotationDeg: 180, kelvin: 5600, intensity: 100, beamAngleDeg: 45, modifier: 'Subject Mark' },
      backdrop: { x: 50, y: 12, rotationDeg: 180, kelvin: 3200, intensity: 30, beamAngleDeg: 90, modifier: 'Dark Matte Wall' },
      prop: { x: 64, y: 46, rotationDeg: 180, kelvin: 5600, intensity: 40, beamAngleDeg: 45, modifier: 'Desk / Monitor' },
    };
    const d = defaults[kind];
    const newNode: LightingFixtureNode = {
      id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind,
      label: NODE_KIND_LABELS[kind],
      x: d.x ?? 50,
      y: d.y ?? 50,
      rotationDeg: d.rotationDeg ?? 0,
      kelvin: d.kelvin ?? 5600,
      intensity: d.intensity ?? 70,
      beamAngleDeg: d.beamAngleDeg ?? 55,
      ...(d.lensMm ? { lensMm: d.lensMm } : {}),
      modifier: d.modifier ?? '',
      enabled: true,
    };
    onChangeNodes([...nodes, newNode], 'Custom Darkroom Rig');
    setSelectedNodeId(newNode.id);
  };

  const handleRemoveNode = (nodeId: string) => {
    const next = nodes.filter((n) => n.id !== nodeId);
    onChangeNodes(next);
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(next[0]?.id ?? '');
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = LIGHTING_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const stamped = preset.nodes.map((n, idx) => ({
      ...n,
      id: `preset-${preset.id}-${Date.now()}-${idx}`,
    }));
    onChangeNodes(stamped, preset.name);
    setSelectedNodeId(stamped[2]?.id ?? stamped[0]?.id ?? '');
  };

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement | SVGGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.max(6, Math.min(94, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(8, Math.min(92, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    return { x, y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId) return;
    const coords = getSvgCoords(e);
    if (!coords) return;
    updateNode(draggingId, { x: coords.x, y: coords.y });
  };

  const handlePointerUp = () => {
    if (draggingId) setDraggingId(null);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <div className="space-y-4" data-testid="lighting-floorplan-panel">
      {/* Preset Switcher Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">{t('visual:lightingFloorplan.topDownDarkroomLightingAmp')}</div>
          <div className="text-xs text-[#8CA0AB]">{t('visual:lightingFloorplan.activeRig')}<span className="text-[#F1F5F6] font-medium">{presetName}</span>{t('visual:lightingFloorplan.dragAnyLightOrCamera')}</div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {LIGHTING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleApplyPreset(preset.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                presetName === preset.name
                  ? 'bg-[#38bdf8] text-[#070B0E] border-[#38bdf8] font-semibold'
                  : 'bg-[#090F13] text-[#A2B3BC] border-[#24353F] hover:border-[#2BB3C0] hover:text-[#F1F5F6]'
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Interactive SVG Room Map + Selected Fixture Inspector */}
      <div
        className={`grid grid-cols-1 gap-4 items-start ${
          stacked ? '' : 'xl:grid-cols-12'
        }`}
      >
        <div
          className={`${
            stacked ? '' : 'xl:col-span-7'
          } bg-[#090F13] border border-[#1E2E37] rounded-lg p-3 space-y-2.5`}
        >
          <svg
            ref={svgRef}
            viewBox="0 0 100 100"
            data-testid="lighting-floorplan-svg"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="w-full aspect-[4/3] bg-[#070B0E] rounded-md border border-[#1A2830] touch-none select-none"
            role="img"
            aria-label={t('visual:lightingFloorplan.interactiveTopDownLightingAnd')}
          >
            {/* Room Architectural Grid */}
            {[20, 40, 60, 80].map((v) => (
              <React.Fragment key={v}>
                <line x1={v} y1="6" x2={v} y2="94" stroke="#16222A" strokeWidth="0.35" />
                <line x1="6" y1={v} x2="94" y2={v} stroke="#16222A" strokeWidth="0.35" />
              </React.Fragment>
            ))}

            {/* Room Perimeter & Orientation Labels */}
            <rect x="4" y="5" width="92" height="90" rx="2" fill="none" stroke="#24353F" strokeWidth="0.5" strokeDasharray="1.8 1.4" />
            <text x="50" y="9" textAnchor="middle" fill="#5B707B" fontSize="2.6" fontFamily="monospace">{t('visual:lightingFloorplan.backWallBackgroundDepth')}</text>
            <text x="50" y="93.5" textAnchor="middle" fill="#5B707B" fontSize="2.6" fontFamily="monospace">{t('visual:lightingFloorplan.cameraTripodLine')}</text>

            {/* Light Beams & Camera Lens FOV Cones */}
            {nodes.map((node) => {
              if (node.enabled === false) return null;
              if (node.kind === 'subject' || node.kind === 'backdrop' || node.kind === 'prop') {
                return null;
              }
              const rad = ((node.rotationDeg - 90) * Math.PI) / 180;
              const spreadDeg =
                node.kind === 'camera'
                  ? Math.max(20, Math.min(82, Math.round(1400 / (node.lensMm || 28))))
                  : node.beamAngleDeg || 55;
              const halfSpread = (spreadDeg * Math.PI) / 360;
              const length = node.kind === 'camera' ? 32 : 16 + (node.intensity / 100) * 18;

              const x1 = node.x + Math.cos(rad - halfSpread) * length;
              const y1 = node.y + Math.sin(rad - halfSpread) * length;
              const x2 = node.x + Math.cos(rad + halfSpread) * length;
              const y2 = node.y + Math.sin(rad + halfSpread) * length;

              const hex = node.kind === 'camera' ? '#2BB3C0' : kelvinToColorHex(node.kelvin);
              const opacity =
                node.kind === 'camera' ? 0.16 : Math.max(0.08, (node.intensity / 100) * 0.28);

              return (
                <polygon
                  key={`cone-${node.id}`}
                  points={`${node.x},${node.y} ${x1},${y1} ${x2},${y2}`}
                  fill={hex}
                  fillOpacity={opacity}
                  stroke={hex}
                  strokeOpacity={opacity + 0.15}
                  strokeWidth="0.35"
                />
              );
            })}

            {/* Interactive Draggable Nodes */}
            {nodes.map((node) => {
              const isSelected = selectedNode?.id === node.id;
              const isDisabled = node.enabled === false;
              const color =
                node.kind === 'camera'
                  ? '#2BB3C0'
                  : node.kind === 'subject'
                    ? '#F1F5F6'
                    : kelvinToColorHex(node.kelvin);

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                    setDraggingId(node.id);
                    (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {isSelected && (
                    <circle
                      r={node.kind === 'subject' ? 6.2 : 5.4}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="0.7"
                      strokeDasharray="1.5 1"
                    />
                  )}
                  <circle
                    r={node.kind === 'subject' ? 4.3 : 3.6}
                    fill={isDisabled ? '#1A2830' : '#0D1418'}
                    stroke={isDisabled ? '#4A5E69' : color}
                    strokeWidth={isSelected ? '1.1' : '0.8'}
                  />
                  <circle
                    r={node.kind === 'subject' ? 1.8 : 1.5}
                    fill={isDisabled ? '#4A5E69' : color}
                  />
                  <text
                    y="6.8"
                    textAnchor="middle"
                    fill={isSelected ? '#F1F5F6' : '#C6D4DB'}
                    fontSize="2.7"
                    fontWeight={isSelected ? '700' : '500'}
                  >
                    {node.label.slice(0, 18)}
                  </text>
                  <text
                    y="9.6"
                    textAnchor="middle"
                    fill="#7D939E"
                    fontSize="2.2"
                    fontFamily="monospace"
                  >
                    {node.kind === 'camera'
                      ? `${node.lensMm || 28}mm`
                      : node.kind === 'subject'
                        ? 'SUBJECT'
                        : `${node.kelvin}K · ${node.intensity}%`}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Add Fixture Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-mono text-[#7D939E] mr-1">{t('visual:lightingFloorplan.addNode')}</span>
            {(
              [
                { kind: 'key', label: 'Key', icon: Sun },
                { kind: 'fill', label: 'Fill', icon: Lightbulb },
                { kind: 'rim', label: 'Rim', icon: Lamp },
                { kind: 'practical', label: 'Practical', icon: Lamp },
                { kind: 'camera', label: 'Camera', icon: Camera },
                { kind: 'prop', label: 'Prop', icon: User },
              ] as const
            ).map(({ kind, label, icon: Icon }) => (
              <button
                key={kind}
                type="button"
                onClick={() => handleAddNode(kind)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#D7E2E7] bg-[#0D1418] hover:bg-[#14222A] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer transition-colors"
              >
                <Plus className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                <Icon className="w-3 h-3" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right Column: Selected Fixture Inspector */}
        <div
          className={`${
            stacked ? '' : 'xl:col-span-5'
          } bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-3.5`}
        >
          {selectedNode ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1A2830]">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                    {NODE_KIND_LABELS[selectedNode.kind]}
                  </span>
                  <h4 className="text-sm font-semibold text-[#F1F5F6]">{t('visual:lightingFloorplan.fixtureInspector')}</h4>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateNode(selectedNode.id, { enabled: selectedNode.enabled === false })
                    }
                    className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                      selectedNode.enabled !== false
                        ? 'bg-[#10242A] text-[#2BB3C0] border-[#2BB3C0]/50'
                        : 'bg-[#111B21] text-[#7D939E] border-[#24353F]'
                    }`}
                  >
                    {selectedNode.enabled !== false ? 'ON' : 'OFF'}
                  </button>
                  {selectedNode.kind !== 'subject' && (
                    <button
                      type="button"
                      aria-label={t('visual:auto.remove', { v1: selectedNode.label })}
                      onClick={() => handleRemoveNode(selectedNode.id)}
                      className="p-1.5 text-[#7D939E] hover:text-[#F87171] rounded border border-[#24353F] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="fixture-label-input" className="block text-[11px] font-medium text-[#A2B3BC] mb-1">{t('visual:lightingFloorplan.fixtureRigLabel')}</label>
                  <input
                    id="fixture-label-input"
                    type="text"
                    value={selectedNode.label}
                    onChange={(e) => updateNode(selectedNode.id, { label: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>

                <div>
                  <label htmlFor="fixture-modifier-input" className="block text-[11px] font-medium text-[#A2B3BC] mb-1">{t('visual:lightingFloorplan.modifierStandNote')}</label>
                  <input
                    id="fixture-modifier-input"
                    type="text"
                    value={selectedNode.modifier}
                    onChange={(e) => updateNode(selectedNode.id, { modifier: e.target.value })}
                    placeholder={t('visual:lightingFloorplan.eG60cmSoftboxGrid')}
                    className="w-full px-2.5 py-1.5 text-xs text-[#F1F5F6] bg-[#0D1418] border border-[#24353F] rounded focus:outline-none focus:border-[#2BB3C0]"
                  />
                </div>

                {/* Aim Angle Slider */}
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <label htmlFor="fixture-angle" className="text-[#A2B3BC]">{t('visual:lightingFloorplan.aimDirection')}</label>
                    <span className="font-mono tabular-nums text-[#2BB3C0]">
                      {Math.round(selectedNode.rotationDeg)}°
                    </span>
                  </div>
                  <input
                    id="fixture-angle"
                    type="range"
                    min={0}
                    max={359}
                    value={selectedNode.rotationDeg}
                    onChange={(e) =>
                      updateNode(selectedNode.id, { rotationDeg: Number(e.target.value) })
                    }
                    className="w-full accent-[#2BB3C0] cursor-pointer"
                  />
                </div>

                {selectedNode.kind === 'camera' ? (
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <label htmlFor="camera-lens-mm" className="text-[#A2B3BC]">{t('visual:lightingFloorplan.focalLengthFovCone')}</label>
                      <span className="font-mono tabular-nums text-[#38bdf8]">
                        {selectedNode.lensMm || 28}{t('visual:lightingFloorplan.mm')}</span>
                    </div>
                    <input
                      id="camera-lens-mm"
                      type="range"
                      min={16}
                      max={85}
                      step={1}
                      value={selectedNode.lensMm || 28}
                      onChange={(e) =>
                        updateNode(selectedNode.id, { lensMm: Number(e.target.value) })
                      }
                      className="w-full accent-[#38bdf8] cursor-pointer"
                    />
                  </div>
                ) : (
                  selectedNode.kind !== 'subject' && (
                    <>
                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <label htmlFor="fixture-kelvin" className="text-[#A2B3BC]">{t('visual:lightingFloorplan.colorTemperatureKelvin')}</label>
                          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#F1F5F6]">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/20"
                              style={{ backgroundColor: kelvinToColorHex(selectedNode.kelvin) }}
                            />
                            {selectedNode.kelvin}K
                          </span>
                        </div>
                        <input
                          id="fixture-kelvin"
                          type="range"
                          min={2200}
                          max={7500}
                          step={100}
                          value={selectedNode.kelvin}
                          onChange={(e) =>
                            updateNode(selectedNode.id, { kelvin: Number(e.target.value) })
                          }
                          className="w-full accent-[#38bdf8] cursor-pointer"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <label htmlFor="fixture-intensity" className="text-[#A2B3BC]">{t('visual:lightingFloorplan.power')}</label>
                            <span className="font-mono tabular-nums text-[#2BB3C0]">
                              {selectedNode.intensity}%
                            </span>
                          </div>
                          <input
                            id="fixture-intensity"
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={selectedNode.intensity}
                            onChange={(e) =>
                              updateNode(selectedNode.id, { intensity: Number(e.target.value) })
                            }
                            className="w-full accent-[#2BB3C0] cursor-pointer"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <label htmlFor="fixture-beam" className="text-[#A2B3BC]">{t('visual:lightingFloorplan.spread')}</label>
                            <span className="font-mono tabular-nums text-[#A2B3BC]">
                              {selectedNode.beamAngleDeg}°
                            </span>
                          </div>
                          <input
                            id="fixture-beam"
                            type="range"
                            min={20}
                            max={120}
                            step={5}
                            value={selectedNode.beamAngleDeg}
                            onChange={(e) =>
                              updateNode(selectedNode.id, { beamAngleDeg: Number(e.target.value) })
                            }
                            className="w-full accent-[#2BB3C0] cursor-pointer"
                          />
                        </div>
                      </div>
                    </>
                  )
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[#7D939E]">{t('visual:lightingFloorplan.clickAnyNodeOnThe')}</p>
          )}
        </div>
      </div>

      {/* 3-Minute Solo Setup Checklist & Live Timer */}
      <section
        aria-label={t('visual:lightingFloorplan.k3MinuteSoloShootSetup')}
        data-testid="three-minute-setup-checklist"
        className="bg-[#090F13] border border-[#1E2E37] rounded-lg p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setChecklistOpen((prev) => !prev)}
            className="text-left cursor-pointer"
          >
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">{t('visual:lightingFloorplan.k3MinuteSoloShootSetup2')}{completedStepsCount}/{checklist.length}{t('visual:lightingFloorplan.ready')}</div>
            <div className="text-xs text-[#8CA0AB]">{t('visual:lightingFloorplan.autoDerivedFromYourLive')}</div>
          </button>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums bg-[#070B0E] border border-[#24353F] rounded text-[#F1F5F6]">
              <Clock className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              {formatTimer(secondsLeft)}
            </span>
            <button
              type="button"
              onClick={() => setTimerRunning((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#070B0E] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded cursor-pointer"
            >
              {timerRunning ? (
                <>
                  <Square className="w-3 h-3" aria-hidden="true" />{t('visual:lightingFloorplan.pause')}</>
              ) : (
                <>
                  <Play className="w-3 h-3" aria-hidden="true" />{t('visual:lightingFloorplan.start300')}</>
              )}
            </button>
            <button
              type="button"
              aria-label={t('visual:lightingFloorplan.reset3MinuteSetupTimer')}
              onClick={() => {
                setTimerRunning(false);
                setSecondsLeft(180);
              }}
              className="p-1.5 text-[#8CA0AB] hover:text-[#F1F5F6] border border-[#24353F] rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {checklistOpen && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
            {checklist.map((item) => {
              const done = Boolean(checkedSteps[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    setCheckedSteps((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                  }
                  className={`flex items-start gap-2.5 p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                    done
                      ? 'bg-[#0B1E1A] border-[#34D399]/40 text-[#9FB8B0]'
                      : 'bg-[#0D1418] border-[#1E2E37] hover:border-[#2BB3C0]/60 text-[#F1F5F6]'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 ${
                      done
                        ? 'bg-[#34D399] border-[#34D399] text-[#070B0E]'
                        : 'border-[#334B57]'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={`text-xs font-semibold ${done ? 'line-through opacity-75' : ''}`}>
                      {item.stepNumber}. {item.label}
                    </div>
                    <div className="text-[11px] font-mono text-[#7D939E] truncate">
                      {item.spec}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
