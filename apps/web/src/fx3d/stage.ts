// «العنقاء الحيّة» — Safqa's own 3D hero (raw WebGL, zero dependencies, ~6 KB).
// The phoenix from the logo is rebuilt from ~3,000 gold particles sampled from the real mark,
// with depth taken from its brightness, a slowly orbiting gold coin-ring and rising embers.
// It assembles itself on load, follows your finger / mouse, bursts into embers on tap,
// and a "price glint" sweeps across it. Pauses off-screen and in hidden tabs.
// No eval, no innerHTML: safe under the site's Trusted Types + strict CSP.

const VS = `
attribute vec3 aPos; attribute vec3 aFrom; attribute vec3 aCol; attribute vec4 aMeta; // meta: kind, seed, size, phase
uniform float uT, uIntro, uBurst, uDpr, uAspect, uScale; uniform vec2 uRot; uniform vec2 uShift;
varying vec3 vCol; varying float vA;
mat3 rotY(float a){float c=cos(a),s=sin(a);return mat3(c,0.,-s, 0.,1.,0., s,0.,c);}
mat3 rotX(float a){float c=cos(a),s=sin(a);return mat3(1.,0.,0., 0.,c,s, 0.,-s,c);}
mat3 rotZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0., -s,c,0., 0.,0.,1.);}
void main(){
  float kind=aMeta.x, seed=aMeta.y, ph=aMeta.w;
  vec3 p=aPos; float a=1.0;
  if(kind<0.5){ // phoenix: assemble from a cloud, then breathe
    float e=clamp(uIntro*1.25-seed*0.25,0.,1.); e=1.-pow(1.-e,3.);
    p=mix(aFrom,aPos,e);
    p+=vec3(sin(uT*1.3+ph)*0.006, cos(uT*1.1+ph)*0.008, sin(uT*0.9+ph*2.)*0.02);
    p+=normalize(aPos+vec3(0.001))*uBurst*(0.25+seed*0.5);
    a=0.55+0.45*e;
  } else if(kind<1.5){ // coin ring: orbit
    p=rotZ(uT*0.12)*p; p.z+=sin(uT*0.8+ph)*0.03;
    a=0.35+0.3*sin(uT*2.+ph*3.);
  } else { // embers: rise and sway, loop forever
    float sp=0.06+seed*0.09; float y=mod(aPos.y+uT*sp+uBurst*0.4,2.6)-1.3;
    p=vec3(aPos.x+sin(uT*0.7+ph)*0.08, y, aPos.z);
    a=smoothstep(-1.3,-0.9,y)*(1.-smoothstep(0.6,1.3,y))*0.9;
  }
  p=rotX(uRot.x)*rotY(uRot.y)*p;
  p.xy+=uShift;
  float z=p.z+2.6; // camera distance
  vec2 sp2=p.xy*uScale/(z*0.385);
  gl_Position=vec4(sp2.x/uAspect, sp2.y, 0., 1.);
  gl_PointSize=aMeta.z*uDpr*(2.6/z)*(1.+uBurst*0.6);
  float glint=smoothstep(0.08,0.,abs(dot(aPos.xy,vec2(0.8,0.6))-(mod(uT*0.35,3.2)-1.6)));
  vCol=aCol*(1.0+glint*1.4)+vec3(glint*0.35);
  vA=a*(0.75+0.25*sin(uT*3.+ph*7.));
}`;
const FS = `
precision mediump float; varying vec3 vCol; varying float vA;
void main(){ vec2 d=gl_PointCoord-0.5; float r=dot(d,d); if(r>0.25) discard; float a=exp(-r*14.)*vA; gl_FragColor=vec4(min(vCol,vec3(1.))*a, a); }`;

/** QA switch (?fx3d=1): always run the scene, skip the slow-device fallback (screen recordings on software GL). */
const FORCE = typeof location !== 'undefined' && /[?&]fx3d=1\b/.test(location.search);

export interface Stage { destroy(): void; burst(): void; }

async function samplePhoenix(src: string, n: number): Promise<{ pos: number[]; col: number[] }> {
  const img = new Image(); img.decoding = 'async'; img.src = src; await img.decode();
  const S = 150; const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) throw new Error('2d');
  g.drawImage(img, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data; const cand: number[] = [];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4; const r = d[i]!, gg = d[i + 1]!, b = d[i + 2]!, al = d[i + 3]!;
    const lum = (0.3 * r + 0.59 * gg + 0.11 * b) / 255;
    if (al > 120 && lum > 0.32 && r > b * 1.25) cand.push(x, y, i); // gold / fire pixels only (skip the black disk)
  }
  const pos: number[] = [], col: number[] = []; const k = cand.length / 3;
  for (let j = 0; j < n; j++) {
    const m = Math.floor(Math.random() * k) * 3; const x = cand[m]!, y = cand[m + 1]!, i = cand[m + 2]!;
    const r = d[i]! / 255, gg = d[i + 1]! / 255, b = d[i + 2]! / 255; const lum = 0.3 * r + 0.59 * gg + 0.11 * b;
    pos.push((x + Math.random() - S / 2) / (S / 2), -(y + Math.random() - S / 2) / (S / 2), (lum - 0.55) * 0.5 + (Math.random() - 0.5) * 0.06);
    col.push(Math.min(1, r * 1.15), Math.min(1, gg * 1.05), b * 0.8);
  }
  return { pos, col };
}

export async function mountStage(canvas: HTMLCanvasElement, opts: { onReady?: () => void; onTurn?: (rx: number, ry: number) => void; onSlow?: () => void; compact?: boolean } = {}): Promise<Stage> {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('webgl');
  const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader'); return o; };
  const prog = gl.createProgram()!; gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
  gl.useProgram(prog);

  const small = opts.compact || innerWidth < 600;
  const N_PH = small ? 2600 : 4200, N_RING = small ? 420 : 700, N_EMB = small ? 160 : 260;
  const ph = await samplePhoenix('/brand/safqa-mark-512.webp', N_PH);
  const total = N_PH + N_RING + N_EMB;
  const pos = new Float32Array(total * 3), from = new Float32Array(total * 3), col = new Float32Array(total * 3), meta = new Float32Array(total * 4);
  const rnd = Math.random;
  for (let i = 0; i < total; i++) {
    let kind = 0, size = 0;
    if (i < N_PH) { pos.set(ph.pos.slice(i * 3, i * 3 + 3), i * 3); col.set(ph.col.slice(i * 3, i * 3 + 3), i * 3); size = 2.6 + rnd() * 3.2; }
    else if (i < N_PH + N_RING) { kind = 1; const a = rnd() * Math.PI * 2, r = 0.9 + (rnd() - 0.5) * 0.05; pos.set([Math.cos(a) * r, Math.sin(a) * r, (rnd() - 0.5) * 0.05], i * 3); col.set([1, 0.78 + rnd() * 0.1, 0.35], i * 3); size = 1.6 + rnd() * 2; }
    else { kind = 2; pos.set([(rnd() - 0.5) * 2.6, rnd() * 2.6, (rnd() - 0.5) * 1.2], i * 3); col.set([1, 0.45 + rnd() * 0.35, 0.12], i * 3); size = 2.5 + rnd() * 4; }
    const th = rnd() * Math.PI * 2, ph2 = Math.acos(2 * rnd() - 1), rr = 1.6 + rnd() * 1.4;
    from.set([Math.sin(ph2) * Math.cos(th) * rr, Math.sin(ph2) * Math.sin(th) * rr, Math.cos(ph2) * rr], i * 3);
    meta.set([kind, rnd(), size, rnd() * 6.283], i * 4);
  }
  const attr = (name: string, data: Float32Array, n: number) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); return b; };
  const bufs = [attr('aPos', pos, 3), attr('aFrom', from, 3), attr('aCol', col, 3), attr('aMeta', meta, 4)];
  const U = (n: string) => gl.getUniformLocation(prog, n);
  const uT = U('uT'), uIntro = U('uIntro'), uBurst = U('uBurst'), uDpr = U('uDpr'), uAspect = U('uAspect'), uRot = U('uRot'), uShift = U('uShift'), uScale = U('uScale');
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);

  const dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
  let w = 0, h = 0;
  const resize = () => { const r = canvas.getBoundingClientRect(); w = Math.max(1, Math.round(r.width * dpr)); h = Math.max(1, Math.round(r.height * dpr)); canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);

  // Interaction: pointer drag/hover, tap burst. (No device-orientation: the site's Permissions-Policy blocks the accelerometer.)
  let tx = 0, ty = 0, rx = 0, ry = 0, burst = 0;
  const onMove = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); ty = ((e.clientX - r.left) / r.width - 0.5) * 0.9; tx = ((e.clientY - r.top) / r.height - 0.5) * 0.6; };
  const onLeave = () => { tx = 0; ty = 0; };
  const onTap = () => { burst = 1; navigator.vibrate?.(8); };
  const host = canvas.parentElement ?? canvas;
  host.addEventListener('pointermove', onMove, { passive: true });
  host.addEventListener('pointerleave', onLeave, { passive: true });
  host.addEventListener('pointerdown', onTap, { passive: true });

  // Run only while visible.
  let visible = true, raf = 0, last = performance.now(), t = 0, intro = 0, ready = false, probe = 0, slowSum = 0;
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible && !raf && !document.hidden) loop(); }, { threshold: 0.01 });
  io.observe(canvas);
  const onVis = () => { if (!document.hidden && visible && !raf) loop(); };
  document.addEventListener('visibilitychange', onVis);
  const frame = (now: number) => {
    raf = 0;
    if (!visible || document.hidden) return;
    // Phones: 30 fps is plenty for drifting particles and halves the GPU/battery cost.
    if (small && now - last < 31) { loop(true); return; }
    const raw = (now - last) / 1000; const dt = Math.min(0.05, raw); last = now; t += dt;
    // Adaptive: if this phone can't hold ~25 fps over its first frames, give the static art back.
    if (ready && probe < 10 && !FORCE) { probe++; if (probe > 2) slowSum += raw; if (probe === 10 && slowSum / 8 > (small ? 0.05 : 0.04)) { opts.onSlow?.(); return; } }
    intro = Math.min(1, intro + dt / 2.2);
    burst = Math.max(0, burst - dt * 1.6);
    rx += (tx - rx) * Math.min(1, dt * 4); ry += (ty - ry) * Math.min(1, dt * 4);
    const auto = Math.sin(t * 0.35) * 0.18;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(uT, t); gl.uniform1f(uIntro, intro); gl.uniform1f(uBurst, burst * burst); gl.uniform1f(uDpr, dpr);
    gl.uniform1f(uAspect, w / h); gl.uniform2f(uRot, rx, ry + auto);
    gl.uniform2f(uShift, 0, 0); gl.uniform1f(uScale, 0.8 * Math.min(1, w / h));
    gl.drawArrays(gl.POINTS, 0, total);
    opts.onTurn?.(rx, ry + auto);
    if (!ready) { ready = true; opts.onReady?.(); }
    loop(true);
  };
  function loop(keep = false) { if (!raf) { if (!keep) last = performance.now(); raf = requestAnimationFrame(frame); } }
  loop();

  return {
    burst: () => { burst = 1; },
    destroy() {
      cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointermove', onMove); host.removeEventListener('pointerleave', onLeave); host.removeEventListener('pointerdown', onTap);
      for (const b of bufs) gl.deleteBuffer(b); gl.deleteProgram(prog);
      canvas.style.display = 'none';
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
