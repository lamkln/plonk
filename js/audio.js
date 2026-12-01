/** Tiny Web Audio bed. No files, no network. */

export function createAudio() {
  let ctx = null;
  let muted = false;
  let unlocked = false;

  function ac() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    return ctx;
  }

  async function unlock() {
    const c = ac();
    if (!c) return;
    if (c.state === "suspended") {
      try {
        await c.resume();
      } catch {}
    }
    unlocked = true;
  }

  function beep({ freq = 220, dur = 0.08, type = "sine", gain = 0.08, at = 0, slide = 0 }) {
    if (muted) return;
    const c = ac();
    if (!c || c.state !== "running") return;
    const t0 = c.currentTime + at;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock,
    setMuted(v) {
      muted = !!v;
    },
    isMuted() {
      return muted;
    },
    place() {
      beep({ freq: 196, dur: 0.07, type: "triangle", gain: 0.05 });
    },
    clear(lines) {
      const n = Math.max(1, lines || 1);
      for (let i = 0; i < n; i++) {
        beep({ freq: 392 + i * 80, dur: 0.12, type: "sine", gain: 0.06, at: i * 0.05 });
      }
    },
    allClear() {
      [392, 494, 587, 784].forEach((f, i) => beep({ freq: f, dur: 0.16, type: "sine", gain: 0.07, at: i * 0.08 }));
    },
    dead() {
      beep({ freq: 180, dur: 0.22, type: "sine", gain: 0.06, slide: -80 });
    },
    win() {
      [523, 659, 784].forEach((f, i) => beep({ freq: f, dur: 0.14, type: "triangle", gain: 0.06, at: i * 0.09 }));
    },
    combo() {
      beep({ freq: 660, dur: 0.1, type: "triangle", gain: 0.05, slide: 80 });
    },
  };
}
