import assert from "node:assert/strict";
import test from "node:test";
import { formatPercent, isCorrect, isTranslationCorrect, passed } from "../js/engine/grade.js";
import { mergeCustom, parseTable, rowsToWords } from "../js/engine/import.js";
import { applyAnswer, buildRound, requeue } from "../js/engine/session.js";
import { assembleAnswer, blankSlots, practiceHead, presentSlots, spellSlots } from "../js/engine/spell.js";
import { migrateSettings } from "../js/engine/store.js";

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
  assert.equal(passed(48, 50, 95), true);
  assert.equal(passed(47, 50, 95), false);
  assert.equal(formatPercent(47, 50), "94");
  assert.equal(formatPercent(48, 50), "96");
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

test("saved 25-word 10-minute defaults move to 50 and 15", () => {
  const migrated = migrateSettings({ roundSize: 25, minutes: 10, displayName: "Jade" });
  assert.equal(migrated.roundSize, 50);
  assert.equal(migrated.minutes, 15);
  assert.equal(migrated.displayName, "Jade");
  assert.equal(migrated.defaultsVersion, 2);
  const custom = migrateSettings({ roundSize: 40, minutes: 12, defaultsVersion: 0 });
  assert.equal(custom.roundSize, 40);
  assert.equal(custom.minutes, 12);
  const kept = migrateSettings({ roundSize: 25, minutes: 10, defaultsVersion: 2 });
  assert.equal(kept.roundSize, 25);
  assert.equal(kept.minutes, 10);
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
