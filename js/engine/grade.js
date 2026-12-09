// Answer checking for typed prompts. British and American spellings that
// differ by a regular pattern are both accepted. The comparison also
// ignores case, extra spaces, apostrophes and a leading a/an/the/to.

const ARTICLE = /^(?:a|an|the|to)\s+/;

const OUR_SKIP = new Set([
  "hour",
  "your",
  "our",
  "tour",
  "four",
  "pour",
  "flour",
  "scour",
  "sour",
  "devour",
]);

const WHOLE_PAIRS = [
  ["centre", "center"],
  ["metre", "meter"],
  ["litre", "liter"],
  ["theatre", "theater"],
  ["fibre", "fiber"],
  ["calibre", "caliber"],
  ["grey", "gray"],
  ["programme", "program"],
  ["defence", "defense"],
  ["offence", "offense"],
  ["licence", "license"],
  ["practise", "practice"],
  ["catalogue", "catalog"],
  ["dialogue", "dialog"],
  ["analogue", "analog"],
  ["judgement", "judgment"],
  ["aluminium", "aluminum"],
  ["aeroplane", "airplane"],
  ["draught", "draft"],
  ["travelled", "traveled"],
  ["travelling", "traveling"],
  ["labelled", "labeled"],
  ["cancelled", "canceled"],
  ["skilful", "skillful"],
  ["fulfil", "fulfill"],
  ["ageing", "aging"],
  ["mould", "mold"],
];

const SUFFIX_RULES = [
  [/(.*)isation$/, "$1ization"],
  [/(.*)ization$/, "$1isation"],
  [/(.*)ising$/, "$1izing"],
  [/(.*)izing$/, "$1ising"],
  [/(.*)ised$/, "$1ized"],
  [/(.*)ized$/, "$1ised"],
  [/(.*)ises$/, "$1izes"],
  [/(.*)izes$/, "$1ises"],
  [/(.*)iser$/, "$1izer"],
  [/(.*)izer$/, "$1iser"],
  [/(.*)ise$/, "$1ize"],
  [/(.*)ize$/, "$1ise"],
];

export function canon(input) {
  let text = String(input ?? "").toLowerCase().trim();
  text = text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  text = text.replace(/['.]/g, "");
  text = text.replace(/[-‐‑–—]/g, " ");
  text = text.replace(/[^a-z0-9\s]/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

function tokenVariants(token) {
  const out = new Set([token]);
  for (const [pattern, replacement] of SUFFIX_RULES) {
    if (pattern.test(token)) out.add(token.replace(pattern, replacement));
  }
  if (token.endsWith("our") && token.length > 4 && !OUR_SKIP.has(token)) {
    out.add(token.slice(0, -3) + "or");
  } else if (/our(able|ite|ful|ing|ed|y)$/.test(token) && !OUR_SKIP.has(token)) {
    out.add(token.replace("our", "or"));
  }
  for (const [british, american] of WHOLE_PAIRS) {
    if (token === british) out.add(american);
    if (token === american) out.add(british);
  }
  return out;
}

function expandPhrase(phrase) {
  const tokens = phrase.split(" ").filter(Boolean);
  if (!tokens.length) return new Set();
  let phrases = [""];
  for (const token of tokens) {
    const variants = [...tokenVariants(token)];
    const next = [];
    for (const prefix of phrases) {
      for (const variant of variants) {
        next.push(prefix ? `${prefix} ${variant}` : variant);
      }
    }
    phrases = next;
    if (phrases.length > 64) break;
  }
  const out = new Set(phrases);
  if (out.has("nerve racking")) out.add("nerve wracking");
  if (out.has("nerve wracking")) out.add("nerve racking");
  return out;
}

export function acceptableForms(word) {
  const raw = String(word.word || "");
  const withoutParen = raw.replace(/\([^)]*\)/g, " ");
  const parenAsWords = raw.replace(/[()]/g, " ");
  const bases = new Set();
  for (const text of [withoutParen, parenAsWords]) {
    const base = canon(text);
    if (!base) continue;
    bases.add(base);
    const stripped = base.replace(ARTICLE, "");
    if (stripped) bases.add(stripped);
  }
  const forms = new Set();
  for (const base of bases) {
    for (const form of expandPhrase(base)) forms.add(form);
  }
  return forms;
}

export function isCorrect(input, word) {
  const answer = canon(input);
  if (!answer) return false;
  return acceptableForms(word).has(answer);
}

export function isTranslationCorrect(input, word, bank) {
  if (isCorrect(input, word)) return true;
  const meaning = word.meaning;
  if (!meaning) return false;
  return bank.some((other) => other.meaning === meaning && isCorrect(input, other));
}

export function passed(correct, total, threshold) {
  if (!total || threshold == null) return false;
  return correct * 100 >= threshold * total;
}

export function scorePercent(correct, total) {
  if (!total) return 0;
  return Math.round(((correct * 100) / total) * 10) / 10;
}

export function formatPercent(correct, total) {
  const value = scorePercent(correct, total);
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
