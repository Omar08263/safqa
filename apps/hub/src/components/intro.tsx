// Animated start screen that takes over seamlessly from the native splash (same phoenix mark, same size, same
// centre, same #0A0908 background), then plays ~1.7s of glow, gentle scale, a glass shimmer, a ripple ring and rising
// embers, and fades away. It never waits for the network or anything else: the native splash is hidden as soon as
// this layer has painted, and the layer removes itself on a hard timer even if an animation is interrupted.
// Kept in sync with apps/mobile/src/components/intro.tsx (copy). Native-driver animations only; no Arabic text inside an
// animated view (the wordmark is revealed by fading a veil above it).
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, type ImageSourcePropType, StyleSheet, Text, View } from 'react-native';

/** Must equal the expo-splash-screen "imageWidth" in app.json so the hand-off is pixel-identical. */
export const SPLASH_DP = 176;
export const SPLASH_BG = '#0A0908';
const EMBERS = ['#FFE29A', '#FFC233', '#F59E0B', '#F0B429', '#FFD166'];

export function Intro({ logo, glow, title, tagline, onShown, onDone, fontFamily }: {
  logo: ImageSourcePropType; glow: ImageSourcePropType; title: string; tagline?: string;
  /** called once the layer is on screen — hide the native splash here; the animation starts when it resolves */
  onShown: () => Promise<unknown> | void; onDone: () => void; fontFamily?: string;
}) {
  // ONE native-driven value runs the whole thing (intro 0..0.8, exit 0.8..1), so once started nothing waits on the
  // JS thread — at cold start JS is busy loading data, and JS-orchestrated sequences stuttered there.
  const clock = useRef(new Animated.Value(0)).current;
  const t = clock.interpolate({ inputRange: [0, 0.8], outputRange: [0, 1], extrapolate: 'clamp' });
  const out = clock.interpolate({ inputRange: [0.8, 1], outputRange: [0, 1], extrapolate: 'clamp' });
  const shown = useRef(false), done = useRef(false);
  const run = useRef<Animated.CompositeAnimation | null>(null);
  const finish = () => { if (!done.current) { done.current = true; onDone(); } };
  // Start only once the native splash is actually gone, so the whole animation is seen (at cold start the JS thread
  // can be busy for a while; whatever that costs is spent behind the identical native splash, not on a frozen intro).
  const begin = (calm: boolean) => {
    if (done.current || run.current) return;
    run.current = Animated.timing(clock, { toValue: 1, duration: calm ? 300 : 1700, easing: Easing.linear, useNativeDriver: true });
    run.current.start(() => finish());
    setTimeout(finish, (calm ? 300 : 1700) + 900); // in case the completion callback is lost
  };
  const calmP = useRef<Promise<boolean>>(AccessibilityInfo.isReduceMotionEnabled().catch(() => false)).current;
  const show = () => {
    if (shown.current) return; shown.current = true;
    void Promise.resolve(onShown()).catch(() => undefined).then(() => calmP).then(begin, () => begin(false));
  };

  useEffect(() => {
    const cap = setTimeout(() => { if (!run.current) finish(); }, 6000); // hard cap: the intro can never hold the app
    const safety = setTimeout(show, 900); // and the native splash can never stay up because of us
    return () => { run.current?.stop(); clearTimeout(cap); clearTimeout(safety); };
  }, []);

  const S = SPLASH_DP;
  const embers = useMemo(() => Array.from({ length: 18 }, (_, i) => ({
    x: (Math.random() - 0.5) * S * 0.9, y: S * (0.05 + Math.random() * 0.3), rise: 70 + Math.random() * 120,
    drift: (Math.random() - 0.5) * 40, size: 2.5 + Math.random() * 3.5, c: EMBERS[i % EMBERS.length]!,
    start: 0.08 + Math.random() * 0.35, len: 0.4 + Math.random() * 0.25,
  })), [S]);

  const ease = (a: number, b: number, from: number, to: number) => t.interpolate({ inputRange: [0, a, b, 1], outputRange: [from, from, to, to], extrapolate: 'clamp' });
  const logoScale = Animated.multiply(
    t.interpolate({ inputRange: [0, 0.3, 0.55, 1], outputRange: [1, 1.075, 1.04, 1.05], extrapolate: 'clamp' }),
    out.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }),
  );
  const glowOpacity = t.interpolate({ inputRange: [0, 0.3, 0.7, 1], outputRange: [0, 0.72, 0.5, 0.58], extrapolate: 'clamp' });
  const glowScale = t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.6, 1.12, 1.0], extrapolate: 'clamp' });
  const ring = ease(0.12, 0.75, 0, 1);
  const shimmerX = ease(0.25, 0.8, -S * 0.75, S * 0.75);
  const veil = ease(0.32, 0.62, 1, 0);
  const layer = out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  // disc of the mark inside the 1024 artwork: centre (512, 562), radius ~350
  const discR = S * 0.33, discCy = S * (562 / 1024 - 0.5);

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: SPLASH_BG, opacity: layer, alignItems: 'center', justifyContent: 'center', zIndex: 999, elevation: 999 }]} onLayout={() => setTimeout(show, 150)}>
      <View style={{ position: 'absolute', top: '50%', marginTop: S * 0.62, alignItems: 'center', width: '100%' }}>
        <Text style={{ color: '#FFD98A', fontSize: 30, letterSpacing: 0.5, fontFamily, fontWeight: fontFamily ? undefined : '700', textShadowColor: 'rgba(245,176,46,0.55)', textShadowRadius: 14 }}>{title}</Text>
        {tagline ? <Text style={{ color: '#CDBB97', fontSize: 14, marginTop: 6, fontFamily }}>{tagline}</Text> : null}
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: SPLASH_BG, opacity: veil }]} />
      </View>
      <Animated.Image source={glow} style={{ position: 'absolute', width: S * 2.2, height: S * 2.2, opacity: glowOpacity, transform: [{ scale: glowScale }] }} />
      <Animated.View style={{ position: 'absolute', width: discR * 2.2, height: discR * 2.2, borderRadius: discR * 1.1, borderWidth: 1.5, borderColor: '#F0B429',
        opacity: ring.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.75, 0] }), transform: [{ translateY: discCy }, { scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.9] }) }] }} />
      {embers.map((e, i) => {
        const p = t.interpolate({ inputRange: [0, e.start, Math.min(1, e.start + e.len), 1], outputRange: [0, 0, 1, 1], extrapolate: 'clamp' });
        return <Animated.View key={i} style={{ position: 'absolute', width: e.size, height: e.size, borderRadius: e.size, backgroundColor: e.c, shadowColor: e.c, shadowOpacity: 1, shadowRadius: 4,
          opacity: p.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
          transform: [{ translateX: Animated.add(e.x, Animated.multiply(p, e.drift)) }, { translateY: Animated.subtract(e.y, Animated.multiply(p, e.rise)) }] }} />;
      })}
      <Animated.View style={{ width: S, height: S, transform: [{ scale: logoScale }] }}>
        <Image source={logo} style={{ width: S, height: S }} fadeDuration={0} onLoadEnd={show} />
        <View style={{ position: 'absolute', left: S / 2 - discR, top: S / 2 + discCy - discR, width: discR * 2, height: discR * 2, borderRadius: discR, overflow: 'hidden' }}>
          <Animated.View style={{ position: 'absolute', top: -discR, left: discR - S * 0.12, width: S * 0.24, height: discR * 4, transform: [{ translateX: shimmerX }, { rotate: '22deg' }] }}>
            <LinearGradient start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} colors={['rgba(255,236,190,0)', 'rgba(255,236,190,0.22)', 'rgba(255,236,190,0)']} style={{ flex: 1 }} />
          </Animated.View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}
