// 🎉 Active occasion banner (from the Hub «المناسبات»). Reads /api/v2/events/active (KV + edge cache, never D1).
// Still artwork only (no animation) so it costs nothing on low-end phones and respects reduced motion.
import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { API_URL } from '../lib/api';
import { SITE_URL } from '../lib/data';
import { tap } from '../lib/feedback';
import { type as t } from '../lib/theme';

type Ev = { id: string; name: string; endsAt: string; theme: { accent: string; accent2: string }; banner: { title: string; subtitle: string; cta: string; href: string; art: string } };

function Lantern({ a, b }: { a: string; b: string }) {
  return (
    <Svg width={44} height={66} viewBox="0 0 64 96">
      <Line x1="32" y1="0" x2="32" y2="12" stroke={a} strokeWidth={1.5} />
      <Circle cx="32" cy="14" r="3.2" fill="none" stroke={a} strokeWidth={1.6} />
      <Path d="M18 24 Q32 18 46 24 L50 60 Q32 70 14 60 Z" fill={a} stroke={b} strokeWidth={1.6} />
      <Path d="M32 21 V66 M24 23 L21 62 M40 23 L43 62" stroke={b} strokeOpacity={0.55} strokeWidth={1.2} fill="none" />
      <Path d="M16 62 L48 62 L42 70 L22 70 Z" fill={b} />
      <Circle cx="32" cy="84" r="2.6" fill={a} />
    </Svg>
  );
}
function Star({ a }: { a: string }) {
  return <Svg width={52} height={52} viewBox="0 0 96 96"><Path d="M58 12 A36 36 0 1 0 84 66 A28 28 0 1 1 58 12 Z" fill={a} /></Svg>;
}

export function OccasionBanner() {
  const [ev, setEv] = useState<Ev | null>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => { fetch(`${API_URL}/api/v2/events/active`, { signal: AbortSignal.timeout?.(10_000) }).then((r) => (r.ok ? r.json() : null)).then((j) => setEv(j?.events?.[0] ?? null)).catch(() => undefined); }, []);
  if (!ev || hidden) return null;
  const days = Math.max(0, Math.floor((Date.parse(ev.endsAt) - Date.now()) / 86400_000));
  const light = /^#(f|e)/i.test(ev.theme.accent);
  return (
    <LinearGradient colors={[ev.theme.accent2, ev.theme.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 22, marginTop: 14, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        {ev.banner.art === 'lantern' ? <Lantern a={ev.theme.accent} b={ev.theme.accent2} /> : <Star a={light ? '#fff' : ev.theme.accent} />}
        <View style={{ flex: 1 }}>
          <Text style={[t.h3, { color: '#fff' }]}>{ev.banner.title}</Text>
          {ev.banner.subtitle ? <Text style={[t.small, { color: '#ffffffd9', marginTop: 2 }]}>{ev.banner.subtitle}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
            <Pressable accessibilityRole="button" onPress={() => { tap(); void WebBrowser.openBrowserAsync(`${SITE_URL}${ev.banner.href}`); }} style={{ backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}>
              <Text style={[t.title, { color: ev.theme.accent2 }]}>{ev.banner.cta}</Text>
            </Pressable>
            <Text style={[t.meta, { color: '#ffffffcc' }]}>{days ? `باقي ${days} يوم` : 'آخر يوم'}</Text>
          </View>
        </View>
        <Pressable accessibilityLabel="إخفاء المناسبة" onPress={() => setHidden(true)} hitSlop={12} style={{ position: 'absolute', top: 8, left: 8 }}><Text style={{ color: '#fff', fontSize: 16 }}>✕</Text></Pressable>
      </View>
    </LinearGradient>
  );
}
