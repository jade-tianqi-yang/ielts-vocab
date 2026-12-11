// Short Web Audio cues. Nothing is loaded from the network.
// A tiny delay loop stands in for a light reverb so the tones feel airy.

const KEY = "librelex.sound";

let ctx = null;
let master = null;
let send = null;
let busyUntil = 0;

export function soundEnabled() {
  return localStorage.getItem(KEY) !== "off";
}

export function setSoundEnabled(on) {
  localStorage.setItem(KEY, on ? "on" : "off");
}

export function unlockSound() {
  const audio = context();
  if (audio && audio.state === "suspended") audio.resume();
}

export function waitForSound() {
  return Math.max(0, busyUntil - performance.now());
}

function context() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (ctx) return ctx;
  ctx = new AudioCtx();
  master = ctx.createGain();
  master.gain.value = 0.2;
  const delay = ctx.createDelay();
  delay.delayTime.value = 0.09;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.22;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2800;
  send = ctx.createGain();
  send.gain.value = 0.32;
  send.connect(delay);
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  delay.connect(master);
  master.connect(ctx.destination);
  return ctx;
}

function markBusy(seconds) {
  busyUntil = Math.max(busyUntil, performance.now() + seconds * 1000);
}

function voice(audio, { freq, to, dur, type = "sine", gain = 0.1, delay = 0 }) {
  const start = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(40, freq), start);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + dur);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.03, dur * 0.35));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(amp);
  amp.connect(master);
  amp.connect(send);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

export function playSound(name) {
  if (!soundEnabled()) return 0;
  const audio = context();
  if (!audio) return 0;
  if (audio.state === "suspended") audio.resume();
  if (name === "tap") {
    voice(audio, { freq: 920, to: 1240, dur: 0.07, type: "triangle", gain: 0.045 });
    markBusy(0.08);
    return 0.08;
  }
  if (name === "correct") {
    voice(audio, { freq: 620, to: 980, dur: 0.32, gain: 0.09 });
    voice(audio, { freq: 980, to: 1480, dur: 0.42, type: "triangle", gain: 0.05, delay: 0.08 });
    markBusy(0.5);
    return 0.5;
  }
  if (name === "wrong") {
    voice(audio, { freq: 220, to: 140, dur: 0.38, type: "sine", gain: 0.06 });
    markBusy(0.4);
    return 0.4;
  }
  if (name === "start") {
    voice(audio, { freq: 392, to: 784, dur: 0.45, type: "triangle", gain: 0.07 });
    voice(audio, { freq: 784, to: 1175, dur: 0.36, gain: 0.04, delay: 0.1 });
    markBusy(0.5);
    return 0.5;
  }
  if (name === "pass") {
    voice(audio, { freq: 523, to: 784, dur: 0.34, gain: 0.08 });
    voice(audio, { freq: 784, to: 1175, dur: 0.46, type: "triangle", gain: 0.06, delay: 0.12 });
    markBusy(0.58);
    return 0.58;
  }
  if (name === "fail") {
    voice(audio, { freq: 311, to: 196, dur: 0.48, type: "sine", gain: 0.055 });
    voice(audio, { freq: 196, to: 146, dur: 0.4, type: "triangle", gain: 0.03, delay: 0.08 });
    markBusy(0.55);
    return 0.55;
  }
  return 0;
}
