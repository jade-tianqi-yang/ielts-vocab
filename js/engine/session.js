import { passed, scorePercent } from "./grade.js";
import { pickHint, practiceHead } from "./spell.js";

export const PRACTICE_TYPES = ["en-zh", "zh-en", "zh-en-choice", "dictation", "listen-meaning"];

export function shuffle(list, rng = Math.random) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function meaningChoices(word, bank, rng) {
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

function englishChoices(word, bank, rng) {
  const correct = practiceHead(word);
  const seen = new Set([correct.toLowerCase()]);
  const options = [];
  for (const other of shuffle(bank, rng)) {
    const label = practiceHead(other);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    options.push(label);
    if (options.length === 3) break;
  }
  return shuffle([correct, ...options], rng);
}

export function makeQuestion(word, type, bank, rng = Math.random) {
  const typed = type === "zh-en" || type === "dictation";
  return {
    wordId: word.id,
    type,
    choices: type === "zh-en-choice"
      ? englishChoices(word, bank, rng)
      : (type === "en-zh" || type === "listen-meaning" ? meaningChoices(word, bank, rng) : null),
    hint: typed ? pickHint(word, rng) : null,
  };
}

export function requeue(queue, wordId, ok, delay = 2) {
  if (ok) return queue.slice();
  const next = queue.slice();
  next.splice(Math.min(delay, next.length), 0, wordId);
  return next;
}

export function questionType(mode, rng = Math.random) {
  if (mode === "mixed" || mode === "wrong") {
    return PRACTICE_TYPES[Math.floor(rng() * PRACTICE_TYPES.length)];
  }
  return mode;
}

export const ROUND_CAP = 40;

function wordKey(word) {
  return practiceHead(word).toLowerCase();
}

function preferWrong(words, wrongBook) {
  const byKey = new Map();
  for (const word of words) {
    const key = wordKey(word);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || (wrongBook[word.id] && !wrongBook[existing.id])) byKey.set(key, word);
  }
  return [...byKey.values()];
}

export function selectRoundWords({ groups, wrongBook = {}, cap = ROUND_CAP, rng = Math.random } = {}) {
  const lists = (groups || []).map((group) => (group || []).filter(Boolean)).filter((group) => group.length);
  if (!lists.length) return [];
  if (lists.length === 1) {
    const unique = preferWrong(lists[0], wrongBook);
    const due = shuffle(unique.filter((word) => wrongBook[word.id]), rng);
    const rest = shuffle(unique.filter((word) => !wrongBook[word.id]), rng);
    return shuffle(due.concat(rest).slice(0, cap), rng);
  }
  const unique = preferWrong(lists.flat(), wrongBook);
  const due = shuffle(unique.filter((word) => wrongBook[word.id]), rng);
  const restByList = new Map();
  for (const word of unique) {
    if (wrongBook[word.id]) continue;
    const bucket = restByList.get(word.listId) || [];
    bucket.push(word);
    restByList.set(word.listId, bucket);
  }
  for (const [id, bucket] of restByList) restByList.set(id, shuffle(bucket, rng));
  const picked = [];
  const seen = new Set();
  for (const word of due) {
    if (picked.length >= cap) break;
    const key = wordKey(word);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(word);
  }
  const ids = [...restByList.keys()];
  let progressed = true;
  while (picked.length < cap && progressed) {
    progressed = false;
    for (const id of ids) {
      const bucket = restByList.get(id);
      if (!bucket) continue;
      while (bucket.length) {
        const word = bucket.shift();
        const key = wordKey(word);
        if (seen.has(key)) continue;
        seen.add(key);
        picked.push(word);
        progressed = true;
        break;
      }
      if (picked.length >= cap) break;
    }
  }
  return shuffle(picked, rng);
}

export function buildRound({ words, bank, wrongBook, size, mode, rng = Math.random }) {
  const pool = mode === "wrong" ? words.filter((word) => wrongBook[word.id]) : words.slice();
  const due = shuffle(pool.filter((word) => wrongBook[word.id]), rng);
  const rest = shuffle(pool.filter((word) => !wrongBook[word.id]), rng);
  const ordered = mode === "wrong" ? due : due.concat(rest);
  const picked = shuffle(ordered.slice(0, Math.min(size, ordered.length)), rng);
  return picked.map((word) => makeQuestion(word, questionType(mode, rng), bank, rng));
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
