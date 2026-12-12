import React, { useId } from 'react';
import {
  CarouselDisplacementPreset,
  buildDisplacementOverlayPath,
} from '../utils/carouselDisplacementUtils';

interface DisplacementPresetThumbnailProps {
  preset: CarouselDisplacementPreset;
  size?: 'sm' | 'md';
}

export const DisplacementPresetThumbnail: React.FC<DisplacementPresetThumbnailProps> = ({
  preset,
  size = 'sm',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradientId = `disp-thumb-bg-${uid}`;
  const pathData = buildDisplacementOverlayPath(preset.overlayEffects, preset.scrimType);
  const { direction, displacementPreset } = preset.overlayEffects;

  const sizeClass = size === 'md' ? 'w-8 h-10' : 'w-6 h-7';

  // Directional CSS scrim fallback when preset has straight gradient ('none')
  const straightGradientAngle =
    direction === 'top'
      ? 'to top'
      : direction === 'left'
        ? 'to right'
        : direction === 'right'
          ? 'to left'
          : 'to bottom';

  return (
    <span
      data-testid={`displacement-thumb-${preset.id}`}
      className={`relative inline-block ${sizeClass} rounded overflow-hidden shrink-0 border border-white/25 bg-[#1B2832]`}
      aria-hidden="true"
    >
      {/* Miniature editorial photo scene so users see how the overlay shapes onto imagery */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#263947" />
            <stop offset="55%" stopColor="#4A6475" />
            <stop offset="100%" stopColor="#1B2832" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="100" height="100" fill={`url(#${gradientId})`} />
        {/* Warm sunlit accent + horizon silhouette for high contrast against both light & dark overlays */}
        <circle cx="72" cy="28" r="14" fill="#F28C28" fillOpacity="0.72" />
        <path
          d="M 0 68 L 28 46 L 56 62 L 82 40 L 100 58 L 100 100 L 0 100 Z"
          fill="#0F1921"
          fillOpacity="0.65"
        />

        {/* Overlay wave / displacement preview */}
        {pathData ? (
          <>
            <path
              d={pathData.svgPath}
              fill={preset.scrimColor}
              fillOpacity={Math.max(0.88, preset.scrimOpacity)}
            />
            {displacementPreset === 'ripple' && (
              <g fill="none" stroke={preset.accentText} strokeWidth="3.5" strokeOpacity="0.7">
                <path d="M 8 54 Q 30 42 50 54 T 92 54" />
                <path d="M 14 66 Q 34 56 50 66 T 86 66" strokeOpacity="0.45" />
              </g>
            )}
            {displacementPreset === 'glitch' && (
              <g>
                <path
                  d={pathData.svgPath}
                  fill="none"
                  stroke="#2BB3C0"
                  strokeWidth="4"
                  transform="translate(-3, -2)"
                  strokeOpacity="0.85"
                />
                <rect x="14" y="47" width="28" height="4" fill="#F28C28" fillOpacity="0.85" />
                <rect x="56" y="53" width="30" height="3.5" fill="#2BB3C0" fillOpacity="0.9" />
              </g>
            )}
            {displacementPreset === 'wavy' && (
              <path
                d="M 0 50 Q 25 36 50 50 T 100 50"
                fill="none"
                stroke={preset.accentText}
                strokeWidth="3"
                strokeOpacity="0.6"
              />
            )}
            {displacementPreset === 'liquid' && (
              <path
                d="M 0 54 C 24 34, 42 70, 66 44 C 80 30, 92 52, 100 46"
                fill="none"
                stroke={preset.accentText}
                strokeWidth="3.5"
                strokeOpacity="0.8"
              />
            )}
          </>
        ) : null}
      </svg>

      {!pathData && (
        <span
          className="absolute inset-0"
          style={{
            background: `linear-gradient(${straightGradientAngle}, rgba(0,0,0,0) 24%, ${preset.scrimColor} 66%, ${preset.scrimColor} 100%)`,
          }}
        />
      )}
    </span>
  );
};
