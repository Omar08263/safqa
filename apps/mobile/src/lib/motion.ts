// One place that decides whether UI motion (animations, confetti) may run:
// the in-app «animations» switch AND the phone's own «reduce motion» accessibility setting.
import { AccessibilityInfo } from 'react-native';
import { getState } from './store';

let systemReduce = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { systemReduce = v; }).catch(() => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { systemReduce = v; });

export const motionOK = () => !systemReduce && getState().settings.animations !== false;
