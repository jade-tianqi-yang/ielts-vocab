import assert from "node:assert/strict";
import test from "node:test";
import { formatPercent, isCorrect, isTranslationCorrect, passed } from "../js/engine/grade.js";
import { mergeCustom, parseTable, rowsToWords } from "../js/engine/import.js";
import { applyAnswer, buildRound, requeue, selectRoundWords } from "../js/engine/session.js";
import { cueDuration, scheduleCue } from "../js/engine/sound.js";
import { assembleAnswer, blankSlots, hintKinds, practiceHead, presentSlots, spellSlots } from "../js/engine/spell.js";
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

test("sound cues are silent by their limits, including the reverb tail", async (t) => {
  for (const [name, limit] of Object.entries(SOUND_LIMIT)) {
    assert.ok(cueDuration(name) > 0 && cueDuration(name) <= limit, `${name} duration ${cueDuration(name)}`);
  }
  let OfflineAudioContext;
  try {
    ({ OfflineAudioContext } = await import("node-web-audio-api"));
  } catch (error) {
    t.skip(`OfflineAudioContext is not installed (${error.code || error.message})`);
    return;
  }
  for (const rate of [44100, 48000]) {
    for (const [name, limit] of Object.entries(SOUND_LIMIT)) {
      const ctx = new OfflineAudioContext(1, rate * 2, rate);
      const declared = scheduleCue(ctx, name);
      const rendered = await ctx.startRendering();
      const { seconds, peak } = audibleEnd(rendered);
      assert.ok(peak > 0.001, `${name} produced no signal`);
      assert.ok(seconds <= limit, `${name} at ${rate} Hz lasts ${seconds.toFixed(3)}s, limit ${limit}s`);
      assert.equal(declared, cueDuration(name));
      assert.ok(declared + 0.001 >= seconds, `${name} wait ${declared}s ends before the tail at ${seconds.toFixed(3)}s`);
      assert.ok(declared - seconds < 0.02, `${name} wait ${declared}s is longer than the ${seconds.toFixed(3)}s tail`);
    }
  }
});
