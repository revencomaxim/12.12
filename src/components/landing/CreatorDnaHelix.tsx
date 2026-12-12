import React, { useEffect, useRef, useState } from 'react';

interface DnaTraitItem {
  id: string;
  label: string;
  score: number;
  value: string;
  widthClass: string;
}

const DNA_TRAITS: DnaTraitItem[] = [
  {
    id: 'voice-tone',
    label: 'VOICE & TONE',
    score: 96,
    value: '"Direct · Grounded · Unfiltered"',
    widthClass: 'w-[96%]',
  },
  {
    id: 'storytelling-rhythm',
    label: 'STORYTELLING RHYTHM',
    score: 92,
    value: '"Visual Hooks · Cinematic Pacing"',
    widthClass: 'w-[92%]',
  },
  {
    id: 'perspective',
    label: 'PERSPECTIVE',
    score: 94,
    value: '"Real Process Over Shallow Hype"',
    widthClass: 'w-[94%]',
  },
  {
    id: 'signature-vibe',
    label: 'SIGNATURE VIBE',
    score: 98,
    value: '"Calm Authority · High Craft"',
    widthClass: 'w-[98%]',
  },
];

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  alpha: number;
}

interface HelixNode {
  x: number;
  y: number;
  z: number;
  color: 'amber' | 'pearl';
}

export const CreatorDnaHelix: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeTraitIdx, setActiveTraitIdx] = useState(0);

  // Cycle Identity Blueprint focus cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveTraitIdx((prev) => (prev + 1) % DNA_TRAITS.length);
    }, 2600);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  // 60fps 3D HTML5 Canvas double-helix with ResizeObserver + rAF cleanup
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let rafId: number | null = null;
    let phase = 0;
    const numPairs = 16;

    const particles: Particle[] = Array.from({ length: 18 }, (_, i) => ({
      x: ((i * 37) % 100) / 100,
      y: ((i * 53) % 100) / 100,
      r: (i % 3) * 0.45 + 0.6,
      vy: -(0.00035 + (i % 4) * 0.00018),
      alpha: 0.18 + (i % 5) * 0.08,
    }));

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = (animate: boolean) => {
      if (width <= 0 || height <= 0) return;

      ctx.clearRect(0, 0, width, height);

      // Ambient tungsten core glow
      const bgGrad = ctx.createRadialGradient(
        width / 2,
        height / 2,
        6,
        width / 2,
        height / 2,
        width * 0.65
      );
      bgGrad.addColorStop(0, 'rgba(245, 158, 11, 0.14)');
      bgGrad.addColorStop(1, 'rgba(11, 13, 16, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Drifting amber particles
      for (const p of particles) {
        if (animate) {
          p.y += p.vy;
          if (p.y < -0.05) {
            p.y = 1.05;
            p.x = (p.x + 0.37) % 1;
          }
        }
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(251, 191, 36, ${p.alpha})`;
        ctx.fill();
      }

      const cx = width / 2;
      const amp = Math.min(width * 0.28, 44);
      const topPad = 18;
      const usableH = Math.max(40, height - topPad * 2);

      const nodes: HelixNode[] = [];
      for (let i = 0; i < numPairs; i++) {
        const t = i / (numPairs - 1);
        const y = topPad + t * usableH;
        const angle = t * Math.PI * 3.1 + phase;

        const x1 = cx + Math.sin(angle) * amp;
        const z1 = Math.cos(angle);
        const x2 = cx + Math.sin(angle + Math.PI) * amp;
        const z2 = Math.cos(angle + Math.PI);

        const rungAlpha = 0.14 + 0.18 * Math.abs(Math.sin(angle));
        const rungGrad = ctx.createLinearGradient(x1, y, x2, y);
        rungGrad.addColorStop(0, `rgba(245, 158, 11, ${rungAlpha})`);
        rungGrad.addColorStop(0.5, `rgba(255, 255, 255, ${rungAlpha * 0.7})`);
        rungGrad.addColorStop(1, `rgba(248, 250, 252, ${rungAlpha})`);

        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.strokeStyle = rungGrad;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        nodes.push({ x: x1, y, z: z1, color: 'amber' });
        nodes.push({ x: x2, y, z: z2, color: 'pearl' });
      }

      nodes.sort((a, b) => a.z - b.z);

      for (const n of nodes) {
        const depth = (n.z + 1) / 2;
        const radius = 2.2 + depth * 3.2;
        const alpha = 0.3 + depth * 0.7;

        ctx.beginPath();
        ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
        if (n.color === 'amber') {
          ctx.fillStyle = `rgba(251, 191, 36, ${alpha})`;
          ctx.shadowColor = 'rgba(245, 158, 11, 0.85)';
          ctx.shadowBlur = 10 * depth;
        } else {
          ctx.fillStyle = `rgba(248, 250, 252, ${alpha * 0.9})`;
          ctx.shadowColor = 'rgba(248, 250, 252, 0.55)';
          ctx.shadowBlur = 8 * depth;
        }
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };

    updateSize();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateSize();
            if (prefersReduced) {
              drawFrame(false);
            }
          })
        : null;
    resizeObserver?.observe(container);

    if (prefersReduced) {
      drawFrame(false);
      return () => {
        resizeObserver?.disconnect();
      };
    }

    const renderLoop = () => {
      drawFrame(true);
      phase += 0.022;
      rafId = window.requestAnimationFrame(renderLoop);
    };

    rafId = window.requestAnimationFrame(renderLoop);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#0B0D10] p-4">
      <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
        {/* Left: 60fps 3D Double-Helix Canvas */}
        <div
          ref={containerRef}
          className="relative h-56 overflow-hidden rounded-lg border border-white/[0.06] bg-[#0A0B0F] sm:col-span-5"
        >
          <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
        </div>

        {/* Right: Animated Identity Blueprint Readout */}
        <div className="space-y-2.5 sm:col-span-7">
          {DNA_TRAITS.map((trait, idx) => {
            const isActive = idx === activeTraitIdx;
            return (
              <div
                key={trait.id}
                className={`rounded-lg border px-3.5 py-2.5 transition-all duration-300 ${
                  isActive
                    ? 'translate-x-1 border-amber-500/45 bg-amber-500/[0.08] shadow-[0_0_24px_-10px_rgba(245,158,11,0.45)]'
                    : 'border-white/[0.06] bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.1em] text-amber-400">
                    {trait.label}
                  </span>
                  <span className="font-mono text-[9.5px] text-emerald-400">{trait.score}%</span>
                </div>
                <div className="mt-0.5 text-xs font-medium text-[#F8FAFC]">{trait.value}</div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full ${trait.widthClass} rounded-full bg-gradient-to-r from-amber-500 to-amber-300`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live-Pulsing Footer Tag */}
      <div className="mt-3.5 flex items-center justify-center gap-2 border-t border-white/[0.06] pt-3 font-mono text-[10px] tracking-[0.12em] text-amber-300/90">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
        <span>CREATIVE IDENTITY LOCKED · INSPIRATION ADAPTED TO YOU</span>
      </div>
    </div>
  );
};
