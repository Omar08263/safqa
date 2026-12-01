// Refined UI sounds for the app. Every cue is synthesised from scratch by scripts/make-sfx.mjs (no samples, no third-party audio)
// and encoded as a tiny mono AAC .m4a (1.7–6 KB each, all < 10 KB). Original work, released CC0-1.0.
// On by default but subtle: master volume defaults to 45 % (adjustable in Settings). iOS honours the silent switch
// (playsInSilentMode:false); Android follows the media volume. Remote kill-switch: the «ui_sounds» flag from Safqa Hub.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { flagOn } from './remote';

const SRC = {
  tap: require('../../assets/sfx/tap.m4a'), nav: require('../../assets/sfx/nav.m4a'), ok: require('../../assets/sfx/ok.m4a'), no: require('../../assets/sfx/no.m4a'),
  alert: require('../../assets/sfx/alert.m4a'), coin: require('../../assets/sfx/coin.m4a'), chime: require('../../assets/sfx/chime.m4a'),
  fav: require('../../assets/sfx/fav.m4a'), bell: require('../../assets/sfx/bell.m4a'), toggle: require('../../assets/sfx/toggle.m4a'), del: require('../../assets/sfx/del.m4a'),
} as const;
export type Cue = keyof typeof SRC;
const KEY = 'safqa.sound.v1';
const VOL_KEY = 'safqa.sound.vol.v1';
const DEFAULT_VOL = 0.45;
const players = new Map<Cue, AudioPlayer>();
let on = true, ready = false, master = DEFAULT_VOL;
const subs = new Set<(v: boolean) => void>();
const volSubs = new Set<(v: number) => void>();
export async function initSfx() {
  try { on = (await AsyncStorage.getItem(KEY)) !== 'off'; } catch {}
  try { const v = await AsyncStorage.getItem(VOL_KEY); if (v != null && !Number.isNaN(Number(v))) master = Math.min(1, Math.max(0, Number(v))); } catch {}
  try { await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }); } catch {}
  ready = true;
}
export const soundOn = () => on;
export const soundVolume = () => master;
export const onSound = (f: (v: boolean) => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const onVolume = (f: (v: number) => void) => { volSubs.add(f); return () => { volSubs.delete(f); }; };
export function setSound(v: boolean) { on = v; subs.forEach((f) => f(v)); void AsyncStorage.setItem(KEY, v ? 'on' : 'off'); if (v) play('ok'); }
export function setSoundVolume(v: number) { master = Math.min(1, Math.max(0, v)); volSubs.forEach((f) => f(master)); void AsyncStorage.setItem(VOL_KEY, String(master)); play('tap', 0.6); }
export function play(cue: Cue, volume = 0.55) {
  if (!on || !ready || master <= 0 || !flagOn('ui_sounds', true)) return;
  try {
    let p = players.get(cue);
    if (!p) { p = createAudioPlayer(SRC[cue]); players.set(cue, p); }
    p.volume = Math.min(1, volume * master / 0.45 * 0.6); void p.seekTo(0); p.play();
  } catch {}
}
