import { passed, scorePercent } from "./grade.js";

export const PRACTICE_TYPES = ["en-zh", "zh-en", "dictation", "listen-meaning"];

export function shuffle(list, rng = Math.random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function choicesFor(word, bank, rng) {
  const correct = word.meaning;
  const seen = new Set([correct]);
  const options = [];
  for (const other of shuffle(bank, rng)) {
    if (!other.meaning || seen.has(other.meaning)) continue;
    seen.add(other.meaning);
    options.push(other.meaning);
    if (options.length === 3) break;
  }
  return shuffle([correct, ...options], rng);
}

export function questionType(mode, rng = Math.random) {
  if (mode === "mixed" || mode === "wrong") {
    return PRACTICE_TYPES[Math.floor(rng() * PRACTICE_TYPES.length)];
  }
  return mode;
}

export function buildRound({ words, bank, wrongBook, size, mode, rng = Math.random }) {
  const pool = mode === "wrong" ? words.filter((word) => wrongBook[word.id]) : words.slice();
  const due = shuffle(pool.filter((word) => wrongBook[word.id]), rng);
  const rest = shuffle(pool.filter((word) => !wrongBook[word.id]), rng);
  const ordered = mode === "wrong" ? due : due.concat(rest);
  const picked = shuffle(ordered.slice(0, Math.min(size, ordered.length)), rng);
  return picked.map((word) => {
    const type = questionType(mode, rng);
    const choices = type === "en-zh" || type === "listen-meaning"
      ? choicesFor(word, bank, rng)
      : null;
    return { wordId: word.id, type, choices };
  });
}

export function applyAnswer(book, word, ok, now = new Date().toISOString()) {
  const next = { ...book };
  if (ok) {
    const current = next[word.id];
    if (!current) return next;
    const remaining = current.remaining - 1;
    if (remaining <= 0) delete next[word.id];
    else next[word.id] = { ...current, remaining, updatedAt: now };
    return next;
  }
  next[word.id] = {
    remaining: 2,
    word: word.word,
    ipa: word.ipa || "",
    meaning: word.meaning,
    listId: word.listId,
    listName: word.listName,
    updatedAt: now,
  };
  return next;
}

export function summarise(round) {
  const total = round.questions.length;
  const correct = round.correct;
  return {
    correct,
    total,
    percent: scorePercent(correct, total),
    passed: passed(correct, total, round.threshold),
  };
}
