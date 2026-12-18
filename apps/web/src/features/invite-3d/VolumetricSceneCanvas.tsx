// 60fps Volumetric 3D Clouds, God-Rays, 3D Perspective Particles & Epic Finale Portal.
// Uses pre-baked offscreen volumetric cloud sprites + 3D perspective projection on high-DPI 2D canvas
// so it runs silk-smooth on mobile GPUs, Android WebView, AND headless Chromium SwiftShader without ever crashing.
import { useEffect, useRef } from 'react';
import type { CloudLayerPalette, Invite3DTheme } from './themes';

export type InvitePhase = 'loading' | 'ready' | 'opening' | 'error' | 'invalid';

interface Props {
  theme: Invite3DTheme;
  phase: InvitePhase;
  tiltRef: React.MutableRefObject<{ x: number; y: number }>;
  reducedMotion: boolean;
  /** Hub control: draw the volumetric cloud layers + god-rays (default true). */
  cloudsAndRays?: boolean;
  /** Hub control: finale speed — 'fast' compresses the canvas finale to ~45% of its duration. */
  finaleIntensity?: 'cinematic' | 'fast';
}

interface CloudPuff {
  layer: 0 | 1 | 2;
  spriteIdx: number;
  x: number; // -0.6..1.6 normalized
  y: number; // 0..1 normalized
  z: number; // 0.3..1.4 depth scale
  speed: number;
  scaleX: number;
  scaleY: number;
  phaseOffset: number;
  side: -1 | 1; // parting direction during finale
}

interface Particle3D {
  x: number; // -1..1
  y: number; // -1..1
  z: number; // 0.1..2.0
  vx: number;
  vy: number;
  vz: number;
  size: number;
  alt: boolean;
  twinkle: number;
}

function rgba([r, g, b]: [number, number, number], a: number): string {
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

/** Pre-bakes a multi-lobe volumetric cloud sprite with warm top rim-light and atmospheric shadow belly. */
function makeCloudSprite(pal: CloudLayerPalette, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 190;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Soft shadow base belly
  for (let i = 0; i < 6; i++) {
    const cx = 80 + rand() * 200;
    const cy = 104 + rand() * 34;
    const rad = 52 + rand() * 44;
    const g = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
    g.addColorStop(0, rgba(pal.shadow, 0.52));
    g.addColorStop(0.6, rgba(pal.core, 0.24));
    g.addColorStop(1, rgba(pal.shadow, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mid volumetric body lobes
  for (let i = 0; i < 9; i++) {
    const cx = 68 + rand() * 224;
    const cy = 68 + rand() * 54;
    const rad = 42 + rand() * 46;
    const g = ctx.createRadialGradient(cx, cy - rad * 0.22, rad * 0.06, cx, cy, rad);
    g.addColorStop(0, rgba(pal.core, 0.42));
    g.addColorStop(0.55, rgba(pal.core, 0.16));
    g.addColorStop(1, rgba(pal.core, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Illuminated top rim-light highlights
  for (let i = 0; i < 6; i++) {
    const cx = 92 + rand() * 176;
    const cy = 48 + rand() * 34;
    const rad = 28 + rand() * 32;
    const g = ctx.createRadialGradient(cx, cy - rad * 0.28, 2, cx, cy, rad);
    g.addColorStop(0, rgba(pal.rim, 0.52));
    g.addColorStop(0.45, rgba(pal.rim, 0.18));
    g.addColorStop(1, rgba(pal.rim, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

export function VolumetricSceneCanvas({ theme, phase, tiltRef, reducedMotion, cloudsAndRays = true, finaleIntensity = 'cinematic' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<InvitePhase>(phase);
  const openingStartRef = useRef<number>(0);
  const cloudsRef = useRef<boolean>(cloudsAndRays);
  const finaleRef = useRef<'cinematic' | 'fast'>(finaleIntensity);
  cloudsRef.current = cloudsAndRays;
  finaleRef.current = finaleIntensity;

  useEffect(() => {
    phaseRef.current = phase;
    if (phase === 'opening') {
      openingStartRef.current = performance.now();
    }
  }, [phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    // Pre-bake 2 sprites per cloud layer (6 total) for crisp 60fps compositing
    const sprites: HTMLCanvasElement[][] = [0, 1, 2].map((layerIdx) => [
      makeCloudSprite(theme.cloudLayers[layerIdx]!, layerIdx * 10 + 1),
      makeCloudSprite(theme.cloudLayers[layerIdx]!, layerIdx * 10 + 2),
    ]);

    const compact = width < 520;
    const clouds: CloudPuff[] = [];
    const perLayer = compact ? [4, 4, 3] : [6, 5, 4];
    perLayer.forEach((count, layerIdx) => {
      const layer = layerIdx as 0 | 1 | 2;
      for (let i = 0; i < count; i++) {
        const x = (i / count) * 1.5 - 0.25 + (Math.random() - 0.5) * 0.2;
        const yBands = [
          [0.08, 0.36],
          [0.28, 0.68],
          [0.64, 0.96],
        ][layer]!;
        const y = yBands[0]! + Math.random() * (yBands[1]! - yBands[0]!);
        clouds.push({
          layer,
          spriteIdx: i % 2,
          x,
          y,
          z: 0.55 + layer * 0.35 + Math.random() * 0.2,
          speed: (0.008 + layer * 0.007) * (0.75 + Math.random() * 0.5) * (i % 2 === 0 ? 1 : 0.72),
          scaleX: (compact ? 0.95 : 1.18) + layer * 0.28 + Math.random() * 0.35,
          scaleY: (compact ? 0.85 : 1.0) + layer * 0.22 + Math.random() * 0.28,
          phaseOffset: Math.random() * Math.PI * 2,
          side: x < 0.5 ? -1 : 1,
        });
      }
    });

    const particleCount = compact ? 64 : 108;
    const particles: Particle3D[] = Array.from({ length: particleCount }, () => ({
      x: (Math.random() - 0.5) * 2.2,
      y: (Math.random() - 0.5) * 2.2,
      z: 0.15 + Math.random() * 1.85,
      vx: (Math.random() - 0.5) * 0.06,
      vy:
        theme.particleStyle === 'phoenix-embers'
          ? -(0.12 + Math.random() * 0.22)
          : theme.particleStyle === 'gold-dust'
            ? -(0.04 + Math.random() * 0.09)
            : (Math.random() - 0.5) * 0.05,
      vz: -(0.08 + Math.random() * 0.16),
      size: 1.1 + Math.random() * 2.6,
      alt: Math.random() > 0.62,
      twinkle: Math.random() * Math.PI * 2,
    }));

    let last = performance.now();

    const drawBeams = (t: number, cx: number, cy: number, openProgress: number) => {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      if (theme.beamGeometry === 'prism') {
        const count = 7;
        for (let i = 0; i < count; i++) {
          const angle = -Math.PI * 0.82 + (i / (count - 1)) * Math.PI * 0.64 + Math.sin(t * 0.35 + i) * 0.06;
          const spread = 0.09 + (i % 2) * 0.05 + openProgress * 0.14;
          const len = Math.max(width, height) * 1.25;
          const grad = ctx.createRadialGradient(cx, cy * 0.62, 10, cx, cy * 0.62, len * 0.88);
          const intensity = (0.14 + 0.06 * Math.sin(t * 0.9 + i * 1.4)) * (1 + openProgress * 1.8);
          grad.addColorStop(0, rgba(theme.beamSecondaryRgb, Math.min(0.65, intensity * 1.7)));
          grad.addColorStop(0.45, rgba(theme.beamRgb, Math.min(0.45, intensity)));
          grad.addColorStop(1, rgba(theme.beamRgb, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(cx, cy * 0.62);
          ctx.lineTo(cx + Math.cos(angle - spread) * len, cy * 0.62 + Math.sin(angle - spread) * len);
          ctx.lineTo(cx + Math.cos(angle + spread) * len, cy * 0.62 + Math.sin(angle + spread) * len);
          ctx.closePath();
          ctx.fill();
        }
      } else if (theme.beamGeometry === 'aurora') {
        for (let band = 0; band < 3; band++) {
          const yBase = height * (0.22 + band * 0.16);
          const grad = ctx.createLinearGradient(0, yBase - 110, width, yBase + 130);
          const a = (0.16 + band * 0.04) * (1 + openProgress * 1.6);
          grad.addColorStop(0, rgba(theme.beamRgb, 0));
          grad.addColorStop(0.32, rgba(theme.beamRgb, Math.min(0.55, a)));
          grad.addColorStop(0.65, rgba(theme.beamSecondaryRgb, Math.min(0.5, a * 0.92)));
          grad.addColorStop(1, rgba(theme.beamRgb, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, yBase);
          for (let x = 0; x <= width; x += 48) {
            const wave = Math.sin(x * 0.006 + t * (0.7 + band * 0.25) + band * 2) * (36 + band * 14);
            ctx.lineTo(x, yBase + wave);
          }
          ctx.lineTo(width, yBase + 150);
          ctx.lineTo(0, yBase + 150);
          ctx.closePath();
          ctx.fill();
        }
      } else if (theme.beamGeometry === 'spotlight') {
        const origins = [
          { x: width * 0.15, y: -40, targetX: cx + Math.sin(t * 0.5) * 90 },
          { x: width * 0.85, y: -40, targetX: cx - Math.cos(t * 0.45) * 90 },
          { x: cx, y: -60, targetX: cx + Math.sin(t * 0.35) * 40 },
        ];
        origins.forEach((o, idx) => {
          const grad = ctx.createLinearGradient(o.x, o.y, o.targetX, height * 0.92);
          const col = idx === 2 ? theme.beamSecondaryRgb : theme.beamRgb;
          const a = (0.18 + openProgress * 0.34);
          grad.addColorStop(0, rgba(col, Math.min(0.62, a * 1.4)));
          grad.addColorStop(0.55, rgba(col, Math.min(0.32, a * 0.6)));
          grad.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(o.x - 18, o.y);
          ctx.lineTo(o.x + 18, o.y);
          ctx.lineTo(o.targetX + 190 + openProgress * 120, height * 1.05);
          ctx.lineTo(o.targetX - 190 - openProgress * 120, height * 1.05);
          ctx.closePath();
          ctx.fill();
        });
      } else {
        // Phoenix radiant wing-light halo
        const r = Math.min(width, height) * (0.42 + openProgress * 0.55);
        const halo = ctx.createRadialGradient(cx, cy * 0.82, r * 0.08, cx, cy * 0.82, r * 1.45);
        halo.addColorStop(0, rgba(theme.beamSecondaryRgb, Math.min(0.75, 0.34 + openProgress * 0.45)));
        halo.addColorStop(0.45, rgba(theme.beamRgb, Math.min(0.45, 0.2 + openProgress * 0.25)));
        halo.addColorStop(1, rgba(theme.beamRgb, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy * 0.82, r * 1.45, 0, Math.PI * 2);
        ctx.fill();

        for (let w = -1; w <= 1; w += 2) {
          ctx.save();
          ctx.translate(cx, cy * 0.82);
          ctx.rotate(w * (0.32 + Math.sin(t * 0.8) * 0.06 - openProgress * 0.22));
          const wg = ctx.createLinearGradient(0, 0, w * width * 0.55, -height * 0.38);
          wg.addColorStop(0, rgba(theme.beamSecondaryRgb, 0.34 + openProgress * 0.3));
          wg.addColorStop(0.6, rgba(theme.beamRgb, 0.14));
          wg.addColorStop(1, rgba(theme.beamRgb, 0));
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.ellipse(w * width * 0.22, -height * 0.1, width * 0.28, height * 0.09, w * -0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.restore();
    };

    const drawFinalePortal = (cx: number, cy: number, p: number) => {
      if (p <= 0.001) return;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const maxR = Math.hypot(width, height) * 0.9;
      const eased = 1 - Math.pow(1 - p, 3);

      // Expanding 3D concentric portal rings
      for (let i = 0; i < 4; i++) {
        const ringP = Math.max(0, Math.min(1, eased * 1.25 - i * 0.12));
        if (ringP <= 0) continue;
        const rad = 36 + ringP * maxR * (0.72 + i * 0.14);
        ctx.strokeStyle = rgba(
          i % 2 === 0 ? theme.finaleFlashRgb : theme.beamRgb,
          Math.max(0, (1 - ringP * 0.72) * 0.85),
        );
        ctx.lineWidth = Math.max(1.5, (1 - ringP) * 14);
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Warm golden luxury portal zoom bloom
      const bloomR = 40 + eased * maxR * 1.15;
      const bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, bloomR);
      bloom.addColorStop(0, rgba([255, 252, 240], Math.min(0.96, eased * 1.15)));
      bloom.addColorStop(0.35, rgba(theme.finaleFlashRgb, Math.min(0.82, eased * 0.95)));
      bloom.addColorStop(0.75, rgba(theme.beamRgb, Math.min(0.45, eased * 0.55)));
      bloom.addColorStop(1, rgba(theme.beamRgb, 0));
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const t = now * 0.001;
      const isOpening = phaseRef.current === 'opening';
      const openProgress = isOpening
        ? Math.min(1, Math.max(0, (now - openingStartRef.current) / (finaleRef.current === 'fast' ? 540 : 1200)))
        : 0;

      const tiltX = tiltRef.current.x;
      const tiltY = tiltRef.current.y;
      const cx = width * 0.5 + tiltX * 26;
      const cy = height * 0.48 + tiltY * 18;

      // 1. Deep atmospheric sky
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, theme.skyStops[0]);
      sky.addColorStop(0.52, theme.skyStops[1]);
      sky.addColorStop(1, theme.skyStops[2]);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Subtle atmospheric zenith glow
      const zenith = ctx.createRadialGradient(cx, cy * 0.65, 10, cx, cy * 0.65, Math.max(width, height) * 0.72);
      zenith.addColorStop(0, rgba(theme.beamRgb, 0.16 + openProgress * 0.25));
      zenith.addColorStop(0.55, rgba(theme.beamRgb, 0.05));
      zenith.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = zenith;
      ctx.fillRect(0, 0, width, height);

      // 2. Volumetric god-rays behind mid/fore clouds (Hub: cloudsAndRays)
      if (cloudsRef.current) drawBeams(t, cx, cy, openProgress);

      // 3. Multi-layered 3D volumetric clouds with depth parallax & dramatic parting on finale
      const partOffset = Math.pow(openProgress, 1.8) * width * 0.82;
      for (const c of cloudsRef.current ? clouds : []) {
        if (!reducedMotion) {
          c.x += c.speed * dt * (1 + openProgress * 2.5);
          if (c.x > 1.45) c.x = -0.45;
        }
        const sprite = sprites[c.layer]![c.spriteIdx]!;
        const parallax = (c.layer + 1) * 18;
        const bob = reducedMotion ? 0 : Math.sin(t * (0.45 + c.layer * 0.15) + c.phaseOffset) * (6 + c.layer * 4);
        const drawW = sprite.width * c.scaleX * (width < 520 ? 0.82 : 1.12);
        const drawH = sprite.height * c.scaleY * (width < 520 ? 0.82 : 1.12);
        const px = c.x * width - tiltX * parallax + c.side * partOffset * (0.65 + c.layer * 0.35);
        const py = c.y * height - tiltY * (parallax * 0.65) + bob;

        ctx.save();
        ctx.globalAlpha = theme.cloudLayers[c.layer]!.opacity * Math.max(0.15, 1 - openProgress * 0.72);
        ctx.drawImage(sprite, px - drawW * 0.5, py - drawH * 0.5, drawW, drawH);
        ctx.restore();
      }

      // 4. 3D perspective particles (bokeh gold-dust, starlight, emerald sparks, phoenix embers)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const warpMul = 1 + Math.pow(openProgress, 1.5) * 14;
      for (const p of particles) {
        if (!reducedMotion) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt * warpMul;
          if (p.z <= 0.12) {
            p.z = 2.0;
            p.x = (Math.random() - 0.5) * 2.2;
            p.y = theme.particleStyle === 'phoenix-embers' ? 1.1 : (Math.random() - 0.5) * 2.2;
          }
          if (p.y < -1.25) p.y = 1.25;
          if (p.y > 1.25) p.y = -1.25;
          if (p.x < -1.25) p.x = 1.25;
          if (p.x > 1.25) p.x = -1.25;
        }

        const fov = 1.15 / p.z;
        const sx = cx + p.x * width * 0.44 * fov;
        const sy = cy + p.y * height * 0.44 * fov;
        if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

        const radius = Math.max(0.7, p.size * fov * 0.85);
        const tw = 0.62 + 0.38 * Math.sin(t * 2.8 + p.twinkle);
        const alpha = Math.min(0.95, (1.15 - p.z * 0.48) * tw);
        const rgb = p.alt ? theme.particleAltRgb : theme.particleRgb;

        if (openProgress > 0.12) {
          // 3D warp streak toward camera during finale
          const prevFov = 1.15 / (p.z + 0.14 * openProgress);
          const px2 = cx + p.x * width * 0.44 * prevFov;
          const py2 = cy + p.y * height * 0.44 * prevFov;
          ctx.strokeStyle = rgba(rgb, alpha * 0.9);
          ctx.lineWidth = Math.min(4, radius * 1.1);
          ctx.beginPath();
          ctx.moveTo(px2, py2);
          ctx.lineTo(sx, sy);
          ctx.stroke();
        } else {
          const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius * 3.1);
          g.addColorStop(0, rgba(rgb, alpha));
          g.addColorStop(0.45, rgba(rgb, alpha * 0.35));
          g.addColorStop(1, rgba(rgb, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(sx, sy, radius * 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      // 5. Epic 3D Finale Portal Bloom
      if (isOpening) {
        drawFinalePortal(cx, cy, openProgress);
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    if (reducedMotion) {
      renderFrame(performance.now());
    } else {
      rafId = requestAnimationFrame(renderFrame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [theme, reducedMotion, tiltRef]);

  return (
    <canvas
      ref={canvasRef}
      className="inv3d-canvas"
      aria-hidden="true"
      data-testid="invite-3d-canvas"
    />
  );
}
