// The 3D phoenix stage: static art paints instantly (it is the LCP image, also inlined by the
// Pages Function on "/"), the WebGL scene is fetched only after first paint + idle, only on capable devices,
// and cross-fades over the art once its first frame is drawn. Any failure keeps the art.
import { useEffect, useRef, useState } from 'react';
import { can3D, whenIdle } from './capable';
import type { Stage } from './stage';

export function Stage3D({ className = '', label }: { className?: string; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!can3D()) return;
    let dead = false;
    const cancel = whenIdle(() => {
      void import('./stage').then(({ mountStage }) => {
        if (dead || !canvas.current) return;
        return mountStage(canvas.current, {
          onReady: () => !dead && setLive(true),
          onSlow: () => { stage.current?.destroy(); stage.current = null; setLive(false); },
          // the painted phoenix turns with the particle phoenix: particles sit at different depths, so they drift like a hologram
          onTurn: (rx, ry) => { const b = box.current; if (b) { b.style.setProperty('--srx', `${rx.toFixed(3)}rad`); b.style.setProperty('--sry', `${(-ry).toFixed(3)}rad`); } },
        }).then((s) => {
          if (dead) { s.destroy(); return; }
          stage.current = s;
        });
      }).catch(() => { /* keep the static art */ });
    }, 2000);
    return () => { dead = true; cancel(); stage.current?.destroy(); stage.current = null; };
  }, []);
  return (
    <div ref={box} className={`s3d-stage ${live ? 'is-live' : ''} ${className}`} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <picture>
        <source type="image/webp" srcSet="/art/phoenix-stage-480.webp 480w, /art/phoenix-stage-640.webp 640w, /art/phoenix-stage-960.webp 960w" sizes="(max-width: 767px) 50vw, 440px" />
        <img className="s3d-art" src="/art/phoenix-stage-480.webp" alt="" width={480} height={480} decoding="async" fetchPriority="high" />
      </picture>
      <canvas ref={canvas} className="s3d-canvas" />
    </div>
  );
}
