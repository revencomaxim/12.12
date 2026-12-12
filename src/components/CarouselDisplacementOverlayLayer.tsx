import React, { useId } from 'react';
import { CarouselSlideDesign, hexToRgb } from '../utils/carouselPhotoUtils';
import {
  buildDirectionalCssScrim,
  buildDisplacementOverlayPath,
  computeOverlayTransformStyle,
  resolveOverlayEffects,
} from '../utils/carouselDisplacementUtils';

interface CarouselDisplacementOverlayLayerProps {
  design: CarouselSlideDesign;
  testIdPrefix?: string;
}

export const CarouselDisplacementOverlayLayer: React.FC<CarouselDisplacementOverlayLayerProps> = ({
  design,
  testIdPrefix = 'carousel-canvas',
}) => {
  const gradId = useId();
  const fx = resolveOverlayEffects(design);
  const cssBg = buildDirectionalCssScrim(design);
  const { opacity, color, type } = design.scrim;

  if (type === 'none' || opacity <= 0.01) return null;

  const transformStyle = computeOverlayTransformStyle(fx);
  const displacement = buildDisplacementOverlayPath(fx, type);
  const { r, g, b } = hexToRgb(color || '#070B0E');
  const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
  const headlineAccent =
    design.textLayers.find((l) => l.role === 'headline')?.accentColor || '#2BB3C0';

  if (displacement) {
    const gradCoords =
      fx.direction === 'top'
        ? { x1: 0, y1: 0, x2: 0, y2: 88 }
        : fx.direction === 'left'
          ? { x1: 0, y1: 0, x2: 88, y2: 0 }
          : fx.direction === 'right'
            ? { x1: 100, y1: 0, x2: 12, y2: 0 }
            : { x1: 0, y1: 100, x2: 0, y2: 12 };

    const strokeLinePath =
      displacement.points.length >= 3
        ? displacement.points
            .slice(1, -1)
            .map(([px, py], idx) => `${idx === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`)
            .join(' ')
        : '';

    return (
      <div
        data-testid={`${testIdPrefix}-scrim`}
        data-scrim-type={type}
        data-direction={fx.direction}
        data-stretch-x={fx.stretchX}
        data-stretch-y={fx.stretchY}
        data-curve-depth={fx.curveDepth}
        data-displacement-preset={fx.displacementPreset}
        className="absolute inset-0 pointer-events-none overflow-hidden"
      >
        <svg
          data-testid={`${testIdPrefix}-displacement-svg`}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="w-full h-full block"
          style={transformStyle}
        >
          <defs>
            <linearGradient
              id={gradId}
              gradientUnits="userSpaceOnUse"
              x1={gradCoords.x1}
              y1={gradCoords.y1}
              x2={gradCoords.x2}
              y2={gradCoords.y2}
            >
              <stop offset="0%" stopColor={`rgb(${r}, ${g}, ${b})`} stopOpacity={opacity} />
              <stop offset="56%" stopColor={`rgb(${r}, ${g}, ${b})`} stopOpacity={opacity * 0.95} />
              <stop
                offset="100%"
                stopColor={`rgb(${r}, ${g}, ${b})`}
                stopOpacity={fx.displacementPreset === 'glitch' ? opacity * 0.9 : opacity * 0.25}
              />
            </linearGradient>
          </defs>
          <path d={displacement.svgPath} fill={`url(#${gradId})`} />
          {fx.displacementPreset === 'ripple' && strokeLinePath && (
            <>
              <path
                d={strokeLinePath}
                fill="none"
                stroke={rgba(opacity * 0.42)}
                strokeWidth="0.65"
                transform={fx.direction === 'top' ? 'translate(0, 4.5)' : 'translate(0, -4.5)'}
              />
              <path
                d={strokeLinePath}
                fill="none"
                stroke={rgba(opacity * 0.24)}
                strokeWidth="0.45"
                transform={fx.direction === 'top' ? 'translate(0, 9)' : 'translate(0, -9)'}
              />
            </>
          )}
          {fx.displacementPreset === 'glitch' && strokeLinePath && (
            <path
              d={strokeLinePath}
              fill="none"
              stroke={headlineAccent}
              strokeOpacity={Math.min(0.65, opacity * 0.6)}
              strokeWidth="0.65"
            />
          )}
        </svg>
      </div>
    );
  }

  if (!cssBg) return null;

  return (
    <div
      data-testid={`${testIdPrefix}-scrim`}
      data-scrim-type={type}
      data-direction={fx.direction}
      data-stretch-x={fx.stretchX}
      data-stretch-y={fx.stretchY}
      data-curve-depth={fx.curveDepth}
      data-displacement-preset={fx.displacementPreset}
      className="absolute inset-0 pointer-events-none"
      style={{
        background: cssBg,
        ...transformStyle,
      }}
    />
  );
};
