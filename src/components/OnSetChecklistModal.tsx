import React, { useMemo, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { Check, MapPin, Sparkles, X } from 'lucide-react';
import { SceneLocation, ScenePlan } from '../types/script';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';

interface OnSetChecklistModalProps {
  plan: ScenePlan;
  location: SceneLocation;
  onToggleFilmed: (shotId: string) => void;
  onLocateOnMap: (shotId: string, zoneId: string) => void;
  onClose: () => void;
}

export const OnSetChecklistModal: React.FC<OnSetChecklistModalProps> = ({
  plan,
  location,
  onToggleFilmed,
  onLocateOnMap,
  onClose,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [remainingOnly, setRemainingOnly] = useState(false);
  const [floorFilter, setFloorFilter] = useState<'all' | 1 | 2>('all');

  const zoneMap = useMemo(
    () => new Map(location.zones.map((z) => [z.id, z])),
    [location.zones]
  );

  const filmedCount = useMemo(
    () => plan.shots.filter((s) => s.filmed).length,
    [plan.shots]
  );
  const progressPct = plan.shots.length > 0 ? Math.round((filmedCount / plan.shots.length) * 100) : 0;

  const visibleShots = useMemo(
    () =>
      plan.shots.filter((s) => {
        if (remainingOnly && s.filmed) return false;
        if (floorFilter !== 'all' && s.floor !== floorFilter) return false;
        return true;
      }),
    [plan.shots, remainingOnly, floorFilter]
  );

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="onset-checklist-modal" onForceClose={onClose} lockScroll>
    <div
      data-testid="onset-checklist-modal"
      className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} bg-[#050507]/95 flex flex-col pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] px-safe`}
    >
      {/* Top Bar */}
      <div className="border-b border-zinc-800 bg-[#09090b] px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-zinc-400">
            {t('studio:onSetChecklist.onSetShootChecklist')}{' '}{location.name}
          </div>
          <h2 className="text-lg sm:text-xl font-semibold text-white truncate mt-0.5">
            {plan.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-white hover:text-black transition-colors cursor-pointer"
          aria-label={t('studio:onSetChecklist.closeOnSetChecklist')}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Progress & Filter Bar */}
      <div className="border-b border-zinc-800 bg-[#0c0c0f] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-[220px] flex-1 max-w-md">
          <div className="text-sm font-mono font-semibold text-white tabular-nums shrink-0">
            {filmedCount} / {plan.shots.length}{' '}{t('studio:onSetChecklist.filmed')}
          </div>
          <div className="flex-1 h-2 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-white transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-xs font-mono text-zinc-400 tabular-nums">{progressPct}%</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(['all', 1, 2] as const).map((f) => (
            <button
              key={String(f)}
              type="button"
              onClick={() => setFloorFilter(f)}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                floorFilter === f
                  ? 'bg-white text-black'
                  : 'border border-zinc-800 text-zinc-300 hover:border-zinc-600'
              }`}
            >
              {f === 'all' ? t('studio:auto.allFloors') : t('studio:auto.floor', { v1: f })}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRemainingOnly((v) => !v)}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
              remainingOnly
                ? 'bg-[#ffffff] text-black font-semibold'
                : 'border border-zinc-800 text-zinc-300 hover:border-zinc-600'
            }`}
          >
            {t('studio:onSetChecklist.remainingOnly')}
          </button>
        </div>
      </div>

      {/* Checklist Cards */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-3">
          {visibleShots.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-[#0d0d10] p-10 text-center">
              <p className="text-base font-semibold text-white">{t('studio:onSetChecklist.allVisibleShotsCaptured')}</p>
              <p className="text-sm text-zinc-400 mt-1">
                {t('studio:onSetChecklist.toggleLdquoRemainingOnlyRdquoOff')}
              </p>
            </div>
          ) : (
            visibleShots.map((shot) => {
              const zone = zoneMap.get(shot.zoneId);
              return (
                <div
                  key={shot.id}
                  className={`rounded-2xl border p-4 transition-colors ${
                    shot.filmed
                      ? 'border-zinc-800 bg-[#0a0a0d] opacity-65'
                      : 'border-zinc-700 bg-[#111115]'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <button
                      type="button"
                      onClick={() => onToggleFilmed(shot.id)}
                      className={`min-w-[44px] min-h-[44px] rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        shot.filmed
                          ? 'bg-white border-white text-black'
                          : 'border-zinc-500 text-transparent hover:border-white'
                      }`}
                      aria-label={t('studio:auto.toggleFilmedForShot', { v1: shot.shotCode })}
                    >
                      <Check className="w-5 h-5" />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold text-white">
                            [{shot.shotCode}]
                          </span>
                          <h3
                            className={`text-base font-semibold ${
                              shot.filmed ? 'line-through text-zinc-400' : 'text-white'
                            }`}
                          >
                            {shot.title}
                          </h3>
                          {shot.isImpossibleAngle && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-sky-300">
                              <Sparkles className="w-3 h-3" />
                              {t('studio:onSetChecklist.impossible')}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-xs text-zinc-400 tabular-nums">
                          F{shot.floor} · {shot.timecode}
                        </span>
                      </div>

                      <div className="mt-1 text-xs text-zinc-400">
                        {zone?.name || t('studio:auto.floor', { v1: shot.floor })} · {shot.exerciseOrBeat}
                      </div>

                      <p className="mt-2.5 text-sm text-zinc-100 leading-relaxed">
                        {shot.cameraPlacement}
                      </p>

                      <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-300">
                          <span className="text-zinc-500 font-mono uppercase text-[10px] block">
                            {t('studio:onSetChecklist.lensSettings')}
                          </span>
                          {shot.lensAndSettings}
                        </div>
                        <div className="rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-300">
                          <span className="text-zinc-500 font-mono uppercase text-[10px] block">
                            {t('studio:onSetChecklist.soloRigTip')}
                          </span>
                          {shot.soloRigTip}
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-zinc-400 truncate">
                          {t('studio:onSetChecklist.light')}{' '}{shot.lightingDirection}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onLocateOnMap(shot.id, shot.zoneId);
                            onClose();
                          }}
                          className="shrink-0 min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-xs font-medium text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          {t('studio:onSetChecklist.locateOn3dMap')}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
    </OverlayPortal>
  );
};
