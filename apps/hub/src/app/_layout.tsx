import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { I18nManager } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Intro } from '../components/intro';
import { C } from '../lib/theme';

I18nManager.allowRTL(true);
I18nManager.forceRTL(true);
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function Root() {
  const [intro, setIntro] = useState(true);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'fade' }} />
      {intro ? (
        <Intro
          logo={require('../../assets/splash-icon.png')}
          glow={require('../../assets/intro-glow.png')}
          title="Safqa Hub"
          tagline="مركز قيادة صفقة"
          onShown={() => void SplashScreen.hideAsync().catch(() => undefined)}
          onDone={() => setIntro(false)}
        />
      ) : null}
    </SafeAreaProvider>
  );
}
