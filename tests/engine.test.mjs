import assert from "node:assert/strict";
import test from "node:test";
import { formatPercent, isCorrect, isTranslationCorrect, passed } from "../js/engine/grade.js";
import { mergeCustom, parseTable, rowsToWords } from "../js/engine/import.js";
import { applyAnswer, buildRound, requeue, selectRoundWords } from "../js/engine/session.js";
import { practiceSpeechToken } from "../js/engine/audio.js";
import { cueDuration, cueStillInTime, scheduleCue } from "../js/engine/sound.js";
import { assembleAnswer, blankSlots, hintKinds, practiceHead, presentSlots, slotLayout, spellSlots } from "../js/engine/spell.js";
import { migrateSettings, practiceSummary } from "../js/engine/store.js";

function word(text, extra = {}) {
  return { id: extra.id || text, word: text, meaning: extra.meaning || text, ipa: "", ...extra };
}

test("typed answers ignore case, spaces and apostrophes", () => {
  const fair = word("That's a fair point.");
  assert.equal(isCorrect("  that's a fair point ", fair), true);
  assert.equal(isCorrect("thats a fair point", fair), true);
  assert.equal(isCorrect("that is a fair point", fair), false);
});

test("British and American spelling variants", () => {
  assert.equal(isCorrect("prioritize", word("prioritise")), true);
  assert.equal(isCorrect("subsidize", word("subsidise")), true);
  assert.equal(isCorrect("subsidise", word("subsidize")), true);
  assert.equal(isCorrect("in favor of", word("in favour of")), true);
  assert.equal(isCorrect("nerve-wracking", word("nerve-racking")), true);
  assert.equal(isCorrect("commercialized", word("commercialised")), true);
});

test("a leading article or to is optional", () => {
  assert.equal(isCorrect("tenant", word("a tenant")), true);
  assert.equal(isCorrect("begin with", word("to begin with")), true);
  assert.equal(isCorrect("run over", word("run over (time)")), true);
});

test("the pass mark is at least the threshold", () => {
  assert.equal(passed(24, 25, 95), true);
  assert.equal(passed(23, 25, 95), false);
  assert.equal(passed(38, 40, 95), true);
  assert.equal(passed(37, 40, 95), false);
  assert.equal(passed(32, 33, 95), true);
  assert.equal(passed(31, 33, 95), false);
  assert.equal(formatPercent(37, 40), "92.5");
  assert.equal(formatPercent(32, 33), "97");
});

test("a spelling hint skips a missing part of speech and example", () => {
  assert.deepEqual(hintKinds({ word: "genre" }), ["letters"]);
  assert.deepEqual(hintKinds({ word: "genre", pos: "", example: "" }), ["letters"]);
  assert.deepEqual(hintKinds({ word: "grant", pos: "n." }), ["pos", "letters"]);
});

test("spelling slots keep spaces, articles, hyphens and drop parentheses", () => {
  const heritage = spellSlots({ word: "cultural heritage" });
  assert.deepEqual(heritage.filter((slot) => slot.kind === "letter").map((slot) => slot.char).join(""), "culturalheritage");
  assert.equal(heritage.filter((slot) => slot.kind === "gap").length, 1);
  assert.equal(blankSlots(heritage), 16);

  const arts = spellSlots({ word: "the arts" });
  assert.deepEqual(arts.filter((slot) => slot.kind === "fixed").map((slot) => slot.char), ["t", "h", "e"]);
  assert.equal(blankSlots(arts), 4);
  assert.equal(arts.some((slot) => slot.kind === "gap"), true);

  const fix = spellSlots({ word: "a short-term fix" });
  assert.equal(fix[0].kind, "fixed");
  assert.equal(fix[0].char, "a");
  assert.equal(fix.some((slot) => slot.kind === "mark" && slot.char === "-"), true);

  const phrase = spellSlots({ word: "run over (time)" });
  assert.equal(practiceHead({ word: "run over (time)" }), "run over");
  assert.equal(phrase.some((slot) => slot.char === "("), false);
  assert.equal(blankSlots(phrase), 7);

  const point = spellSlots({ word: "That's a fair point." });
  assert.equal(point.some((slot) => slot.kind === "mark" && slot.char === "'"), true);
  assert.equal(assembleAnswer(presentSlots({ word: "grant" }, { kind: "letters" }), ""), "gr");
});

test("saved 25-word 10-minute defaults move the timer to 15 minutes", () => {
  const migrated = migrateSettings({ roundSize: 25, minutes: 10, displayName: "Jade" });
  assert.equal(migrated.minutes, 15);
  assert.notEqual(migrated.roundSize, 50);
  assert.equal(migrated.displayName, "Jade");
  assert.equal(migrated.defaultsVersion, 2);
  const custom = migrateSettings({ roundSize: 40, minutes: 12, defaultsVersion: 0 });
  assert.equal(custom.minutes, 12);
  const kept = migrateSettings({ roundSize: 25, minutes: 10, defaultsVersion: 2 });
  assert.equal(kept.minutes, 10);
});

test("one class uses every word, and never more than 40", () => {
  const one = Array.from({ length: 33 }, (_, index) => word(`w${index}`, { id: `a${index}`, listId: "c12" }));
  assert.equal(selectRoundWords({ groups: [one], rng: () => 0 }).length, 33);
  const long = Array.from({ length: 45 }, (_, index) => word(`x${index}`, { id: `b${index}`, listId: "c1" }));
  const capped = selectRoundWords({ groups: [long], wrongBook: { b44: { remaining: 2 } }, rng: () => 0.3 });
  assert.equal(capped.length, 40);
  assert.equal(capped.some((item) => item.id === "b44"), true);
});

test("several classes share 40 words, wrong words first, no duplicates", () => {
  const left = Array.from({ length: 30 }, (_, index) => word(index === 0 ? "grant" : `a${index}`, { id: `a${index}`, listId: "c12" }));
  const right = Array.from({ length: 30 }, (_, index) => word(index === 0 ? "grant" : `b${index}`, { id: `b${index}`, listId: "c13" }));
  const wrongBook = { a1: { remaining: 2 }, b2: { remaining: 2 } };
  const picked = selectRoundWords({ groups: [left, right], wrongBook, rng: () => 0.1 });
  assert.equal(picked.length, 40);
  const ids = picked.map((item) => item.id);
  assert.equal(ids.includes("a1"), true);
  assert.equal(ids.includes("b2"), true);
  assert.equal(new Set(picked.map((item) => item.word)).size, picked.length);
  const fromLeft = picked.filter((item) => item.listId === "c12" && !wrongBook[item.id]).length;
  const fromRight = picked.filter((item) => item.listId === "c13" && !wrongBook[item.id]).length;
  assert.ok(Math.abs(fromLeft - fromRight) <= 1);
  const small = selectRoundWords({
    groups: [
      [word("one", { id: "1", listId: "c1" }), word("two", { id: "2", listId: "c1" })],
      [word("two", { id: "3", listId: "c2" }), word("three", { id: "4", listId: "c2" })],
    ],
    rng: () => 0,
  });
  assert.equal(small.length, 3);
});

test("practice summary counts rounds, pass rate and consecutive days", () => {
  const now = new Date(2026, 11, 10, 15, 0, 0);
  const summary = practiceSummary([
    { date: new Date(2026, 11, 10, 9).toISOString(), passed: true },
    { date: new Date(2026, 11, 9, 9).toISOString(), passed: false },
    { date: new Date(2026, 11, 8, 9).toISOString(), passed: true },
    { date: new Date(2026, 11, 1, 9).toISOString(), passed: true },
    { passed: true },
  ], now);
  assert.equal(summary.rounds, 5);
  assert.equal(summary.passedCount, 4);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.passRate, 80);
  assert.equal(summary.practiceDays, 4);
  assert.equal(summary.streak, 3);
});

test("a consolidation miss returns a few questions later", () => {
  assert.deepEqual(requeue(["b", "c"], "a", false, 2), ["b", "c", "a"]);
  assert.deepEqual(requeue(["b"], "a", true, 2), ["b"]);
  assert.deepEqual(requeue([], "a", false, 2), ["a"]);
});

test("same Chinese gloss accepts either headword only in translation", () => {
  const bank = [word("subsidise", { meaning: "补贴" }), word("subsidy", { meaning: "补贴" })];
  assert.equal(isTranslationCorrect("subsidy", bank[0], bank), true);
  assert.equal(isCorrect("subsidy", bank[0]), false);
});

test("a wrong word leaves the book after two later correct answers", () => {
  let book = {};
  const item = word("grant", { meaning: "拨款", listId: "class-12", listName: "Class 12" });
  book = applyAnswer(book, item, false, "t1");
  assert.equal(book.grant.remaining, 2);
  book = applyAnswer(book, item, true, "t2");
  assert.equal(book.grant.remaining, 1);
  book = applyAnswer(book, item, false, "t3");
  assert.equal(book.grant.remaining, 2);
  book = applyAnswer(book, item, true, "t4");
  book = applyAnswer(book, item, true, "t5");
  assert.equal(book.grant, undefined);
});

test("csv and pasted lines become custom words", () => {
  const rows = parseTable("word,meaning,ipa,list\nsubsidise,补贴,/ˈsʌbsɪdaɪz/,补充\ngrant,拨款\n");
  const imported = rowsToWords(rows);
  assert.equal(imported.words.length, 2);
  assert.equal(imported.words[0].listName, "补充");
  assert.equal(imported.words[0].origin, "custom");
  assert.equal(imported.words[1].meaning, "拨款");
  const pasted = rowsToWords(parseTable("alleviate - 缓解"));
  assert.equal(pasted.words[0].word, "alleviate");
  assert.equal(pasted.words[0].meaning, "缓解");
  const replaced = mergeCustom(
    [{ id: "old", listId: imported.words[0].listId, word: "old" }],
    imported.words.filter((item) => item.listName === "补充")
  );
  assert.equal(replaced.some((item) => item.word === "old"), false);
  assert.equal(replaced.some((item) => item.word === "subsidise"), true);
});

test("a wrong-word round uses only the wrong book", () => {
  const words = [word("a"), word("b"), word("c")];
  const questions = buildRound({
    words,
    bank: words,
    wrongBook: { b: { remaining: 2 } },
    size: 25,
    mode: "wrong",
    rng: () => 0.2,
  });
  assert.deepEqual(questions.map((question) => question.wordId), ["b"]);
});

const SOUND_LIMIT = {
  tap: 0.08,
  correct: 0.6,
  wrong: 0.6,
  start: 0.6,
  pass: 0.6,
  fail: 0.6,
};

function audibleEnd(buffer, db = -60) {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
  const thresh = peak * 10 ** (db / 20);
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    if (Math.abs(data[i]) > thresh) last = i;
  }
  return { seconds: last / buffer.sampleRate, peak };
}

// A tiny OfflineAudioContext that implements only the nodes scheduleCue uses.
// `node --test tests/engine.test.mjs` renders every cue with it; no extra package.
class CueParam {
  constructor(value) {
    this.value = value;
    this.events = [];
  }

  setValueAtTime(value, time) {
    this.events.push({ type: "set", value, time });
  }

  exponentialRampToValueAtTime(value, time) {
    this.events.push({ type: "exp", value, time });
  }

  valueAt(time) {
    let prev = null;
    for (const event of this.events) {
      if (event.time > time) {
        if (!prev || event.type !== "exp" || event.time <= prev.time) return prev ? prev.value : this.value;
        const p = (time - prev.time) / (event.time - prev.time);
        const from = Math.max(1e-8, prev.value);
        return from * (event.value / from) ** p;
      }
      prev = event;
    }
    return prev ? prev.value : this.value;
  }
}

class CueNode {
  constructor() {
    this.inputs = [];
  }

  connect(dest) {
    dest.inputs.push(this);
  }
}

class CueOfflineContext {
  constructor(channels, length, sampleRate) {
    this.sampleRate = sampleRate;
    this.length = length;
    this.currentTime = 0;
    this.destination = new CueNode();
    this.delays = [];
    this.filters = [];
    this.oscillators = [];
  }

  createGain() {
    const node = new CueNode();
    node.kind = "gain";
    node.gain = new CueParam(1);
    return node;
  }

  createDelay() {
    const node = new CueNode();
    node.kind = "delay";
    node.delayTime = new CueParam(0);
    node.buffer = new Float32Array(this.length);
    this.delays.push(node);
    return node;
  }

  createBiquadFilter() {
    const node = new CueNode();
    node.kind = "biquad";
    node.frequency = new CueParam(350);
    node.x1 = 0;
    node.x2 = 0;
    node.y1 = 0;
    node.y2 = 0;
    node.coeffs = null;
    this.filters.push(node);
    return node;
  }

  createOscillator() {
    const node = new CueNode();
    node.kind = "osc";
    node.type = "sine";
    node.frequency = new CueParam(440);
    node.phase = 0;
    node.started = null;
    node.stopped = Infinity;
    node.start = (time) => { node.started = time; };
    node.stop = (time) => { node.stopped = time; };
    this.oscillators.push(node);
    return node;
  }

  startRendering() {
    const rate = this.sampleRate;
    const data = new Float32Array(this.length);
    for (const filter of this.filters) filter.coeffs = lowpassCoeffs(filter.frequency.value, rate);
    const memo = new Map();
    const readDelay = (node, index) => {
      const lag = Math.round(node.delayTime.value * rate);
      const at = index - lag;
      return at >= 0 ? node.buffer[at] : 0;
    };
    const wave = (node, time) => {
      if (node.started == null || time < node.started || time >= node.stopped) return 0;
      const freq = node.frequency.valueAt(time);
      const p = node.phase;
      node.phase += freq / rate;
      if (node.type === "triangle") {
        const x = p - Math.floor(p);
        return x < 0.5 ? 4 * x - 1 : 3 - 4 * x;
      }
      return Math.sin(2 * Math.PI * p);
    };
    const pull = (node, index, time) => {
      if (memo.has(node)) return memo.get(node);
      let value = 0;
      if (node.kind === "osc") value = wave(node, time);
      else if (node.kind === "delay") value = readDelay(node, index);
      else if (node.kind === "biquad") {
        const x = node.inputs.reduce((sum, input) => sum + pull(input, index, time), 0);
        const { b0, b1, b2, a1, a2 } = node.coeffs;
        value = b0 * x + b1 * node.x1 + b2 * node.x2 - a1 * node.y1 - a2 * node.y2;
        node.x2 = node.x1;
        node.x1 = x;
        node.y2 = node.y1;
        node.y1 = value;
      } else {
        const input = node.inputs.reduce((sum, source) => sum + pull(source, index, time), 0);
        value = node.gain ? input * node.gain.valueAt(time) : input;
      }
      memo.set(node, value);
      return value;
    };
    for (let index = 0; index < data.length; index += 1) {
      memo.clear();
      const time = index / rate;
      data[index] = pull(this.destination, index, time);
      for (const delay of this.delays) {
        const input = delay.inputs.reduce((sum, source) => sum + pull(source, index, time), 0);
        delay.buffer[index] = input;
      }
    }
    return {
      sampleRate: rate,
      getChannelData() { return data; },
    };
  }
}

function lowpassCoeffs(frequency, sampleRate) {
  const q = 1;
  const w0 = 2 * Math.PI * frequency / sampleRate;
  const alpha = Math.sin(w0) / (2 * q);
  const cosine = Math.cos(w0);
  const b0 = (1 - cosine) / 2;
  const b1 = 1 - cosine;
  const b2 = (1 - cosine) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosine;
  const a2 = 1 - alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

const SOUND_PEAK = {
  tap: [0.04, 0.1],
  correct: [0.08, 0.16],
  wrong: [0.08, 0.16],
  start: [0.08, 0.16],
  pass: [0.08, 0.16],
  fail: [0.08, 0.16],
};

test("sound cues are silent by their limits, including the reverb tail", () => {
  for (const rate of [44100, 48000]) {
    for (const [name, limit] of Object.entries(SOUND_LIMIT)) {
      const ctx = new CueOfflineContext(1, rate * 2, rate);
      const declared = scheduleCue(ctx, name);
      const rendered = ctx.startRendering();
      const { seconds, peak } = audibleEnd(rendered);
      const [low, high] = SOUND_PEAK[name];
      assert.ok(peak >= low && peak <= high, `${name} peak ${peak.toFixed(3)} is outside ${low}–${high}`);
      assert.ok(seconds <= limit, `${name} at ${rate} Hz lasts ${seconds.toFixed(3)}s, limit ${limit}s`);
      assert.equal(declared, cueDuration(name));
      assert.ok(declared + 0.001 >= seconds, `${name} wait ${declared}s ends before the tail at ${seconds.toFixed(3)}s`);
      assert.ok(declared - seconds < 0.02, `${name} wait ${declared}s is longer than the ${seconds.toFixed(3)}s tail`);
    }
  }
});

test("a late audio resume does not play over the pronunciation", () => {
  assert.equal(cueStillInTime(0, 0), true);
  assert.equal(cueStillInTime(0, 100), true);
  assert.equal(cueStillInTime(0, 101), false);
  assert.equal(cueStillInTime(5000, 5090), true);
  assert.equal(cueStillInTime(5000, 5120), false);
});

test("each study card has its own pronunciation token", () => {
  const first = practiceSpeechToken({ phase: "study", index: 0, studyIndex: 0 });
  const second = practiceSpeechToken({ phase: "study", index: 0, studyIndex: 1 });
  assert.equal(first, "study:0");
  assert.equal(second, "study:1");
  assert.notEqual(first, second);
  assert.equal(practiceSpeechToken({ phase: "ask", index: 2, studyIndex: 4 }), "ask:2");
  assert.equal(practiceSpeechToken(null), "");
});

test("spelling slots share one width when the phrase fits on a line", () => {
  const gap = 1.35 * 17;
  const pace = slotLayout(347, [4, 4, 4], { wordGapMax: gap });
  assert.equal(pace.mode, "line");
  assert.ok(pace.slot >= 22 && pace.slot <= 28, `slot ${pace.slot}`);
  assert.ok(pace.wordGap >= 16 && pace.wordGap <= gap + 0.01, `gap ${pace.wordGap}`);
  assert.equal(new Set(pace.groups.map((group) => group.slot)).size, 1);

  const pace360 = slotLayout(332, [4, 4, 4], { wordGapMax: gap });
  assert.equal(pace360.mode, "line");
  assert.ok(pace360.slot >= 22 && pace360.slot <= 28);

  const pace320 = slotLayout(292, [4, 4, 4], { wordGapMax: gap });
  assert.equal(pace320.mode, "wrap");
  assert.ok(pace320.groups.every((group) => group.slot === 28));

  const island = slotLayout(347, [3, 5, 4, 6, 6], { wordGapMax: gap });
  assert.equal(island.mode, "wrap");
  assert.ok(island.groups.every((group) => group.slot === 28));

  const energy = slotLayout(292, [16], { wordGapMax: gap });
  assert.equal(energy.mode, "wrap");
  assert.ok(energy.groups[0].slot >= 18 && energy.groups[0].slot < 22);
});
