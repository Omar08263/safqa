import { Tabs } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';
import { NewDot } from '../../components/new-badge';
import { useUnread } from '../../lib/news';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BellIcon, FlameIcon, HomeIcon, MenuIcon, SearchIcon } from '../../components/icons';
import { nav } from '../../lib/feedback';
import { brand } from '../../lib/brand';
import { useColors, useMode } from '../../lib/theme';

export default function TabsLayout() {
  const c = useColors();
  const mode = useMode();
  // One brand colour for navigation everywhere (design system v2: same as the site header/rail and the Hub).
  const tint = (_s: keyof typeof brand.sections) => brand.cta[mode].text;
  const insets = useSafeAreaInsets();
  const unread = useUnread().count;
  const { width, height } = useWindowDimensions();
  const tablet = width >= 700;
  // Tablets in landscape (and big screens) get a side rail like the site, so content uses the full width.
  const rail = width >= 900 && width > height;
  return (
    <Tabs
      screenListeners={{ tabPress: () => nav() }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: brand.cta[mode].text,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        tabBarPosition: rail ? 'left' : 'bottom',
        tabBarVariant: rail ? 'material' : 'uikit',
        tabBarLabelPosition: rail ? 'below-icon' : tablet ? 'beside-icon' : 'below-icon',
        tabBarItemStyle: { minHeight: 48 },
        tabBarStyle: rail
          ? { backgroundColor: c.card, borderColor: c.line, width: 96, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }
          : { backgroundColor: c.card, borderTopColor: c.line, height: 60 + insets.bottom, paddingBottom: insets.bottom + 6, paddingTop: 6 },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ tabBarActiveTintColor: tint('deals'), title: 'الرئيسية', tabBarAccessibilityLabel: 'الرئيسية: أحسن العروض', tabBarIcon: ({ color }) => <HomeIcon color={String(color)} /> }} />
      <Tabs.Screen name="search" options={{ tabBarActiveTintColor: tint('deals'), title: 'بحث', tabBarAccessibilityLabel: 'دوّر على منتج', tabBarIcon: ({ color }) => <SearchIcon color={String(color)} /> }} />
      <Tabs.Screen name="hot" options={{ tabBarActiveTintColor: brand.cta[mode].text, title: 'السخن', tabBarAccessibilityLabel: 'الصفقات السخنة من كل المتاجر', tabBarIcon: ({ color }) => <FlameIcon color={String(color)} /> }} />
      <Tabs.Screen name="radar" options={{ href: null }} />
      <Tabs.Screen name="watchlist" options={{ tabBarActiveTintColor: tint('radar'), title: 'المراقبة', tabBarAccessibilityLabel: 'المنتجات اللي بتراقبها', tabBarIcon: ({ color }) => <BellIcon color={String(color)} /> }} />
      <Tabs.Screen name="more" options={{ tabBarActiveTintColor: tint('tools'), title: 'المزيد', tabBarAccessibilityLabel: 'أدوات وإعدادات', tabBarIcon: ({ color }) => <View><MenuIcon color={String(color)} />{unread > 0 ? <NewDot size={9} style={{ position: 'absolute', top: -2, end: -4 }} /> : null}</View> }} />
    </Tabs>
  );
}
