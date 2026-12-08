// Mute/unmute toggle — one shared preference (localStorage `safqa.sound.muted`);
// every instance on the page stays in sync.
import { useEffect, useState } from 'react';
import { isSoundMuted, onSoundMutedChange, setSoundMuted, unlockAudio } from './sounds';

export function SoundToggle() {
  const [muted, setMutedState] = useState(() => isSoundMuted());
  useEffect(() => onSoundMutedChange(setMutedState), []);
  return (
    <button
      type="button"
      className="gm-sound-toggle"
      aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
      title={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
      onClick={() => { unlockAudio(); setSoundMuted(!muted); }}
    >
      {muted ? '🔇 صوت مكتوم' : '🔊 الصوت شغال'}
    </button>
  );
}
