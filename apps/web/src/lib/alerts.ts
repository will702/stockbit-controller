const SOUND_PREF_KEY = 'sbc_sound_enabled';

export type AlertChimeKind = 'info' | 'warning' | 'error' | 'proposal' | 'success';

export function loadSoundPreference(): boolean {
  try {
    const val = localStorage.getItem(SOUND_PREF_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function saveSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function playAlertChime(kind: AlertChimeKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const tones: Array<{ freq: number; delay: number; dur: number }> =
      kind === 'proposal'
        ? [
            { freq: 784, delay: 0, dur: 0.08 },
            { freq: 1046.5, delay: 0.09, dur: 0.12 },
          ]
        : kind === 'warning' || kind === 'error'
          ? [
              { freq: 523.25, delay: 0, dur: 0.1 },
              { freq: 392, delay: 0.11, dur: 0.14 },
            ]
          : kind === 'success'
            ? [{ freq: 880, delay: 0, dur: 0.09 }]
            : [{ freq: 660, delay: 0, dur: 0.07 }];

    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.delay);
      gain.gain.setValueAtTime(0.04, now + t.delay);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t.delay + t.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t.delay);
      osc.stop(now + t.delay + t.dur);
    }
  } catch {
    // Ignore audio context autoplay errors
  }
}
