const KEY = "vocabtrainer.v1";

export const DEFAULT_SETTINGS = {
  roundSize: 25,
  minutes: 10,
  threshold: 95,
  voice: "human",
  displayName: "Jade",
  selectedListIds: null,
  studyFirst: false,
};

function emptyState() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    wrongBook: {},
    history: [],
    customWords: [],
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    return {
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      wrongBook: parsed.wrongBook || {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
      customWords: Array.isArray(parsed.customWords) ? parsed.customWords : [],
    };
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function clampSettings(input) {
  const settings = { ...DEFAULT_SETTINGS, ...input };
  settings.roundSize = clampInt(settings.roundSize, 1, 100, 25);
  settings.minutes = clampInt(settings.minutes, 0, 180, 10);
  settings.threshold = clampInt(settings.threshold, 1, 100, 95);
  settings.voice = settings.voice === "tts" ? "tts" : "human";
  settings.displayName = String(settings.displayName || "Jade").trim().slice(0, 40) || "Jade";
  settings.studyFirst = Boolean(settings.studyFirst);
  if (settings.selectedListIds != null && !Array.isArray(settings.selectedListIds)) {
    settings.selectedListIds = null;
  }
  return settings;
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function exportPayload(state) {
  return {
    app: "vocab-trainer",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    wrongBook: state.wrongBook,
    history: state.history,
    customWords: state.customWords,
  };
}

export function applyImport(payload) {
  if (!payload || payload.app !== "vocab-trainer" || payload.version !== 1) {
    throw new Error("unrecognised-backup");
  }
  return {
    settings: clampSettings(payload.settings || {}),
    wrongBook: payload.wrongBook && typeof payload.wrongBook === "object" ? payload.wrongBook : {},
    history: Array.isArray(payload.history) ? payload.history.slice(0, 200) : [],
    customWords: Array.isArray(payload.customWords) ? payload.customWords : [],
  };
}

export function pushHistory(state, entry) {
  const history = [entry, ...state.history].slice(0, 200);
  return { ...state, history };
}
