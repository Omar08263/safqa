// «نشرة صفقة» — the in-app bulletin: a hero, kind filters and one rich card per new feature / update / announcement.
// Phone: single column. Tablet: two-column magazine grid. Big tablet / landscape: pinned lead card + three columns.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewBadge, NewCount, Ribbon } from '../components/new-badge';
import { brand } from '../lib/brand';
import { SITE_URL } from '../lib/data';
import { tap } from '../lib/feedback';
import { APP_ROUTES, featureKey, isSeen, markSeen, type NewsEntry, unreadEntries, useNews } from '../lib/news';
import { play } from '../lib/sfx';
import { faces } from '../lib/theme';

const g = brand.gold;
const [OBS0, OBS1, OBS2] = g.obsidian as unknown as [string, string, string];
const FILTERS = [['all', 'الكل'], ['feature', 'ميزات'], ['update', 'تحديثات'], ['news', 'أخبار وعروض']] as const;
export const imgUrl = (p: string) => (p.startsWith('http') ? p : `${SITE_URL}${p}`);
const when = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });

export function openCta(e: NewsEntry) {
  if (!e.cta) return;
  tap();
  if (e.feature) markSeen(featureKey(e));
  markSeen(`n:${e.id}`);
  const to = APP_ROUTES[e.cta.to];
  if (to) router.push(to as never); else void WebBrowser.openBrowserAsync(`${SITE_URL}${e.cta.to}`);
}

function Rise({ i, children, style }: { i: number; children: React.ReactNode; style?: object }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 520, delay: Math.min(i, 8) * 70, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(); }, [i, v]);
  return <Animated.View style={[{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }] }, style]}>{children}</Animated.View>;
}

function GoldButton({ label, onPress, ghost }: { label: string; onPress: () => void; ghost?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      {ghost
        ? <View style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(232,176,74,0.45)', backgroundColor: 'rgba(255,255,255,0.05)' }}><Text style={{ fontFamily: faces.regular, color: '#f5ecd7', fontSize: 14 }}>{label}</Text></View>
        : <LinearGradient colors={g.foil as unknown as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(156,107,10,0.6)', shadowColor: g.line, shadowOpacity: 0.5, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 5 }}><Text style={{ fontFamily: faces.medium, color: g.ink, fontSize: 14 }}>{label}</Text></LinearGradient>}
    </Pressable>
  );
}

function Card({ e, i, width, lead }: { e: NewsEntry; i: number; width: number; lead?: boolean }) {
  const unread = !isSeen(`n:${e.id}`);
  return (
    <Rise i={i} style={{ width }}>
      <View style={{ borderRadius: 26, overflow: 'hidden', backgroundColor: OBS1, borderWidth: 1, borderColor: `${e.accent}55`, flexDirection: lead ? 'row' : 'column', shadowColor: e.accent, shadowOpacity: 0.25, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6 }}>
        {unread ? <Ribbon label={e.badge} /> : null}
        <View style={{ width: lead ? '46%' : '100%', aspectRatio: lead ? undefined : 16 / 9, minHeight: lead ? 260 : undefined }}>
          <Image source={{ uri: imgUrl(e.image) }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={300} accessibilityIgnoresInvertColors />
          <LinearGradient colors={['transparent', 'rgba(11,13,20,0.85)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' }} />
        </View>
        <View style={{ flex: lead ? 1 : undefined, padding: 16, gap: 8 }}>
          <Text style={{ fontFamily: faces.regular, fontSize: 12, color: '#b9a98a', textAlign: 'right' }}>{when(e.at)}</Text>
          <Text accessibilityRole="header" style={{ fontFamily: faces.light, fontSize: lead ? 28 : 22, lineHeight: lead ? 40 : 32, color: '#fff6dc', textAlign: 'right' }}>{e.title}</Text>
          <Text style={{ fontFamily: faces.light, fontSize: 15, lineHeight: 25, color: '#dccfb2', textAlign: 'right' }}>{e.summary}</Text>
          {e.bullets.slice(0, 3).map((b) => (
            <View key={b} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: g.line, marginTop: 10 }} />
              <Text style={{ flex: 1, fontFamily: faces.light, fontSize: 14, lineHeight: 24, color: '#d6cab0', textAlign: 'right' }}>{b}</Text>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6, alignItems: 'center' }}>
            {e.cta ? <GoldButton label={e.cta.label} onPress={() => openCta(e)} /> : null}
            <GoldButton ghost label="شرح سريع" onPress={() => { tap(); play('nav'); router.push({ pathname: '/news-story', params: { at: e.id } }); }} />
          </View>
        </View>
      </View>
    </Rise>
  );
}

export default function News() {
  const { items } = useNews();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [f, setF] = useState<(typeof FILTERS)[number][0]>('all');
  const unread = unreadEntries(items).length;
  const pad = width >= 768 ? 28 : 16;
  const cols = width >= 1100 ? 3 : width >= 640 ? 2 : 1;
  const gap = 14;
  const inner = Math.min(width, 1600) - pad * 2;
  const cw = Math.floor((inner - gap * (cols - 1)) / cols);
  const list = useMemo(() => items.filter((e) => f === 'all' || (f === 'news' ? e.kind === 'announcement' || e.kind === 'deal' || e.kind === 'store' : e.kind === f)), [items, f]);
  const lead = cols === 3 && f === 'all' ? list.find((e) => e.pinned) : undefined;
  const rest = lead ? list.filter((e) => e !== lead) : list;
  const wide = width >= 768;
  useEffect(() => { play('nav'); }, []);
  return (
    <View style={{ flex: 1, backgroundColor: OBS0 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: 1600, padding: pad, paddingTop: insets.top + 12, gap: 18 }}>
          <Rise i={0}>
            <View style={{ borderRadius: 30, overflow: 'hidden', backgroundColor: OBS1, borderWidth: 1, borderColor: 'rgba(232,176,74,0.35)', flexDirection: wide ? 'row' : 'column' }}>
              <View style={{ flex: wide ? 1 : undefined, padding: wide ? 32 : 22, gap: 12, justifyContent: 'center' }}>
                <Text style={{ fontFamily: faces.light, fontSize: 11, letterSpacing: 2, color: g.line, textAlign: 'right' }}>SAFQA BULLETIN</Text>
                <Text accessibilityRole="header" style={{ fontFamily: faces.light, fontSize: wide ? 52 : 40, lineHeight: wide ? 70 : 56, color: '#fff6dc', textAlign: 'right' }}>نشرة <Text style={{ color: g.foil[1] }}>صفقة</Text></Text>
                <Text style={{ fontFamily: faces.light, fontSize: 16, lineHeight: 28, color: '#dccfb2', textAlign: 'right' }}>كل ميزة جديدة بشرحها وصورتها، وتحديثات وأخبار وعروض. مكان واحد، ومن غير ما تفوتك حاجة.</Text>
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
                  <GoldButton label="اعرف الجديد" onPress={() => { tap(); play('chime'); router.push('/news-story'); }} />
                  {unread ? <GoldButton ghost label="علّم الكل مقروء" onPress={() => { tap(); markSeen(items.flatMap((e) => [`n:${e.id}`, ...(e.feature ? [featureKey(e)] : [])])); }} /> : null}
                  <NewCount n={unread} />
                </View>
              </View>
              <View style={{ width: wide ? '42%' : '100%', aspectRatio: wide ? undefined : 1.6, minHeight: wide ? 280 : undefined }}>
                <Image source={{ uri: imgUrl('/news/hero.webp') }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={400} accessibilityIgnoresInvertColors />
                <LinearGradient colors={[wide ? OBS1 : 'transparent', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: wide ? 0.6 : 0, y: wide ? 0 : 1 }} style={{ position: 'absolute', inset: 0 }} />
              </View>
            </View>
          </Rise>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: 'row' }}>
            {FILTERS.map(([k, label]) => (
              <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: f === k }} onPress={() => { tap(); setF(k); }}>
                <View style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, backgroundColor: f === k ? g.foil[2] : 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: f === k ? 'rgba(156,107,10,0.7)' : 'rgba(255,255,255,0.1)' }}>
                  <Text style={{ fontFamily: faces.regular, fontSize: 14, color: f === k ? g.ink : '#e6dcc3' }}>{label}</Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent: 'flex-start' }}>
            {lead ? <Card e={lead} i={1} width={inner} lead /> : null}
            {rest.map((e, i) => <Card key={e.id} e={e} i={i + 2} width={cw} />)}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
