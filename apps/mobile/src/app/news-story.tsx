// «اعرف الجديد» — full-screen story walkthrough: one slide per new feature. Swipe (or tap the buttons), progress segments on top,
// animated step highlights, gold CTA. Phone: image above copy. Tablet / landscape: side by side.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewBadge } from '../components/new-badge';
import { brand } from '../lib/brand';
import { success, tap } from '../lib/feedback';
import { featureKey, markSeen, storyEntries, useNews } from '../lib/news';
import { play } from '../lib/sfx';
import { faces } from '../lib/theme';
import { imgUrl, openCta } from './news';

const g = brand.gold;
const FOIL = g.foil as unknown as [string, string, ...string[]];

export default function NewsStory() {
  const { items } = useNews();
  const { at } = useLocalSearchParams<{ at?: string }>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const slides = useMemo(() => { const s = storyEntries(items); return s.length ? s : items; }, [items]);
  const start = Math.max(0, slides.findIndex((e) => e.id === at));
  const [i, setI] = useState(start);
  const [step, setStep] = useState(0);
  const [calm, setCalm] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const dir = useRef(1);
  const side = width >= 768 || width > height;
  const e = slides[Math.min(i, slides.length - 1)];
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setCalm); }, []);

  const go = useCallback((n: number) => {
    if (n < 0) return;
    if (n >= slides.length) { success(); play('chime'); router.back(); return; }
    dir.current = n > i ? 1 : -1;
    play(n > i ? 'nav' : 'tap');
    fade.setValue(0); setI(n); setStep(0);
    Animated.timing(fade, { toValue: 1, duration: calm ? 1 : 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [calm, fade, i, slides.length]);

  // a slide counts as read once it was in view for a moment; opening the story also clears that feature's badge
  useEffect(() => { if (!e) return; const t = setTimeout(() => markSeen([`n:${e.id}`, ...(e.feature ? [featureKey(e)] : [])]), 1200); return () => clearTimeout(t); }, [e]);
  // step highlight walks down the bullets
  useEffect(() => { if (!e || calm) return; const t = setInterval(() => setStep((s) => (s + 1) % Math.max(1, e.bullets.length)), 1700); return () => clearInterval(t); }, [e, calm]);

  // RTL: finger moves right = next slide (the next page arrives from the left)
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, s) => Math.abs(s.dx) > 18 && Math.abs(s.dx) > Math.abs(s.dy) * 1.4,
    onPanResponderRelease: (_, s) => { if (s.dx > 50) go(i + 1); else if (s.dx < -50) go(i - 1); },
  }), [go, i]);

  if (!e) return <View style={{ flex: 1, backgroundColor: g.obsidian[0] }} />;
  const last = i >= slides.length - 1;
  const slideX = fade.interpolate({ inputRange: [0, 1], outputRange: [dir.current * -28, 0] });
  const mediaH = side ? Math.min(height - insets.top - insets.bottom - 150, 720) : Math.min(height * 0.33, 300);
  return (
    <View style={{ flex: 1, backgroundColor: g.obsidian[0] }} {...pan.panHandlers}>
      <LinearGradient colors={[`${e.accent}33`, 'transparent', 'rgba(14,138,106,0.14)']} style={{ position: 'absolute', inset: 0 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: insets.top + 10, paddingHorizontal: 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="اقفل" onPress={() => { tap(); router.back(); }} hitSlop={12} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(232,176,74,0.3)' }}>
          <Text style={{ color: '#fff', fontSize: 18 }}>✕</Text>
        </Pressable>
        <View style={{ flex: 1, flexDirection: 'row', gap: 5 }}>
          {slides.map((x, k) => (
            <Pressable key={x.id} accessibilityLabel={`الشريحة ${k + 1}`} hitSlop={8} onPress={() => go(k)} style={{ flex: 1, justifyContent: 'center', height: 20 }}>
              <View style={{ height: k === i ? 5 : 3, borderRadius: 3, backgroundColor: k < i ? g.foil[3] : k === i ? g.foil[1] : 'rgba(255,255,255,0.2)' }} />
            </Pressable>
          ))}
        </View>
        <Text style={{ fontFamily: faces.light, fontSize: 12, color: '#b9a98a', width: 44, textAlign: 'center' }}>{`${i + 1}/${slides.length}`}</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 16, paddingBottom: 110 }}>
        <Animated.View style={{ flexDirection: side ? 'row' : 'column', gap: side ? 36 : 16, alignItems: side ? 'center' : 'stretch', opacity: fade, transform: [{ translateX: slideX }] }}>
          <View style={{ flex: side ? 1 : undefined, height: mediaH, borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: `${e.accent}66`, backgroundColor: '#05060a' }}>
            <Image source={{ uri: imgUrl(e.image) }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={250} accessibilityIgnoresInvertColors />
            <LinearGradient colors={['transparent', 'rgba(5,6,10,0.55)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' }} />
          </View>
          <View style={{ flex: side ? 1 : undefined, gap: 10, maxWidth: side ? 620 : undefined }}>
            <NewBadge label={e.badge} />
            <Text accessibilityRole="header" style={{ fontFamily: faces.light, fontSize: side ? 40 : 30, lineHeight: side ? 56 : 42, color: '#fff6dc', textAlign: 'right' }}>{e.title}</Text>
            <Text style={{ fontFamily: faces.light, fontSize: 16, lineHeight: 28, color: '#dccfb2', textAlign: 'right' }}>{e.summary}</Text>
            {e.bullets.map((b, k) => (
              <View key={b} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 12, borderRadius: 16, backgroundColor: k === step ? `${e.accent}22` : 'rgba(255,255,255,0.035)', borderWidth: 1, borderColor: k === step ? `${e.accent}AA` : 'rgba(255,255,255,0.06)' }}>
                <LinearGradient colors={[FOIL[0], FOIL[2], FOIL[3]]} style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontFamily: faces.medium, fontSize: 12, color: g.ink }}>{k + 1}</Text></LinearGradient>
                <Text style={{ flex: 1, fontFamily: faces.light, fontSize: 15, lineHeight: 26, color: k === step ? '#fff6dc' : '#d6cab0', textAlign: 'right' }}>{b}</Text>
              </View>
            ))}
            {e.cta ? (
              <Pressable accessibilityRole="button" onPress={() => openCta(e)} style={{ alignSelf: 'flex-start', marginTop: 6 }}>
                <LinearGradient colors={FOIL} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 20, paddingVertical: 11, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(156,107,10,0.6)' }}><Text style={{ fontFamily: faces.medium, color: g.ink, fontSize: 15 }}>{e.cta.label}  ←</Text></LinearGradient>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: insets.bottom + 16, paddingTop: 30, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
        <LinearGradient pointerEvents="none" colors={['transparent', g.obsidian[0]]} style={{ position: 'absolute', inset: 0 }} />
        <Pressable accessibilityRole="button" onPress={() => go(i + 1)}>
          <LinearGradient colors={FOIL} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 26, paddingVertical: 13, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(156,107,10,0.6)', shadowColor: g.line, shadowOpacity: 0.55, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}>
            <Text style={{ fontFamily: faces.medium, color: g.ink, fontSize: 16 }}>{last ? 'خلصنا 🎉' : 'التالي  ‹'}</Text>
          </LinearGradient>
        </Pressable>
        {i > 0 ? <Pressable accessibilityRole="button" onPress={() => go(i - 1)} style={{ justifyContent: 'center' }}><Text style={{ fontFamily: faces.regular, color: '#b9a98a', fontSize: 15 }}>السابق</Text></Pressable> : null}
      </View>
    </View>
  );
}
