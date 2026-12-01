// «جديد / حصري / تحديث» gold-foil badge system (app). Same look as the site: thin Plex weight, gold foil gradient, one sheen sweep,
// a pulse dot and a folded corner flag. Arabic is never letter-spaced (it breaks the joining) — only the Latin micro-caption is tracked.
// Motion stops with the system «reduce motion» setting. Tokens: brand.gold (packages/brand/tokens.json).
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Text, View, type ViewStyle } from 'react-native';
import { brand } from '../lib/brand';
import { faces } from '../lib/theme';
import type { Badge } from '../lib/news';

const g = brand.gold;
const FOIL = g.foil as unknown as [string, string, ...string[]];
const LATIN: Record<Badge, string> = { جديد: 'NEW', حصري: 'EXCLUSIVE', تحديث: 'UPDATE' };

function useCalm() {
  const [calm, setCalm] = useState(false);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setCalm); const s = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm); return () => s.remove(); }, []);
  return calm;
}

/** One diagonal sheen that travels across its parent every ~6.5 s. */
function Sheen({ width, delay = 0 }: { width: number; delay?: number }) {
  const calm = useCalm();
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (calm) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(x, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.delay(g.badge.sweep * 1000 - 1500),
      Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [calm, delay, x]);
  if (calm) return null;
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', top: -4, bottom: -4, width: width * 0.5, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width, width * 1.3] }) }, { skewX: '-20deg' }] }}>
      <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.85)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
    </Animated.View>
  );
}

export function NewBadge({ label = 'جديد', size = 'sm', latin = true, style }: { label?: Badge; size?: 'sm' | 'lg'; latin?: boolean; style?: ViewStyle }) {
  const fs = size === 'lg' ? 13 : 11;
  const w = size === 'lg' ? 90 : 70;
  return (
    <View accessible accessibilityLabel={label} style={[{ alignSelf: 'flex-start', borderRadius: 999, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(156,107,10,0.6)', shadowColor: g.line, shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 3 }, style]}>
      <LinearGradient colors={FOIL} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: size === 'lg' ? 12 : 9, paddingVertical: 2 }}>
        {latin ? <Text style={{ fontFamily: faces.light, fontSize: fs - 3, letterSpacing: g.badge.track * (fs - 3), color: g.ink, opacity: 0.8, includeFontPadding: false }}>{LATIN[label]}</Text> : null}
        <Text style={{ fontFamily: faces.light, fontSize: fs, color: g.ink, includeFontPadding: false }}>{label}</Text>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '50%', backgroundColor: 'rgba(255,255,255,0.35)' }} />
        <Sheen width={w} />
      </LinearGradient>
    </View>
  );
}

/** Pulsing gold dot (tab bar, menu rows). */
export function NewDot({ size = 9, style }: { size?: number; style?: ViewStyle }) {
  const calm = useCalm();
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (calm) return;
    const l = Animated.loop(Animated.timing(p, { toValue: 1, duration: g.badge.pulse * 1000, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    l.start();
    return () => l.stop();
  }, [calm, p]);
  return (
    <View accessible={false} importantForAccessibility="no" style={[{ width: size, height: size }, style]}>
      {!calm ? <Animated.View style={{ position: 'absolute', inset: -4, borderRadius: 99, borderWidth: 1.5, borderColor: FOIL[2], opacity: p.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.75, 0, 0] }), transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1.6] }) }] }} /> : null}
      <LinearGradient colors={[FOIL[0], FOIL[2], FOIL[3]]} start={{ x: 0.3, y: 0.2 }} end={{ x: 0.8, y: 1 }} style={{ flex: 1, borderRadius: 99, borderWidth: 1.5, borderColor: '#fff' }} />
    </View>
  );
}

export function NewCount({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <LinearGradient colors={FOIL} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(156,107,10,0.6)' }}>
      <Text style={{ fontFamily: faces.semibold, fontSize: 11, color: g.ink, includeFontPadding: false }}>{n > 99 ? '99+' : n}</Text>
    </LinearGradient>
  );
}

/** Folded gold flag on a card's top-start corner (no rotated text). */
export function Ribbon({ label = 'جديد' }: { label?: Badge }) {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 12, start: -6, zIndex: 5 }}>
      <View style={{ borderRadius: 4, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 4 }, elevation: 4 }}>
        <LinearGradient colors={FOIL} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 3 }}>
          <Text style={{ fontFamily: faces.light, fontSize: 9, letterSpacing: 1.4, color: g.ink, opacity: 0.8, includeFontPadding: false }}>{LATIN[label]}</Text>
          <Text style={{ fontFamily: faces.light, fontSize: 13, color: g.ink, includeFontPadding: false }}>{label}</Text>
          <Sheen width={90} delay={900} />
        </LinearGradient>
      </View>
      <View style={{ position: 'absolute', bottom: -5, start: 0, width: 0, height: 0, borderTopWidth: 5, borderTopColor: g.foil[3], borderEndWidth: 6, borderEndColor: 'transparent' }} />
    </View>
  );
}
