// Playback for bundled files, and for imported words at runtime.
// Bundled practice never calls the network. Imported words try the
// Free Dictionary API for a UK recording, then the device's en-GB voice.

let currentAudio = null;
let playbackToken = 0;
let wordPlaying = false;
const DICT_KEY = "vocabtrainer.v1.dict";

function haltPlayback() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

export function stopAudio() {
  playbackToken += 1;
  wordPlaying = false;
  haltPlayback();
}

export function isWordPlaying() {
  if (wordPlaying) return true;
  return Boolean(currentAudio && !currentAudio.paused && !currentAudio.ended);
}

export function practiceSpeechToken(round) {
  if (!round) return "";
  const place = round.phase === "study" ? (round.studyIndex ?? 0) : (round.index ?? 0);
  return `${round.phase}:${place}`;
}

export function bundledUrl(word, settings) {
  const rel = settings.voice === "tts" ? word.audioTts : word.audio;
  if (!rel) return "";
  return new URL(rel, document.baseURI).href;
}

export function playUrl(url) {
  haltPlayback();
  const audio = new Audio(url);
  currentAudio = audio;
  return audio.play();
}

function readDictCache() {
  try {
    return JSON.parse(localStorage.getItem(DICT_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeDictCache(cache) {
  localStorage.setItem(DICT_KEY, JSON.stringify(cache));
}

function licenseOk(license) {
  if (!license) return false;
  const blob = `${license.name || ""} ${license.url || ""}`.toLowerCase();
  if (/non-?commercial|\bnc\b|\bnd\b/.test(blob)) return false;
  return /\bby\b|public domain|\bcc0\b|by-sa/.test(blob);
}

export async function dictionaryUk(word) {
  const key = String(word || "").trim().toLowerCase();
  if (!key) return null;
  const cache = readDictCache();
  const hit = cache[key];
  if (hit && Date.now() - hit.at < 1000 * 60 * 60 * 24 * 30) return hit.url || null;
  const response = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`
  );
  if (!response.ok) {
    cache[key] = { url: null, at: Date.now() };
    writeDictCache(cache);
    return null;
  }
  const body = await response.json();
  const phonetics = (body[0] && body[0].phonetics) || [];
  const match = phonetics.find(
    (item) => item.audio && /-uk\./i.test(item.audio) && licenseOk(item.license)
  );
  const url = match ? match.audio : null;
  cache[key] = { url, at: Date.now() };
  writeDictCache(cache);
  return url;
}

function britishVoice() {
  if (typeof speechSynthesis === "undefined") return null;
  const voices = speechSynthesis.getVoices();
  return (
    voices.find((voice) => /en[-_]GB/i.test(voice.lang))
    || voices.find((voice) => /en[-_]GB/i.test(voice.name))
    || null
  );
}

export function speakWithDevice(text) {
  return new Promise((resolve, reject) => {
    if (typeof speechSynthesis === "undefined") {
      reject(new Error("no-speech"));
      return;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-GB";
    const voice = britishVoice();
    if (voice) utter.voice = voice;
    utter.onend = () => resolve({ voice: voice ? voice.name : "" });
    utter.onerror = () => reject(new Error("speech-error"));
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  });
}

export async function speakWord(word, settings) {
  const token = ++playbackToken;
  haltPlayback();
  wordPlaying = true;
  try {
    return await speakWordNow(word, settings);
  } finally {
    if (token === playbackToken) wordPlaying = false;
  }
}

async function speakWordNow(word, settings) {
  if (!word) return { via: "none" };
  if (word.origin !== "custom") {
    const url = bundledUrl(word, settings);
    if (!url) throw new Error("no-file");
    await playUrl(url);
    return { via: settings.voice === "tts" ? "piper" : word.audioKind || "file" };
  }
  if (settings.voice !== "tts") {
    try {
      const url = await dictionaryUk(word.word);
      if (url) {
        await playUrl(url);
        return { via: "dictionary" };
      }
    } catch {
      /* device voice below */
    }
  }
  await speakWithDevice(word.word);
  return { via: "device" };
}

if (typeof speechSynthesis !== "undefined") speechSynthesis.getVoices();
