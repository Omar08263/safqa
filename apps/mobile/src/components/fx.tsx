// Celebration layer (confetti / hearts), empty-state art and a shimmer skeleton — all native-driver animations,
// all gated by motionOK() (in-app «animations» switch + the phone's reduce-motion setting). No Arabic text is ever inside an animated view.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';
import { type BurstKind, onBurst } from '../lib/fx-bus';
import { motionOK } from '../lib/motion';
import { useColors } from '../lib/theme';

const COLORS = ['#F0B429', '#0E6B52', '#3DBE9A', '#F07167', '#FFD166', '#6D4AD8', '#5FB0F5'];

/** Mount once at the root: listens for burst() from lib/feedback. */
export function FxLayer() {
  const [run, setRun] = useState<{ id: number; kind: BurstKind } | null>(null);
  useEffect(() => onBurst((kind) => { if (motionOK()) setRun({ id: Date.now(), kind }); }), []);
  if (!run) return null;
  return <Burst key={run.id} kind={run.kind} onDone={() => setRun(null)} />;
}

function Burst({ kind, onDone }: { kind: BurstKind; onDone: () => void }) {
  const t = useRef(new Animated.Value(0)).current;
  const parts = useMemo(() => Array.from({ length: kind === 'hearts' ? 9 : 30 }, (_, i) => ({
    dx: (Math.random() - 0.5) * (kind === 'hearts' ? 140 : 360),
    up: kind === 'hearts' ? 140 + Math.random() * 120 : 140 + Math.random() * 200,
    fall: kind === 'hearts' ? -40 : 260 + Math.random() * 160,
    rot: (Math.random() - 0.5) * 900,
    size: kind === 'hearts' ? 16 + Math.random() * 12 : 6 + Math.random() * 6,
    color: COLORS[i % COLORS.length]!,
    round: Math.random() > 0.5,
  })), [kind]);
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: kind === 'hearts' ? 1100 : 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(onDone);
  }, [t, onDone, kind]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={{ position: 'absolute', left: '50%', top: kind === 'hearts' ? '72%' : '45%' }}>
        {parts.map((p, i) => (
          <Animated.View
            key={`${p.color}-${i}`}
            style={{
              position: 'absolute',
              opacity: t.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
                { translateY: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, -p.up, p.fall] }) },
                { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot}deg`] }) },
                { scale: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.3, 1, kind === 'hearts' ? 0.7 : 1] }) },
              ],
            }}
          >
            {kind === 'hearts' ? <Text style={{ fontSize: p.size }}>💛</Text> : <View style={{ width: p.size, height: p.round ? p.size : p.size / 2, borderRadius: p.round ? p.size : 1, backgroundColor: p.color }} />}
          </Animated.View>
        ))}
      </View>
    </View>
  );
}

type Art = 'basket' | 'bell' | 'search' | 'offline' | 'tools' | 'saved';
/** Original Safqa vector art (CC0), same set as the website. */
export function EmptyArt({ kind, size = 150 }: { kind: Art; size?: number }) {
  const c = useColors();
  const bob = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motionOK()) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [bob]);
  const saffron = c.primary;
  return (
    <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" style={{ alignSelf: 'center', transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }] }}>
      <Svg width={size} height={size * 0.75} viewBox="0 0 160 120">
        <Ellipse cx="80" cy="108" rx="52" ry="7" fill={c.ink} opacity={0.08} />
        {kind === 'basket' ? (
          <G>
            <Path d="M44 52h72l-8 46a8 8 0 0 1-8 6H60a8 8 0 0 1-8-6z" fill={c.palm} opacity={0.92} />
            <Path d="M38 50h84a4 4 0 0 1 0 8H38a4 4 0 0 1 0-8z" fill={c.palm} />
            <Path d="M62 52 72 30M98 52 88 30" stroke={c.palm} strokeWidth={5} strokeLinecap="round" fill="none" />
            <Path d="M64 66v28M80 66v28M96 66v28" stroke={c.bg} strokeWidth={3} strokeLinecap="round" opacity={0.55} />
            <Path d="M104 12h18a6 6 0 0 1 4 1.7l11 11a6 6 0 0 1 0 8.5l-11 11a6 6 0 0 1-4 1.8h-18a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6z" fill={saffron} />
            <Circle cx="108" cy="25" r="3" fill={c.bg} />
          </G>
        ) : null}
        {kind === 'bell' ? (
          <G>
            <Path d="M80 24a26 26 0 0 0-26 26v18l-8 12h68l-8-12V50a26 26 0 0 0-26-26z" fill={saffron} />
            <Path d="M70 90a10 10 0 0 0 20 0z" fill={c.clay} />
            <Circle cx="80" cy="20" r="4.5" fill={saffron} />
            <Path d="M40 44a42 42 0 0 0-8 22M120 44a42 42 0 0 1 8 22" stroke={saffron} strokeWidth={3.5} strokeLinecap="round" fill="none" opacity={0.6} />
          </G>
        ) : null}
        {kind === 'search' ? (
          <G>
            <Circle cx="72" cy="52" r="26" fill={c.card} stroke={c.palm} strokeWidth={7} />
            <Path d="M92 72l20 20" stroke={c.palm} strokeWidth={9} strokeLinecap="round" />
            <Path d="M62 58h20" stroke={c.line} strokeWidth={4} strokeLinecap="round" />
            <Path d="M60 48a14 14 0 0 1 12-10" stroke={saffron} strokeWidth={4} strokeLinecap="round" fill="none" />
          </G>
        ) : null}
        {kind === 'offline' ? (
          <G>
            <Path d="M32 58a68 68 0 0 1 96 0M46 72a48 48 0 0 1 68 0M60 86a28 28 0 0 1 40 0" stroke={c.line} strokeWidth={7} strokeLinecap="round" fill="none" />
            <Circle cx="80" cy="98" r="6" fill={c.clay} />
            <Path d="M34 28l92 70" stroke={c.clay} strokeWidth={6} strokeLinecap="round" />
          </G>
        ) : null}
        {kind === 'tools' ? (
          <G>
            <Circle cx="80" cy="56" r="26" fill={saffron} />
            <Circle cx="80" cy="56" r="11" fill={c.bg} />
            <Rect x="74" y="20" width="12" height="14" rx="3" fill={saffron} />
            <Rect x="74" y="78" width="12" height="14" rx="3" fill={saffron} />
            <Rect x="44" y="50" width="14" height="12" rx="3" fill={saffron} />
            <Rect x="102" y="50" width="14" height="12" rx="3" fill={saffron} />
            <Path d="M100 86l22 14" stroke={c.palm} strokeWidth={8} strokeLinecap="round" />
          </G>
        ) : null}
        {kind === 'saved' ? (
          <G>
            <Circle cx="80" cy="56" r="34" fill={c.palm} />
            <Path d="m64 57 11 11 22-24" stroke={c.bg} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </G>
        ) : null}
      </Svg>
    </Animated.View>
  );
}

/** Shimmer placeholder (pulse), stops when motion is off. */
export function Skeleton({ style }: { style?: ViewStyle }) {
  const c = useColors();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (!motionOK()) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 750, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0.5, duration: 750, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[{ backgroundColor: c.chip, borderRadius: 12, height: 16, opacity: v }, style]} />;
}
