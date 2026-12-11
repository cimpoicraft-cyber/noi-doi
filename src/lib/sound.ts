let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext})
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function unlockAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

export function playTimerCompleteSound(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([180, 80, 240, 80, 320]);
    }

    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    // Warm sensual 3-note rising chime (D4 -> F#4 -> A4 -> D5)
    const notes = [
      {freq: 293.66, start: 0, duration: 0.9, gain: 0.2},
      {freq: 369.99, start: 0.18, duration: 0.9, gain: 0.18},
      {freq: 440.0, start: 0.36, duration: 1.0, gain: 0.2},
      {freq: 587.33, start: 0.54, duration: 1.4, gain: 0.22},
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      sub.type = 'triangle';
      sub.frequency.setValueAtTime(n.freq * 2, now + n.start);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.15, now + n.start);

      gainNode.gain.setValueAtTime(0.0001, now + n.start);
      gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        now + n.start + n.duration
      );

      osc.connect(gainNode);
      sub.connect(subGain);
      subGain.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + n.start);
      sub.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.05);
      sub.stop(now + n.start + n.duration + 0.05);
    }
  } catch {
    // Ignore playback errors cleanly
  }
}
