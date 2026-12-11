// Short Web Audio cues. Nothing is loaded from the network.
// A short delay loop adds a little air. The tap is dry, so it is silent
// by 0.08s. Every other cue, including its tail, is silent by 0.6s.
// Pronunciation waits for cueDuration, the measured audible length
// (last sample above -60 dB of the peak) plus 2ms.

const KEY = "librelex.sound";

const REVERB = { delay: 0.09, feedback: 0.22, send: 0.32, lowpass: 2800 };

// Audible length to -60 dB of the peak, from a Chromium OfflineAudioContext
// render (the longer of 44100 Hz and 48000 Hz), plus 2ms so playback waits
// out the whole tail. node-web-audio-api measures a few milliseconds shorter.
const DURATION = {
  tap: 0.05,
  correct: 0.497,
  wrong: 0.424,
  start: 0.501,
  pass: 0.519,
  fail: 0.495,
};

const CUES = {
  tap: {
    wet: false,
    notes: [{ freq: 920, to: 1240, dur: 0.055, type: "triangle", gain: 0.045 }],
  },
  correct: {
    wet: true,
    notes: [
      { freq: 620, to: 980, dur: 0.26, gain: 0.09 },
      { freq: 980, to: 1480, dur: 0.28, type: "triangle", gain: 0.05, delay: 0.07 },
    ],
  },
  wrong: {
    wet: true,
    notes: [{ freq: 220, to: 140, dur: 0.3, type: "sine", gain: 0.06 }],
  },
  start: {
    wet: true,
    notes: [
      { freq: 392, to: 784, dur: 0.3, type: "triangle", gain: 0.07 },
      { freq: 784, to: 1175, dur: 0.24, gain: 0.04, delay: 0.08 },
    ],
  },
  pass: {
    wet: true,
    notes: [
      { freq: 523, to: 784, dur: 0.26, gain: 0.08 },
      { freq: 784, to: 1175, dur: 0.3, type: "triangle", gain: 0.06, delay: 0.09 },
    ],
  },
  fail: {
    wet: true,
    notes: [
      { freq: 311, to: 196, dur: 0.32, type: "sine", gain: 0.055 },
      { freq: 196, to: 146, dur: 0.26, type: "triangle", gain: 0.03, delay: 0.07 },
    ],
  },
};

let ctx = null;
let busyUntil = 0;

export function soundEnabled() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode or blocked storage */
  }
}

export function unlockSound() {
  if (!soundEnabled()) return;
  const audio = context();
  if (!audio || audio.state === "running") return;
  audio.resume().catch(() => {});
}

export function cueDuration(name) {
  return DURATION[name] || 0;
}

export function waitForSound() {
  return Math.max(0, busyUntil - performance.now());
}

function context() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) ctx = new AudioCtx();
  return ctx;
}

function markBusy(seconds) {
  busyUntil = Math.max(busyUntil, performance.now() + seconds * 1000);
}

function wireReverb(audio, master) {
  const delay = audio.createDelay(1);
  delay.delayTime.value = REVERB.delay;
  const feedback = audio.createGain();
  feedback.gain.value = REVERB.feedback;
  const tone = audio.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = REVERB.lowpass;
  const send = audio.createGain();
  send.gain.value = REVERB.send;
  send.connect(delay);
  delay.connect(master);
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  return send;
}

function voice(audio, master, send, { freq, to, dur, type = "sine", gain = 0.1, delay = 0 }) {
  const start = audio.currentTime + delay;
  const attack = Math.min(0.016, dur * 0.32);
  const floor = Math.max(1e-5, gain * 0.0002);
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(40, freq), start);
  if (to && to !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + dur);
  amp.gain.setValueAtTime(floor, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + attack);
  amp.gain.exponentialRampToValueAtTime(floor, start + dur);
  osc.connect(amp);
  amp.connect(master);
  if (send) amp.connect(send);
  osc.start(start);
  osc.stop(start + dur + 0.006);
}

// Schedule one cue on any AudioContext, including OfflineAudioContext.
export function scheduleCue(audio, name) {
  const spec = CUES[name];
  if (!spec) return 0;
  const master = audio.createGain();
  master.gain.value = 1.6;
  master.connect(audio.destination);
  const send = spec.wet ? wireReverb(audio, master) : null;
  for (const note of spec.notes) voice(audio, master, send, note);
  return cueDuration(name);
}

export const RESUME_LATE_MS = 100;

export function cueStillInTime(calledAt, now) {
  return now - calledAt <= RESUME_LATE_MS;
}

export function playSound(name) {
  if (!soundEnabled()) return 0;
  const audio = context();
  if (!audio) return 0;
  const seconds = cueDuration(name);
  if (!seconds) return 0;
  const calledAt = performance.now();
  const schedule = () => {
    if (audio.state !== "running") return;
    if (!cueStillInTime(calledAt, performance.now())) return;
    scheduleCue(audio, name);
  };
  if (audio.state === "running") schedule();
  else audio.resume().then(schedule).catch(() => {});
  markBusy(seconds);
  return seconds;
}
