# Sounds, motion and visuals — design notes & licences

All audio and artwork shipped by Safqa is **original work generated in code and released CC0-1.0** (public domain). No third-party samples, no stock audio, no stock illustrations.

| Surface | Sounds | Size | Where |
|---|---|---|---|
| Site | 26 cues synthesised live with WebAudio (tap, nav, toggle, success, error, fav, unfav, alert-set, delete, deal, coin, …) | **0 bytes** (code) | `apps/web/src/lib/sound.ts` |
| Hub | 12 cues synthesised live with WebAudio | **0 bytes** (code) | `apps/admin/public/asmr.js` |
| App | 11 cues rendered by `apps/mobile/scripts/make-sfx.mjs` → mono AAC `.m4a` | 1.7–6.1 KB each (**all < 10 KB**, the script fails the build above 10 KB) | `apps/mobile/assets/sfx/*.m4a` |

## Settings (all three surfaces)
- Sound on/off + volume. **Default ON but subtle** (site 40 %, Hub 35 %, app 45 % of an already quiet mix).
- Silent mode: iOS app `playsInSilentMode:false`; Safari `navigator.audioSession.type='ambient'` (obeys the silent switch); nothing plays from a hidden tab. Android has no web/Expo API to read the ringer mode — the app follows the media volume.
- Animations toggle (`calm` on the site, «حركات وتأثيرات» in the Hub and app) **plus** `prefers-reduced-motion` / the phone's reduce-motion setting. Haptics (app: `expo-haptics`, site: `navigator.vibrate`) have their own switch.

## Arabic text rule (never break)
No persistent `transform` / `filter` / `letter-spacing` / `font-feature-settings` on any element that contains Arabic text or on its ancestors.
- Press feedback is a one-shot keyframe (`fx-dip`) that ends on `transform: none` (was: scale held while the finger is down).
- Hover depth = `box-shadow` / `border-color` only.
- Entrances use `animation-fill-mode: backwards`, so nothing keeps a forwards-filled transform layer afterwards.
- Decorative motion lives on separate layers: ambient background (`.fx-ambient`), SVG shapes inside illustrations, confetti canvas.
- Known, deliberate exception: the price **ticker marquee** on the home page moves by definition.
- `/workspace/safqa-anim/tools/shot.mjs` audits computed styles of every Arabic text element and its ancestors, and the layout-shift score, at 360/768/1024.
