const KEY = "vocabtrainer.v1";

export const DEFAULT_SETTINGS = {
  minutes: 15,
  threshold: 95,
  defaultsVersion: 2,
  voice: "human",
  displayName: "Jade",
  selectedListIds: null,
  studyFirst: false,
};

export function migrateSettings(raw) {
  const settings = { ...(raw || {}) };
  const version = Number(settings.defaultsVersion) || 0;
  if (version < 2) {
    const size = settings.roundSize == null ? 25 : Number(settings.roundSize);
    const minutes = settings.minutes == null ? 10 : Number(settings.minutes);
    if (size === 25 && minutes === 10) settings.minutes = 15;
    settings.defaultsVersion = 2;
  }
  return settings;
}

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
      settings: clampSettings(migrateSettings({ ...DEFAULT_SETTINGS, ...(parsed.settings || {}) })),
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
  delete settings.roundSize;
  settings.minutes = clampInt(settings.minutes, 0, 180, 15);
  settings.defaultsVersion = Number(settings.defaultsVersion) || 2;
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
    settings: clampSettings(migrateSettings(payload.settings || {})),
    wrongBook: payload.wrongBook && typeof payload.wrongBook === "object" ? payload.wrongBook : {},
    history: Array.isArray(payload.history) ? payload.history.slice(0, 200) : [],
    customWords: Array.isArray(payload.customWords) ? payload.customWords : [],
  };
}

export function pushHistory(state, entry) {
  const history = [entry, ...state.history].slice(0, 200);
  return { ...state, history };
}

export function dayKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function practiceSummary(history, now = new Date()) {
  const list = Array.isArray(history) ? history.filter((item) => item && typeof item === "object") : [];
  const rounds = list.length;
  const passedCount = list.filter((item) => item.passed === true).length;
  const failedCount = list.filter((item) => item.passed === false).length;
  const passRate = rounds ? Math.round((passedCount * 1000) / rounds) / 10 : 0;
  const days = new Set(list.map((item) => dayKey(item.date)).filter(Boolean));
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (days.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { rounds, passedCount, failedCount, passRate, practiceDays: days.size, streak };
}
