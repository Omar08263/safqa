// Ultra-luxury 3D Named Invite experience (/invite/:code).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  extractInviteCode,
  fetchInviteCard,
  formatCairoExpiry,
  redeemInviteCode,
  type InviteCardData,
} from './redeem';
import {
  getThemeById,
  pickNextTheme,
  resolveInitialTheme,
  type Invite3DTheme,
} from './themes';
import {
  DEFAULT_INVITE_3D_CONTROLS,
  fetchInvite3DControls,
  readCachedInvite3DControls,
  type Invite3DHubControls,
} from './hub-controls';
import { LegendaryEmblem } from './LegendaryEmblem';
import { VolumetricSceneCanvas, type InvitePhase } from './VolumetricSceneCanvas';
import './invite-3d.css';

export interface Invite3DExperienceProps {
  /** Optional explicit code override (defaults to extracting from window.location). */
  code?: string;
  /** Called after token is redeemed & 3D portal finale completes so Gate unlocks seamlessly. */
  onUnlocked?: (result: { expiresAt?: number | null }) => void;
  /** Optional custom fetch implementation for unit tests. */
  fetchImpl?: typeof fetch;
  /** Optional custom finale duration in ms (defaults to 1250ms, 180ms on reduced-motion). */
  finaleMs?: number;
}

const VALUE_PILLS = [
  { icon: '📡', label: 'رادار الأسعار اللحظي في مصر' },
  { icon: '👑', label: 'مجتمع الصيادين الموثّق' },
  { icon: '🛡️', label: 'الحارس الذكي وتنبيهات الصفقات' },
] as const;

export function Invite3DExperience({
  code: codeProp,
  onUnlocked,
  fetchImpl = fetch,
  finaleMs,
}: Invite3DExperienceProps) {
  const code = useMemo(
    () =>
      codeProp
        ? codeProp.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40)
        : extractInviteCode(
            typeof window !== 'undefined' ? window.location.pathname : '',
            typeof window !== 'undefined' ? window.location.search : '',
          ),
    [codeProp],
  );

  // Live Hub controls (Zero-D1 KV). Instant: last cached settings or safe defaults — never blocks rendering.
  const [hub, setHub] = useState<Invite3DHubControls>(
    () => readCachedInvite3DControls() ?? DEFAULT_INVITE_3D_CONTROLS,
  );
  const urlThemeForced = useMemo(() => {
    try {
      return Boolean(getThemeById(new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '').get('theme')));
    } catch {
      return false;
    }
  }, []);
  const userSwitchedRef = useRef(false);
  const [theme, setTheme] = useState<Invite3DTheme>(() => {
    const initial = resolveInitialTheme();
    if (urlThemeForced) return initial;
    const cached = readCachedInvite3DControls();
    const locked = cached && cached.themeMode !== 'random' ? getThemeById(cached.themeMode) : null;
    return locked ?? initial;
  });
  const [phase, setPhase] = useState<InvitePhase>('loading');
  const [card, setCard] = useState<InviteCardData | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [scenePulse, setScenePulse] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const tiltRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointerActiveRef = useRef(false);
  const openingLockRef = useRef(false);

  // Fetch Hub invite settings in the background (1.8s hard timeout; failures keep current settings).
  useEffect(() => {
    let active = true;
    fetchInvite3DControls(fetchImpl).then((cfg) => {
      if (!active || !cfg) return;
      setHub(cfg);
      if (!urlThemeForced && !userSwitchedRef.current && cfg.themeMode !== 'random') {
        const locked = getThemeById(cfg.themeMode);
        if (locked) setTheme(locked);
      }
    });
    return () => {
      active = false;
    };
  }, [fetchImpl, urlThemeForced]);

  // Track prefers-reduced-motion dynamically
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Load invite metadata from Edge (/api/v6/invite-card)
  useEffect(() => {
    let active = true;
    if (code.length < 6) {
      setPhase('invalid');
      return;
    }
    setPhase('loading');
    fetchInviteCard(code, fetchImpl).then((data) => {
      if (!active) return;
      if (!data.ok || !data.valid) {
        setCard(null);
        setPhase('invalid');
        return;
      }
      setCard(data);
      setPhase('ready');
      if (typeof document !== 'undefined') {
        document.title = data.name
          ? `دعوة خاصة لـ ${data.name} — صفقة`
          : 'دعوة شخصية خاصة — صفقة';
      }
    });
    return () => {
      active = false;
    };
  }, [code, fetchImpl]);

  // Smooth interactive 3D pointer/touch tilt + gentle autonomous float when idle
  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return;
    let raf = 0;
    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;

    const onPointerMove = (e: PointerEvent) => {
      pointerActiveRef.current = true;
      targetX = Math.max(-0.5, Math.min(0.5, e.clientX / Math.max(1, window.innerWidth) - 0.5));
      targetY = Math.max(-0.5, Math.min(0.5, e.clientY / Math.max(1, window.innerHeight) - 0.5));
    };
    const onPointerLeave = () => {
      pointerActiveRef.current = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    const tick = (now: number) => {
      if (!pointerActiveRef.current) {
        const t = now * 0.00075;
        targetX = Math.sin(t) * 0.24;
        targetY = Math.cos(t * 0.8) * 0.18;
      }
      curX += (targetX - curX) * 0.08;
      curY += (targetY - curY) * 0.08;
      tiltRef.current.x = curX;
      tiltRef.current.y = curY;

      const stage = stageRef.current;
      if (stage) {
        stage.style.setProperty('--inv-ry', `${(curX * 15).toFixed(2)}deg`);
        stage.style.setProperty('--inv-rx', `${(-curY * 11).toFixed(2)}deg`);
        stage.style.setProperty('--inv-glare-x', `${(50 + curX * 55).toFixed(1)}%`);
        stage.style.setProperty('--inv-glare-y', `${(35 + curY * 45).toFixed(1)}%`);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [reducedMotion]);

  const handleCycleTheme = useCallback(() => {
    userSwitchedRef.current = true;
    setTheme((prev) => pickNextTheme(prev.id));
    setScenePulse(true);
    setTimeout(() => setScenePulse(false), 380);
  }, []);

  const handleCopyCode = useCallback(async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  }, [code]);

  const handleOpenInvite = useCallback(async () => {
    if (openingLockRef.current || phase === 'opening') return;
    openingLockRef.current = true;
    setErrorMsg('');
    setPhase('opening');

    const minDuration = finaleMs ?? (reducedMotion ? 180 : hub.finaleIntensity === 'fast' ? 560 : 1250);
    const delayPromise = new Promise<void>((resolve) => setTimeout(resolve, minDuration));
    const redeemPromise = redeemInviteCode(code, fetchImpl);

    const [res] = await Promise.all([redeemPromise, delayPromise]);
    if (res.ok) {
      if (onUnlocked) {
        onUnlocked({ expiresAt: res.expiresAt ?? null });
      } else if (typeof window !== 'undefined') {
        window.location.replace('/');
      }
      return;
    }

    // Graceful error recovery — NEVER freeze!
    openingLockRef.current = false;
    setErrorMsg(
      res.message || 'تعذّر تفعيل الدعوة دلوقتي — جرّب تاني أو ارجع لبوابة صفقة.',
    );
    setPhase('error');
  }, [code, fetchImpl, finaleMs, hub.finaleIntensity, onUnlocked, phase, reducedMotion]);

  const handleBackToGate = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  }, []);

  const guestName = card?.name || 'ضيف صفقة المميّز';
  const welcomeLine =
    hub.customSubtitle || card?.welcome || 'الباب ده مش مفتوح لأي حد — بس إنت مش أي حد.';
  const staticMode = !hub.enabled;
  const showThemeSwitch = hub.allowThemeSwitch && !staticMode;
  const validityText =
    card?.mode === 'perm'
      ? 'دعوة دائمة باسمك · عبور مباشر مدى الحياة'
      : card?.expiresAt
        ? `دعوة مؤقتة صالحة حتى ${formatCairoExpiry(card.expiresAt)} (بتوقيت القاهرة)`
        : 'دعوة شخصية خاصة موثّقة من بوابة صفقة';

  return (
    <div
      className={`inv3d-root theme-${theme.id} phase-${phase} ${scenePulse ? 'is-switching' : ''} ${staticMode ? 'is-static' : ''} ${hub.finaleIntensity === 'fast' ? 'finale-fast' : ''}`}
      dir="rtl"
      lang="ar"
      style={theme.cssVars as React.CSSProperties}
      data-theme-id={theme.id}
      data-phase={phase}
      data-testid="invite-3d-root"
    >
      {/* 60fps Volumetric 3D Clouds, God-Rays, Perspective Particles & Finale Portal */}
      {!staticMode && (
        <VolumetricSceneCanvas
          theme={theme}
          phase={phase}
          tiltRef={tiltRef}
          reducedMotion={reducedMotion}
          cloudsAndRays={hub.cloudsAndRays}
          finaleIntensity={hub.finaleIntensity}
        />
      )}

      {/* Ambient vignette + portal flash overlay */}
      <div className="inv3d-vignette" aria-hidden="true" />
      <div className="inv3d-portal-veil" aria-hidden="true" />

      {/* Top Prestige Scene Bar */}
      <header className="inv3d-topbar">
        <div className="inv3d-scene-chip" data-testid="theme-badge">
          <span className="inv3d-scene-dot" aria-hidden="true" />
          <span className="inv3d-scene-icon" aria-hidden="true">{theme.badgeIcon}</span>
          <span className="inv3d-scene-name">{theme.nameAr}</span>
        </div>

        {showThemeSwitch && (
        <button
          type="button"
          className="inv3d-scene-switch"
          onClick={handleCycleTheme}
          disabled={phase === 'opening'}
          aria-label="تغيير المشهد ثلاثي الأبعاد"
          data-testid="theme-switch-btn"
        >
          <span>✨ تغيير المشهد</span>
        </button>
        )}
      </header>

      {/* Main 3D Perspective Stage */}
      <main className="inv3d-main" aria-live="polite">
        <div className="inv3d-stage" ref={stageRef}>
          {phase === 'invalid' ? (
            <section className="inv3d-card inv3d-card-error" data-testid="invite-invalid-card">
              <div className="inv3d-card-glare" aria-hidden="true" />
              <div className="inv3d-emblem-wrap">
                <LegendaryEmblem theme={theme} ignited={false} />
              </div>
              <span className="inv3d-kicker">بوابة صفقة الخاصة</span>
              <h1 className="inv3d-error-title">الدعوة دي مش شغالة أو انتهت</h1>
              <p className="inv3d-explain">
                ممكن تكون صلاحية الدعوة خلصت أو اتلغت من صاحبها. اطلب رابط دعوة جديد أو ارجع مباشرة لبوابة صفقة.
              </p>
              <button
                type="button"
                className="inv3d-cta"
                onClick={handleBackToGate}
                data-testid="back-to-gate-btn"
              >
                <span className="inv3d-cta-shine" aria-hidden="true" />
                <span>العودة لبوابة صفقة</span>
              </button>
            </section>
          ) : phase === 'error' ? (
            <section className="inv3d-card inv3d-card-error" data-testid="invite-error-card">
              <div className="inv3d-card-glare" aria-hidden="true" />
              <div className="inv3d-emblem-wrap">
                <LegendaryEmblem theme={theme} ignited={false} onIgnite={handleOpenInvite} />
              </div>
              <span className="inv3d-kicker">تعذّر تفعيل الدعوة</span>
              <h1 className="inv3d-error-title">ما قدرناش نفتح البوابة دلوقتي</h1>
              <p className="inv3d-explain" role="alert" data-testid="invite-error-message">
                {errorMsg}
              </p>
              <div className="inv3d-error-actions">
                <button
                  type="button"
                  className="inv3d-cta"
                  onClick={handleOpenInvite}
                  data-testid="invite-retry-btn"
                >
                  <span className="inv3d-cta-shine" aria-hidden="true" />
                  <span>✨ جرّب تاني</span>
                </button>
                <button
                  type="button"
                  className="inv3d-ghost-btn"
                  onClick={handleBackToGate}
                  data-testid="error-back-to-gate-btn"
                >
                  العودة لبوابة صفقة
                </button>
              </div>
            </section>
          ) : (
            <section className="inv3d-card" data-testid="invite-luxury-card">
              {/* Dynamic 3D Specular Glare + Gilded Corner Filigree */}
              <div className="inv3d-card-glare" aria-hidden="true" />
              <span className="inv3d-corner c-tl" aria-hidden="true" />
              <span className="inv3d-corner c-tr" aria-hidden="true" />
              <span className="inv3d-corner c-bl" aria-hidden="true" />
              <span className="inv3d-corner c-br" aria-hidden="true" />

              {/* Legendary 3D Multi-Layered Metallic Safqa Crest */}
              <div className="inv3d-emblem-wrap">
                <LegendaryEmblem
                  theme={theme}
                  ignited={phase === 'opening'}
                  onIgnite={phase === 'ready' ? handleOpenInvite : undefined}
                />
              </div>

              {/* Prestige Kicker & Guest Name */}
              <span className="inv3d-kicker">دعوة شخصية خاصة · صفقة</span>

              {phase === 'loading' ? (
                <div className="inv3d-loading-block" data-testid="invite-loading">
                  <div className="inv3d-shimmer-line w-lg" />
                  <div className="inv3d-shimmer-line w-md" />
                </div>
              ) : (
                <>
                  <h1 className="inv3d-guest-name" data-testid="invite-guest-name">
                    {guestName}
                  </h1>
                  <p className="inv3d-welcome-quote" data-testid="invite-welcome-line">
                    «{welcomeLine}»
                  </p>
                </>
              )}

              {/* Detailed Prestige Arabic Explanation */}
              <p className="inv3d-explain">
                هذه الدعوة محجوزة باسمك شخصياً وتمنحك عبور فوري لبوابة صفقة الخاصة
              </p>

              {/* 3 Luxury Glass Value Pills */}
              <ul className="inv3d-pills" aria-label="مميزات الدخول عبر هذه الدعوة">
                {VALUE_PILLS.map((pill) => (
                  <li key={pill.label} className="inv3d-pill">
                    <span className="inv3d-pill-icon" aria-hidden="true">{pill.icon}</span>
                    <span>{pill.label}</span>
                  </li>
                ))}
              </ul>

              {/* Engraved Metallic VIP Code Plaque */}
              <div className="inv3d-plaque" data-testid="vip-code-plaque">
                <div className="inv3d-plaque-top">
                  <span className="inv3d-verified-seal">
                    <span className="inv3d-seal-check" aria-hidden="true">✓</span>
                    <span>دعوة شخصية موثّقة بالاسم</span>
                  </span>
                  <button
                    type="button"
                    className="inv3d-copy-btn"
                    onClick={handleCopyCode}
                    aria-label="نسخ كود الدعوة"
                  >
                    {copied ? 'تم النسخ ✓' : 'نسخ'}
                  </button>
                </div>
                <div className="inv3d-plaque-code" dir="ltr" data-testid="invite-code-text">
                  {code}
                </div>
                <p className="inv3d-plaque-validity">{validityText}</p>
              </div>

              {/* Glowing 3D Gold CTA Button */}
              <button
                type="button"
                className="inv3d-cta"
                onClick={handleOpenInvite}
                disabled={phase !== 'ready'}
                data-testid="open-invite-cta"
              >
                <span className="inv3d-cta-shine" aria-hidden="true" />
                <span className="inv3d-cta-label">
                  {phase === 'opening'
                    ? 'جاري فتح بوابة صفقة...'
                    : '✨ افتح الدعوة وادخل صفقة'}
                </span>
              </button>

              <p className="inv3d-tap-hint">
                اضغط على الزر أو على رمز صفقة الأسطوري بالأعلى لفتح البوابة
              </p>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
