import React from 'react';
import { SceneShot, SceneVibeId } from '../types/script';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SceneShotFramingVisualProps {
  shot: SceneShot;
  zoneName: string;
  vibe: SceneVibeId;
  showAiStill: boolean;
}

export const SceneShotFramingVisual: React.FC<SceneShotFramingVisualProps> = ({
  shot,
  zoneName,
  vibe,
  showAiStill,
}) => {
  useRequireNamespace('visual');
  const { t } = useLanguage();
  if (showAiStill && shot.aiConceptImageDataUrl) {
    return (
      <div className="relative w-full aspect-[9/16] rounded-xl overflow-hidden border border-zinc-700 bg-black">
        <img
          src={shot.aiConceptImageDataUrl}
          alt={shot.title}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-3">
          <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-300">
            [{shot.shotCode}] · {shot.timecode}
          </div>
          <div className="text-xs font-semibold text-white mt-0.5">{shot.title}</div>
          {shot.onScreenText && (
            <div className="mt-1.5 inline-block border border-white/40 bg-black/75 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
              {shot.onScreenText}
            </div>
          )}
        </div>
      </div>
    );
  }

  const isHeadFrame = shot.category === 'head-frame';
  const isLightFrame = shot.category === 'light-frame';
  const isDetail = shot.category === 'detail';
  const isWide = shot.category === 'wide' || shot.category === 'environment';
  const isImpossible = shot.isImpossibleAngle || shot.category === 'impossible';
  const lowerTrick = `${shot.foregroundTrick} ${shot.cameraPlacement}`.toLowerCase();
  const hasVerticalBars = /turnstile|bar|rack|pillar|column/.test(lowerTrick);
  const hasStackPlates = /stack|plate|machine|shutter/.test(lowerTrick);
  const hasRingLight = /ring|halo|starry|ceiling|clerestory/.test(
    `${shot.lightingDirection} ${shot.title}`.toLowerCase()
  );

  const bgAccent =
    vibe === 'clean-commercial'
      ? '#16181c'
      : vibe === 'late-night-contrast'
        ? '#050507'
        : '#0a0a0c';

  return (
    <div
      className="relative w-full aspect-[9/16] rounded-xl overflow-hidden border border-zinc-700"
      style={{ backgroundColor: bgAccent }}
    >
      <svg viewBox="0 0 180 320" className="w-full h-full block">
        <defs>
          <radialGradient id={`light-${shot.id}`} cx="50%" cy={isLightFrame ? '24%' : '35%'} r="65%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity={isLightFrame ? '0.32' : '0.16'} />
            <stop offset="65%" stopColor="#ffffff" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Lighting atmosphere */}
        <rect x="0" y="0" width="180" height="320" fill={`url(#light-${shot.id})`} />

        {/* Architectural perspective lines */}
        <line x1="0" y1="245" x2="90" y2="155" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1" />
        <line x1="180" y1="245" x2="90" y2="155" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1" />
        <line x1="0" y1="68" x2="90" y2="145" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
        <line x1="180" y1="68" x2="90" y2="145" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />

        {/* Rule of thirds framing grid */}
        <line x1="60" y1="0" x2="60" y2="320" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="3 4" />
        <line x1="120" y1="0" x2="120" y2="320" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="3 4" />
        <line x1="0" y1="106" x2="180" y2="106" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="3 4" />
        <line x1="0" y1="213" x2="180" y2="213" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="3 4" />

        {/* Light-frame halo / clerestory accent */}
        {(isLightFrame || hasRingLight) && (
          <g>
            <ellipse
              cx="90"
              cy="62"
              rx="42"
              ry="14"
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.8"
              strokeWidth="2"
            />
            <line x1="48" y1="62" x2="28" y2="240" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="4 4" />
            <line x1="132" y1="62" x2="152" y2="240" stroke="#ffffff" strokeOpacity="0.12" strokeDasharray="4 4" />
          </g>
        )}

        {/* Subject silhouette scaled to shot size */}
        {isDetail ? (
          <g>
            <rect x="48" y="116" width="84" height="88" rx="6" fill="#18181b" stroke="#e4e4e7" strokeWidth="1.5" />
            <line x1="48" y1="145" x2="132" y2="145" stroke="#71717a" strokeWidth="1" />
            <line x1="48" y1="175" x2="132" y2="175" stroke="#71717a" strokeWidth="1" />
            <circle cx="90" cy="160" r="9" fill="#ffffff" />
            <line x1="90" y1="160" x2="142" y2="160" stroke="#ffffff" strokeWidth="2.5" />
          </g>
        ) : isHeadFrame ? (
          <g>
            <circle cx="90" cy="112" r="28" fill="#1f1f23" stroke="#ffffff" strokeWidth="1.6" />
            <path d="M40 245 C42 182 62 162 90 162 C118 162 138 182 140 245" fill="#18181b" stroke="#a1a1aa" strokeWidth="1.4" />
            {/* Eye-line box */}
            <rect x="46" y="76" width="88" height="68" fill="none" stroke="#ffffff" strokeWidth="1.2" strokeDasharray="4 3" />
            <text x="50" y="72" fill="#ffffff" fontSize="7" fontFamily="monospace">{t('visual:sceneShotFraming.eyeLineLock')}</text>
          </g>
        ) : isWide ? (
          <g>
            <circle cx="90" cy="148" r="10" fill="#e4e4e7" />
            <path d="M74 226 L78 166 L102 166 L106 226" fill="#27272a" stroke="#e4e4e7" strokeWidth="1.2" />
            <line x1="16" y1="226" x2="164" y2="226" stroke="#71717a" strokeWidth="1" />
          </g>
        ) : (
          <g>
            <circle cx="90" cy="126" r="19" fill="#27272a" stroke="#ffffff" strokeWidth="1.4" />
            <path d="M52 248 C56 184 68 160 90 160 C112 160 124 184 128 248" fill="#1c1c20" stroke="#d4d4d8" strokeWidth="1.4" />
          </g>
        )}

        {/* Impossible / Through-Object Foreground Occlusion Framing */}
        {isImpossible && hasVerticalBars && (
          <g>
            <rect x="16" y="0" width="12" height="320" fill="#050507" stroke="#52525b" strokeWidth="1" />
            <rect x="152" y="0" width="12" height="320" fill="#050507" stroke="#52525b" strokeWidth="1" />
            <text x="90" y="28" textAnchor="middle" fill="#ffffff" fontSize="7.5" fontFamily="monospace">{t('visual:sceneShotFraming.foregroundFrameThrough')}</text>
          </g>
        )}
        {isImpossible && hasStackPlates && (
          <g>
            <rect x="0" y="218" width="180" height="16" fill="#050507" stroke="#71717a" strokeWidth="1" />
            <rect x="0" y="240" width="180" height="16" fill="#050507" stroke="#71717a" strokeWidth="1" />
            <rect x="0" y="42" width="180" height="14" fill="#050507" stroke="#52525b" strokeWidth="1" />
          </g>
        )}

        {/* Corner viewfinder brackets */}
        <path d="M12 24 L12 12 L24 12" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />
        <path d="M168 24 L168 12 L156 12" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />
        <path d="M12 296 L12 308 L24 308" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />
        <path d="M168 296 L168 308 L156 308" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.5" />

        {/* Top viewfinder telemetry */}
        <text x="20" y="26" fill="#e4e4e7" fontSize="8" fontFamily="monospace" fontWeight="700">
          {shot.shotCode} · {shot.category.toUpperCase()}
        </text>
        <text x="160" y="26" textAnchor="end" fill="#a1a1aa" fontSize="7.5" fontFamily="monospace">
          9:16
        </text>

        {/* Optional on-screen text safe zone preview */}
        {shot.onScreenText && (
          <g>
            <rect x="22" y="180" width="136" height="22" rx="3" fill="#09090b" fillOpacity="0.88" stroke="#ffffff" strokeOpacity="0.45" />
            <text x="90" y="194" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700" fontFamily="sans-serif">
              {shot.onScreenText.slice(0, 24)}
            </text>
          </g>
        )}

        {/* Bottom shot metadata bar */}
        <rect x="10" y="266" width="160" height="42" rx="5" fill="#09090b" fillOpacity="0.92" stroke="#27272a" />
        <text x="18" y="281" fill="#ffffff" fontSize="8" fontWeight="600">
          {zoneName.slice(0, 26)}
        </text>
        <text x="18" y="294" fill="#a1a1aa" fontSize="7" fontFamily="monospace">
          {shot.lensAndSettings.slice(0, 32)}
        </text>
        <text x="18" y="303" fill="#71717a" fontSize="6.5" fontFamily="monospace">
          F{shot.floor} · {shot.timecode}
        </text>
      </svg>
    </div>
  );
};
