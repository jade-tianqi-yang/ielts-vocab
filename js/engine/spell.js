// Spelling slots for typed English questions.
// Parenthetical notes are not part of the answer the learner has to spell.
// A leading a / an / the is shown already filled. Spaces, hyphens and
// apostrophes stay visible instead of becoming empty slots.

const ARTICLE = /^(a|an|the)(?=\s)/i;

export function practiceHead(word) {
  return String(word?.word || "")
    .replace(/\s*\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function spellSlots(word) {
  const text = practiceHead(word);
  const slots = [];
  let rest = text;
  const article = rest.match(ARTICLE);
  if (article) {
    for (const char of article[1]) slots.push({ kind: "fixed", char: char.toLowerCase() });
    slots.push({ kind: "gap" });
    rest = rest.slice(article[0].length).trimStart();
  }
  let previousGap = false;
  for (const char of rest) {
    if (char === " ") {
      if (!previousGap) slots.push({ kind: "gap" });
      previousGap = true;
      continue;
    }
    previousGap = false;
    if (/[a-z]/i.test(char)) slots.push({ kind: "letter", char: char.toLowerCase() });
    else slots.push({ kind: "mark", char: char === "’" ? "'" : char });
  }
  return slots;
}

export function revealFirstLetters(slots, count = 2) {
  let left = count;
  return slots.map((slot) => {
    if (slot.kind === "letter" && left > 0) {
      left -= 1;
      return { kind: "fixed", char: slot.char };
    }
    return slot;
  });
}

export function slotText(slots) {
  return slots.map((slot) => (slot.kind === "gap" ? " " : slot.char)).join("");
}

export function blankSlots(slots) {
  return slots.filter((slot) => slot.kind === "letter").length;
}

export function assembleAnswer(slots, typed) {
  let index = 0;
  return slots.map((slot) => {
    if (slot.kind === "gap") return " ";
    if (slot.kind === "letter") {
      const char = typed[index] || "";
      index += 1;
      return char;
    }
    return slot.char;
  }).join("");
}

export function letterDiff(expected, given) {
  const target = String(expected ?? "");
  const answer = String(given ?? "");
  const length = Math.max(target.length, answer.length);
  const marks = [];
  for (let i = 0; i < length; i += 1) {
    const want = target[i] ?? "";
    const got = answer[i] ?? "";
    if (!got && want) marks.push({ char: want, status: "missing" });
    else if (!want && got) marks.push({ char: got, status: "extra" });
    else marks.push({ char: got, status: got.toLowerCase() === want.toLowerCase() ? "ok" : "bad" });
  }
  return marks;
}

export function blankedExample(word) {
  const head = practiceHead(word);
  const example = String(word?.example || "");
  if (!head || !example) return "";
  const pattern = head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(pattern, "i");
  if (!match.test(example)) return "";
  return example.replace(match, "______");
}

export function hintKinds(word) {
  const kinds = [];
  if (word?.pos) kinds.push("pos");
  if (blankedExample(word)) kinds.push("example");
  kinds.push("letters");
  return kinds;
}

export function pickHint(word, rng = Math.random) {
  const kinds = hintKinds(word);
  return { kind: kinds[Math.floor(rng() * kinds.length)] };
}

export function presentSlots(word, hint) {
  const slots = spellSlots(word);
  if (hint?.kind === "letters") return revealFirstLetters(slots, 2);
  return slots;
}

// One shared slot size when the whole answer fits between 22px and 28px.
// Otherwise 28px slots that wrap between words, with a single overlong word
// allowed to shrink, never below 18px.
export function slotLayout(available, groups, options = {}) {
  const wordGapMax = options.wordGapMax ?? 23;
  const letterGap = options.letterGap ?? 3;
  const slotMax = options.slotMax ?? 28;
  const slotMinLine = options.slotMinLine ?? 22;
  const wordGapMin = options.wordGapMin ?? 16;
  const slotFloor = options.slotFloor ?? 18;
  const counts = groups.filter((count) => count > 0);
  const letters = counts.reduce((sum, count) => sum + count, 0);
  const wordGaps = Math.max(0, counts.length - 1);
  const letterGaps = Math.max(0, letters - counts.length);
  const denom = letters + wordGaps * (wordGapMax / slotMax);
  const fit = denom > 0 ? (available - letterGaps * letterGap - 1) / denom : slotMax;
  if (counts.length && fit >= slotMinLine) {
    const slot = Math.min(slotMax, fit);
    const wordGap = Math.max(wordGapMin, (wordGapMax * slot) / slotMax);
    return {
      mode: "line",
      slot,
      wordGap,
      letterGap,
      groups: counts.map(() => ({ slot, letterGap })),
    };
  }
  return {
    mode: "wrap",
    wordGap: wordGapMax,
    letterGap,
    groups: counts.map((count) => {
      const gaps = Math.max(0, count - 1);
      const natural = count * slotMax + gaps * letterGap;
      if (natural <= available) return { slot: slotMax, letterGap };
      const fitted = count ? (available - gaps * letterGap) / count : slotMax;
      if (fitted >= slotFloor) return { slot: Math.min(slotMax, fitted), letterGap };
      const shrunkGap = gaps ? Math.max(0, (available - count * slotFloor) / gaps) : 0;
      return { slot: slotFloor, letterGap: shrunkGap };
    }),
  };
}
