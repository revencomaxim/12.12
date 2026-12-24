import React from 'react';
import type { LightingFixtureNode, StoryboardFrame } from '../types/script';
import { kelvinToColorHex } from '../utils/storyboardUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface StoryboardFrameVisualProps {
  frame: StoryboardFrame;
  lightingNodes?: LightingFixtureNode[];
  showSafeZones?: boolean;
  compact?: boolean;
  thumbnail?: boolean;
  className?: string;
}

export const StoryboardFrameVisual: React.FC<StoryboardFrameVisualProps> = ({
  frame,
  lightingNodes = [],
  showSafeZones = true,
  compact = false,
  thumbnail = false,
  className = '',
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  const keyLight = lightingNodes.find((n) => n.kind === 'key' && n.enabled !== false);
  const practicalLight = lightingNodes.find((n) => n.kind === 'practical' && n.enabled !== false);
  const rimLight = lightingNodes.find((n) => n.kind === 'rim' && n.enabled !== false);

  const keyHex = keyLight ? kelvinToColorHex(keyLight.kelvin) : '#E2EBEE';
  const keyOnRight = keyLight ? keyLight.x > 55 : false;
  const practicalHex = practicalLight ? kelvinToColorHex(practicalLight.kelvin) : '#38bdf8';
  const rimHex = rimLight ? kelvinToColorHex(rimLight.kelvin) : '#2BB3C0';

  const bgGradient =
    frame.framingMood === 'clean-daylight'
      ? 'from-[#162733] via-[#0E1920] to-[#070C10]'
      : frame.framingMood === 'darkroom-warm'
        ? 'from-[#1F1510] via-[#101012] to-[#070B0E]'
        : frame.framingMood === 'high-contrast'
          ? 'from-[#141A1F] via-[#0B1014] to-[#05080A]'
          : 'from-[#0E1E24] via-[#0A1216] to-[#070B0E]';

  const renderSubjectSvg = (strokeColor = '#D7E2E7', muted = false) => {
    const fillOpacity = muted ? 0.16 : 0.28;
    const strokeOpacity = muted ? 0.32 : 0.6;
    switch (frame.shotType) {
      case 'ECU':
        return (
          <g>
            <ellipse cx="90" cy="140" rx="56" ry="70" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
            <circle cx="72" cy="132" r="7" fill="none" stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
            <circle cx="108" cy="132" r="7" fill="none" stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
          </g>
        );
      case 'CU':
        return (
          <g>
            <ellipse cx="90" cy="128" rx="34" ry="44" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
            <path d="M36 226 C42 182, 138 182, 144 226 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
          </g>
        );
      case 'TOP_DOWN':
        return (
          <g>
            <rect x="28" y="88" width="124" height="132" rx="8" fill={strokeColor} fillOpacity={fillOpacity * 0.6} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" strokeDasharray="4 3" />
            <rect x="64" y="126" width="52" height="36" rx="5" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
            <circle cx="90" cy="144" r="11" fill="none" stroke={rimHex} strokeWidth="1.8" />
          </g>
        );
      case 'WS':
        return (
          <g>
            <line x1="18" y1="220" x2="162" y2="220" stroke={strokeColor} strokeOpacity="0.25" strokeWidth="1" />
            <circle cx="90" cy="118" r="13" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
            <path d="M68 218 L74 142 C78 135, 102 135, 106 142 L112 218 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
          </g>
        );
      case 'OTS':
        return (
          <g>
            <path d="M-8 250 C10 175, 58 178, 72 250 Z" fill="#070B0E" fillOpacity="0.88" stroke={strokeColor} strokeOpacity="0.35" strokeWidth="1.5" />
            <circle cx="116" cy="126" r="20" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
            <path d="M84 220 C88 164, 144 164, 148 220 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
          </g>
        );
      case 'POV':
        return (
          <g>
            <path d="M24 236 L58 166 L74 176 L50 236 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.3" />
            <path d="M156 236 L122 166 L106 176 L130 236 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.3" />
            <rect x="64" y="132" width="52" height="36" rx="4" fill="none" stroke={rimHex} strokeWidth="1.5" />
          </g>
        );
      case 'MS':
        return (
          <g>
            <circle cx="90" cy="114" r="19" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
            <path d="M52 226 C56 154, 124 154, 128 226 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.4" />
          </g>
        );
      case 'MCU':
      default:
        return (
          <g>
            <circle cx="90" cy="118" r="24" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
            <path d="M40 232 C46 164, 134 164, 140 232 Z" fill={strokeColor} fillOpacity={fillOpacity} stroke={strokeColor} strokeOpacity={strokeOpacity} strokeWidth="1.5" />
          </g>
        );
    }
  };

  return (
    <div
      className={`relative aspect-[9/16] w-full overflow-hidden rounded-md border border-[#24353F] bg-gradient-to-b ${bgGradient} select-none ${className}`}
    >
      {/* Optional AI-Generated Cinematic Still */}
      {frame.aiImageDataUrl ? (
        <img
          src={frame.aiImageDataUrl}
          alt={t('visual:auto.storyboardFrame', { v1: frame.beatIndex + 1, v2: frame.section })}
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        /* Live Parametric Darkroom 9:16 Framing & Lighting Simulation SVG */
        <svg
          viewBox="0 0 180 320"
          className="absolute inset-0 w-full h-full"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id={`key-${frame.id}`} cx={keyOnRight ? '85%' : '15%'} cy="35%" r="65%">
              <stop offset="0%" stopColor={keyHex} stopOpacity="0.28" />
              <stop offset="100%" stopColor={keyHex} stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`prac-${frame.id}`} cx="24%" cy="22%" r="32%">
              <stop offset="0%" stopColor={practicalHex} stopOpacity="0.42" />
              <stop offset="100%" stopColor={practicalHex} stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`rim-${frame.id}`} cx="84%" cy="26%" r="36%">
              <stop offset="0%" stopColor={rimHex} stopOpacity="0.3" />
              <stop offset="100%" stopColor={rimHex} stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Rule-of-Thirds Cinematography Grid */}
          <line x1="60" y1="0" x2="60" y2="320" stroke="#24353F" strokeOpacity="0.45" strokeWidth="0.6" />
          <line x1="120" y1="0" x2="120" y2="320" stroke="#24353F" strokeOpacity="0.45" strokeWidth="0.6" />
          <line x1="0" y1="106" x2="180" y2="106" stroke="#24353F" strokeOpacity="0.45" strokeWidth="0.6" />
          <line x1="0" y1="213" x2="180" y2="213" stroke="#24353F" strokeOpacity="0.45" strokeWidth="0.6" />

          {/* Split-Screen Hook Mode vs Single Frame */}
          {frame.splitScreenMode === 'top-bottom' ? (
            <>
              <rect x="0" y="0" width="180" height="160" fill="#182128" fillOpacity="0.65" />
              <g transform="translate(0, -45) scale(1, 0.72)">{renderSubjectSvg('#8CA0AB', true)}</g>
              <rect x="0" y="160" width="180" height="160" fill={`url(#key-${frame.id})`} />
              <rect x="0" y="160" width="180" height="160" fill={`url(#prac-${frame.id})`} />
              <g transform="translate(0, 95) scale(1, 0.72)">{renderSubjectSvg('#F1F5F6', false)}</g>
              <line x1="0" y1="160" x2="180" y2="160" stroke="#38bdf8" strokeWidth="2" />
            </>
          ) : frame.splitScreenMode !== 'none' ? (
            <>
              {/* Left Half: Raw / Flat / Before */}
              <rect x="0" y="0" width="90" height="320" fill="#182228" fillOpacity="0.55" />
              {/* Right Half: Graded / Cinematic / After */}
              <rect x="90" y="0" width="90" height="320" fill={`url(#key-${frame.id})`} />
              <rect x="90" y="0" width="90" height="320" fill={`url(#prac-${frame.id})`} />
              <rect x="90" y="0" width="90" height="320" fill={`url(#rim-${frame.id})`} />
              <circle cx="152" cy="72" r="8" fill={practicalHex} fillOpacity="0.4" />
              {renderSubjectSvg('#E2EBEE', false)}
              <line x1="90" y1="0" x2="90" y2="320" stroke="#38bdf8" strokeWidth="2" />
            </>
          ) : (
            <>
              <rect x="0" y="0" width="180" height="320" fill={`url(#key-${frame.id})`} />
              <rect x="0" y="0" width="180" height="320" fill={`url(#prac-${frame.id})`} />
              <rect x="0" y="0" width="180" height="320" fill={`url(#rim-${frame.id})`} />
              {/* Practical background bulb bokeh dot */}
              {practicalLight && (
                <circle cx="38" cy="68" r="10" fill={practicalHex} fillOpacity="0.32" />
              )}
              {renderSubjectSvg('#E2EBEE', false)}
            </>
          )}

          {/* Camera Movement Vector Indicator */}
          {frame.cameraMove === 'Push-In' && (
            <g stroke="#2BB3C0" strokeWidth="1.2" strokeOpacity="0.7" fill="none">
              <path d="M22 44 L36 58 M36 58 L28 58 M36 58 L36 50" />
              <path d="M158 44 L144 58 M144 58 L152 58 M144 58 L144 50" />
            </g>
          )}
          {(frame.cameraMove === 'Slide' || frame.cameraMove === 'Whip-Pan') && (
            <g stroke="#38bdf8" strokeWidth="1.3" strokeOpacity="0.75" fill="none">
              <path d="M48 256 L132 256 M122 250 L132 256 L122 262" />
            </g>
          )}
        </svg>
      )}

      {/* Split-Screen Labels (omitted in miniature thumbnail monitors to prevent collisions) */}
      {!thumbnail && frame.splitScreenMode !== 'none' && (
        <>
          <span
            className={`absolute ${
              frame.splitScreenMode === 'top-bottom' ? 'top-8 left-2' : 'top-8 left-1.5'
            } px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider bg-[#070B0E]/82 text-[#A2B3BC] border border-[#24353F] rounded`}
          >
            {frame.splitLeftLabel || 'BEFORE'}
          </span>
          <span
            className={`absolute ${
              frame.splitScreenMode === 'top-bottom' ? 'top-[52%] left-2' : 'top-8 right-1.5'
            } px-1.5 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider bg-[#070B0E]/82 text-[#38bdf8] border border-[#38bdf8]/50 rounded`}
          >
            {frame.splitRightLabel || 'AFTER'}
          </span>
        </>
      )}

      {/* Top HUD Metadata Strip */}
      <div className="absolute top-1.5 inset-x-1.5 flex items-center justify-between gap-1 pointer-events-none">
        <span className="px-1.5 py-0.5 text-[9px] font-mono font-semibold tabular-nums bg-[#070B0E]/85 text-[#F1F5F6] rounded border border-[#1E2E37]">
          {thumbnail ? `#${frame.beatIndex + 1}` : `#${frame.beatIndex + 1} · ${frame.shotType}`}
        </span>
        {!thumbnail && (
          <span className="px-1.5 py-0.5 text-[9px] font-mono bg-[#070B0E]/85 text-[#2BB3C0] rounded border border-[#1E2E37]">
            {frame.cameraMove}
          </span>
        )}
      </div>

      {/* Instagram Reels 9:16 Safe-Zone Guide Overlay */}
      {showSafeZones && !thumbnail && (
        <div className="absolute inset-0 pointer-events-none">
          {/* Right UI icon rail danger zone */}
          <div className="absolute right-1 bottom-14 w-6 h-24 border border-dashed border-[#38bdf8]/35 rounded-xs flex flex-col items-center justify-around py-1">
            <span className="w-2.5 h-2.5 rounded-full border border-[#38bdf8]/40" />
            <span className="w-2.5 h-2.5 rounded-full border border-[#38bdf8]/40" />
            <span className="w-2.5 h-2.5 rounded-full border border-[#38bdf8]/40" />
          </div>
          {/* Bottom caption danger zone */}
          <div className="absolute inset-x-1 bottom-1 h-11 border border-dashed border-[#2BB3C0]/35 rounded-xs bg-[#070B0E]/25 flex items-end px-1.5 pb-1">
            <span className="text-[8px] font-mono uppercase tracking-wider text-[#2BB3C0]/65">{t('visual:storyboardVisual.reelsCaptionSafeZone')}</span>
          </div>
        </div>
      )}

      {/* Live On-Screen Text Preview inside the Safe Title Zone */}
      {frame.onScreenText.trim() && (
        <div
          className={`absolute inset-x-1.5 ${
            thumbnail ? 'bottom-2' : compact ? 'bottom-12' : 'bottom-14'
          } flex justify-center pointer-events-none`}
        >
          <div className="px-1.5 py-0.5 bg-[#070B0E]/86 border border-[#38bdf8]/50 rounded text-center shadow-lg max-w-full">
            <p
              className={`font-display font-bold uppercase tracking-wide text-[#F1F5F6] leading-tight line-clamp-2 ${
                thumbnail ? 'text-[7px]' : compact ? 'text-[10px]' : 'text-xs'
              }`}
            >
              {frame.onScreenText}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
