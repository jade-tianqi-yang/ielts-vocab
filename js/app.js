import { isWordPlaying, practiceSpeechToken, speakWord, stopAudio } from "./engine/audio.js";
import { formatPercent, isCorrect, isTranslationCorrect } from "./engine/grade.js";
import { mergeCustom, parseTable, rowsToWords } from "./engine/import.js";
import { applyAnswer, makeQuestion, questionType, requeue, selectRoundWords, shuffle } from "./engine/session.js";
import { assembleAnswer, blankedExample, practiceHead, presentSlots, slotLayout } from "./engine/spell.js";
import { playSound, setSoundEnabled, soundEnabled, unlockSound, waitForSound } from "./engine/sound.js";
import { applyImport, clampSettings, exportPayload, loadState, practiceSummary, pushHistory, saveState } from "./engine/store.js";

const MODES = [
  ["en-zh", "英译中", "看英文，选中文"],
  ["zh-en-choice", "中选英", "看中文，选英文"],
  ["zh-en", "中译英", "看中文，拼写"],
  ["dictation", "听音写词", "听发音，拼写"],
  ["listen-meaning", "听音选义", "听发音，选中文"],
  ["mixed", "混合", "五种题穿插"],
  ["wrong", "错词回炉", "只练错词本"],
];

const MODE_LABEL = Object.fromEntries(MODES.map(([id, label]) => [id, label]));
MODE_LABEL.consolidate = "巩固错词";
const CHOICE_TYPES = new Set(["en-zh", "zh-en-choice", "listen-meaning"]);
const SPELL_TYPES = new Set(["zh-en", "dictation"]);

let state = loadState();
let bank = { lists: [], words: [] };
let credits = null;
let round = null;
let chosenMode = "en-zh";
let homeNote = "";
let importPreview = null;
let importDraft = "";
let playStatus = "";
let timerId = 0;
let speakTimer = 0;
let speakQueued = false;

const THEME_KEY = "librelex.theme";
const app = document.querySelector("#app");

function systemTheme() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(choice) {
  const theme = choice === "light" || choice === "dark" ? choice : systemTheme();
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === "dark" ? "#000000" : "#f4f5f7";
}

function themeButton() {
  const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const next = theme === "dark" ? "浅色" : "深色";
  const soundOn = soundEnabled();
  return `<button type="button" class="theme-btn" data-action="sound" aria-pressed="${soundOn}" aria-label="音效">音效</button><button type="button" class="theme-btn" data-action="theme" aria-label="切换为${next}">${next}</button>`;
}

function syncKeyboardInset() {
  const view = window.visualViewport;
  if (!view) return;
  const inset = Math.max(0, window.innerHeight - view.height - view.offsetTop);
  document.documentElement.style.setProperty("--vv-height", `${Math.round(view.height)}px`);
  document.documentElement.style.setProperty("--vv-top", `${Math.round(view.offsetTop)}px`);
  const practice = location.hash === "#/practice" && Boolean(document.querySelector(".panel.practice"));
  const zoomed = view.scale > 1.01;
  document.documentElement.classList.toggle("kb", practice && !zoomed && inset > 80);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function allWords() {
  return bank.words.concat(state.customWords);
}

function customLists() {
  const map = new Map();
  for (const word of state.customWords) {
    if (!map.has(word.listId)) {
      map.set(word.listId, { id: word.listId, name: word.listName, count: 0, custom: true });
    }
    map.get(word.listId).count += 1;
  }
  return [...map.values()];
}

function visibleLists() {
  return bank.lists.map((list) => ({ ...list, custom: false })).concat(customLists());
}

function activeListIds() {
  const known = new Set(visibleLists().map((list) => list.id));
  if (state.settings.selectedListIds == null) {
    return bank.lists.map((list) => list.id).filter((id) => known.has(id));
  }
  return state.settings.selectedListIds.filter((id) => known.has(id));
}

function selectedWords() {
  const ids = new Set(activeListIds());
  return allWords().filter((word) => ids.has(word.listId));
}

function selectedGroups() {
  return activeListIds().map((id) => allWords().filter((word) => word.listId === id));
}

function wordsForRound(mode, options = {}) {
  if (options.allWrong) {
    return selectRoundWords({
      groups: [allWords().filter((word) => state.wrongBook[word.id])],
      wrongBook: state.wrongBook,
    });
  }
  if (mode === "wrong") {
    const groups = selectedGroups()
      .map((group) => group.filter((word) => state.wrongBook[word.id]))
      .filter((group) => group.length);
    return selectRoundWords({ groups, wrongBook: state.wrongBook });
  }
  return selectRoundWords({ groups: selectedGroups(), wrongBook: state.wrongBook });
}

function findWord(id) {
  return allWords().find((word) => word.id === id) || null;
}

function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatSeconds(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatDate(iso) {
  const date = new Date(iso);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${hours}:${minutes}`;
}

function listsLabel(ids) {
  const names = ids.map((id) => visibleLists().find((list) => list.id === id)?.name || id);
  const numbers = names.map((name) => {
    const match = /Class\s+(\d+)/.exec(name);
    return match ? Number(match[1]) : null;
  });
  if (numbers.length && numbers.every((number) => number != null)) {
    const sorted = [...numbers].sort((a, b) => a - b);
    const contiguous = sorted.every((number, index) => index === 0 || number === sorted[index - 1] + 1);
    if (contiguous && sorted.length > 3) return `Class ${sorted[0]}–${sorted[sorted.length - 1]}`;
    return sorted.map((number) => `Class ${number}`).join("、");
  }
  return names.join("、");
}

function saveRound() {
  if (round) sessionStorage.setItem("vocabtrainer.round", JSON.stringify(round));
  else sessionStorage.removeItem("vocabtrainer.round");
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function render() {
  const route = location.hash || "#/";
  let html = "";
  if (route === "#/settings") html = renderSettings();
  else if (route === "#/import") html = renderImport();
  else if (route === "#/wrong") html = renderWrong();
  else if (route === "#/history") html = renderHistory();
  else if (route === "#/credits") html = renderCredits();
  else if (route === "#/practice" && round && round.phase !== "done") html = renderPractice();
  else if (route === "#/result" && round?.result) html = renderResult(round.result);
  else html = renderHome();
  app.innerHTML = html;
  afterRender();
}

function renderHome() {
  const ids = new Set(activeListIds());
  const count = selectedWords().length;
  const wrongCount = Object.keys(state.wrongBook).length;
  const chips = visibleLists().map((list) => `
    <button type="button" class="chip ${ids.has(list.id) ? "on" : ""}" data-action="toggle-list" data-id="${esc(list.id)}">
      <span class="chip-name">${esc(list.name)}</span>
      <small>${list.count} 词${list.custom ? " · 导入" : ""}</small>
    </button>`).join("");
  const modes = MODES.map(([id, label, hint]) => `
    <button type="button" class="mode ${chosenMode === id ? "on" : ""}" data-action="mode" data-mode="${id}">
      ${label}${id === "wrong" ? ` · ${wrongCount}` : ""}
      <span>${hint}</span>
    </button>`).join("");
  return `
    <header class="top">
      <div class="brand"><h1>LibreLex</h1><p class="sub">内置 Jade 的 IELTS 词库，也可以导入自己的词表</p></div>
      <div class="top-actions">
        <button type="button" class="text-btn" data-action="go" data-href="#/settings">设置</button>
        ${themeButton()}
      </div>
    </header>
    <section class="panel">
      <h2>词表</h2>
      <div class="row-actions">
        <button type="button" class="text-btn" data-action="select-all">全选</button>
        <button type="button" class="text-btn" data-action="select-none">全不选</button>
      </div>
      <div class="chips">${chips}</div>
      <p class="fine" style="margin-top:10px">已选 ${ids.size} 个词表 · ${count} 个词</p>
    </section>
    <section class="panel">
      <h2>练习方式</h2>
      <div class="modes">${modes}</div>
      <label class="check home-help"><input type="checkbox" id="study-first" ${state.settings.studyFirst ? "checked" : ""}> <span>先学一遍：看单词、音标、意思，并听发音，然后再开始计时</span></label>
      <button type="button" class="primary sweep" data-action="start">开始 · ${esc(MODE_LABEL[chosenMode])} · ${wordsForRound(chosenMode).length} 词</button>
      ${homeNote ? `<p class="note home-help">${esc(homeNote)}</p>` : ""}
      <p class="fine home-help" style="margin-top:8px">选 1 个词表就练完它（最多 40 个）；选多个词表一共 40 个，先练错词。${state.settings.minutes ? `${state.settings.minutes} 分钟` : "不限时"} · 及格线 ${state.settings.threshold}%。</p>
    </section>
    <nav class="home-grid">
      <button type="button" data-action="go" data-href="#/wrong">错词本 ${wrongCount}</button>
      <button type="button" data-action="go" data-href="#/history">练习记录</button>
      <button type="button" data-action="go" data-href="#/import">导入词表</button>
      <button type="button" data-action="go" data-href="#/credits">发音来源</button>
    </nav>
    <p class="fine home-help home-caption">成绩、错词和导入的词只保存在这台设备上。</p>`;
}

function renderSettings() {
  const settings = state.settings;
  return `
    ${backHeader("设置")}
    <section class="panel">
      <p class="fine">一轮的词数按所选词表决定：只选一个词表就练完它，最多 40 个；选两个或更多，一共 40 个。错词本里的词优先。</p>
      <label class="field">时间限制（分钟，0 表示不限时）<input id="set-minutes" type="number" min="0" max="180" value="${settings.minutes}"></label>
      <label class="field">及格线（%）<input id="set-threshold" type="number" min="1" max="100" value="${settings.threshold}"></label>
      <label class="field">成绩卡上的名字<input id="set-name" type="text" maxlength="40" value="${esc(settings.displayName)}"></label>
      <p class="fine">发音</p>
      <div class="segment">
        <button type="button" class="mode ${settings.voice !== "tts" ? "on" : ""}" data-action="voice" data-voice="human">真人优先<span>有录音就放录音</span></button>
        <button type="button" class="mode ${settings.voice === "tts" ? "on" : ""}" data-action="voice" data-voice="tts">只用合成音<span>内置词统一用 Piper 英音</span></button>
      </div>
      <p class="fine" style="margin-top:8px">导入的词没有打包录音。选「只用合成音」时，这些词改用手机自己的英语语音，并优先 en-GB。</p>
    </section>`;
}

function renderImport() {
  const preview = importPreview
    ? `<p>将写入 ${importPreview.words.length} 个词，词表：${esc(importPreview.lists.join("、") || "（无）")}。跳过 ${importPreview.skipped} 行。同名词表会被替换。</p>`
    : `<p class="fine">每行一个词。可以是 CSV，也可以用制表符、竖线，或「英文 - 中文」。</p>`;
  const lists = customLists().map((list) => `
    <li><strong>${esc(list.name)}</strong> · ${list.count} 词
      <button type="button" class="ghost" data-action="delete-list" data-id="${esc(list.id)}">删除</button></li>`).join("");
  return `
    ${backHeader("导入词表")}
    <section class="panel">
      <textarea class="answer" id="import-text" placeholder="word,meaning,ipa,list&#10;subsidise,补贴,/ˈsʌbsɪdaɪz/,我的词表&#10;grant,拨款">${esc(importDraft)}</textarea>
      <div class="bar" style="margin-top:8px">
        <label class="secondary" style="display:grid;place-items:center">选择 CSV<input id="import-file" type="file" accept=".csv,text/csv,text/plain" hidden></label>
        <button type="button" class="secondary" data-action="preview-import">检查</button>
      </div>
      <div class="fine" style="margin:8px 0">${preview}</div>
      <button type="button" class="primary" data-action="save-import" ${importPreview?.words.length ? "" : "disabled"}>保存到本机</button>
    </section>
    <section class="panel"><h2>已导入</h2><ul class="history">${lists || "<li>还没有导入的词表。</li>"}</ul></section>`;
}

function renderWrong() {
  const items = Object.entries(state.wrongBook).map(([id, item]) => {
    const live = findWord(id) || item;
    return `<li><strong>${esc(live.word)}</strong> <span class="ipa">${esc(live.ipa || "")}</span><br>${esc(live.meaning || "")}<br><span class="fine">再答对 ${item.remaining} 次移出</span></li>`;
  }).join("");
  return `
    ${backHeader("错词本")}
    <section class="panel">
      <p class="fine">答错会进入这里。之后要再答对两次才会移出；中途再错，就重新数两次。</p>
      <ul class="history">${items || "<li>现在没有错词。</li>"}</ul>
      <button type="button" class="primary" style="margin-top:12px" data-action="start-wrong">练习这些词</button>
    </section>`;
}

function kindLabel(item) {
  if (!item || (item.mode == null && item.consolidation == null)) return "未记录";
  return item.mode === "consolidate" || item.consolidation ? "巩固" : "普通";
}

function renderHistory() {
  const summary = practiceSummary(state.history);
  const items = state.history.map((item) => {
    const total = Number.isFinite(Number(item.total)) ? Number(item.total) : null;
    const correct = Number.isFinite(Number(item.correct)) ? Number(item.correct) : null;
    const score = correct != null && total != null ? `${correct}/${total}` : "成绩未记录";
    const passed = item.passed == null ? "未记录" : (item.passed ? "通过" : "未通过");
    const seconds = Number.isFinite(Number(item.seconds)) ? `用时 ${formatSeconds(Number(item.seconds))}` : "用时未记录";
    return `
      <li class="log-row">
        <strong>${item.date ? formatDate(item.date) : "日期未记录"}</strong>
        <span class="tag ${item.passed ? "" : "no"}">${esc(passed)}</span>
        <span class="fine">${esc(kindLabel(item))} · ${total == null ? "词数未记录" : `${total} 词`} · ${esc(score)} · ${esc(seconds)}</span>
      </li>`;
  }).join("");
  const rate = summary.rounds ? `${summary.passRate}%` : "—";
  return `
    ${backHeader("练习记录")}
    <section class="panel">
      <div class="summary">
        <div><strong>${summary.rounds}</strong><span>总轮数</span></div>
        <div><strong>${summary.passedCount}</strong><span>通过</span></div>
        <div><strong>${summary.failedCount}</strong><span>未通过</span></div>
        <div><strong>${rate}</strong><span>通过率</span></div>
        <div><strong>${summary.practiceDays}</strong><span>练习天数</span></div>
      </div>
      <div class="bar">
        <button type="button" class="secondary" data-action="export">导出备份</button>
        <label class="secondary" style="display:grid;place-items:center">导入备份<input id="backup-file" type="file" accept="application/json,.json" hidden></label>
      </div>
      <ul class="history" style="margin-top:12px">${items || "<li>还没有练习记录。</li>"}</ul>
    </section>`;
}

function renderCredits() {
  if (!credits) {
    return `${backHeader("发音来源")}<section class="panel"><p>正在读取 credits…</p></section>`;
  }
  const summary = credits.summary || {};
  const voice = credits.ttsVoice || {};
  const human = (credits.files || []).filter((row) => row.kind === "human");
  const query = (document.getElementById("credit-filter")?.value || "").trim().toLowerCase();
  const shown = human.filter((row) => !query || `${row.word} ${row.author} ${row.license}`.toLowerCase().includes(query));
  const rows = shown.map((row) => `
    <li><strong>${esc(row.word)}</strong> · ${esc(row.author)} · ${esc(row.license)}
      ${row.sourceUrl ? `<br><a href="${esc(row.sourceUrl)}" target="_blank" rel="noreferrer">来源页面</a>` : ""}
      ${row.audioUrl ? ` · <a href="${esc(row.audioUrl)}" target="_blank" rel="noreferrer">音频</a>` : ""}
    </li>`).join("");
  return `
    ${backHeader("发音来源")}
    <section class="panel">
      <p>${summary.human || 0} 条真人录音 · ${summary.tts || 0} 条合成 · 共 ${summary.entries || 0} 条，覆盖全部内置词。</p>
      <p class="fine">${esc(credits.processing || "")}</p>
    </section>
    <section class="panel">
      <h2>合成音</h2>
      <p>${esc(voice.engine)} · ${esc(voice.voice)} · ${esc(voice.speaker)}</p>
      <p class="fine">${esc(voice.note || "")}</p>
      <p class="fine">数据集 <a href="${esc(voice.datasetUrl || "https://www.openslr.org/109/")}" target="_blank" rel="noreferrer">${esc(voice.dataset || "Hi-Fi TTS")}</a>，许可 ${esc(voice.license)}。合成音频可以再分发，但要保留署名。</p>
    </section>
    <section class="panel">
      <h2>真人录音</h2>
      <p class="fine">来自 Free Dictionary API 指向的维基词典 / Wikimedia Commons 文件，只收文件名带 -uk 的英音。每条的许可证以 credits 为准，常见是 CC BY-SA，也有 CC BY。使用和再分发都要署名；CC BY-SA 的改编还要以相同许可分享。</p>
      <input class="answer" id="credit-filter" placeholder="搜索单词或作者" value="${esc(query)}">
      <ul class="credit-list">${rows || "<li>没有匹配的录音。</li>"}</ul>
    </section>`;
}

function backHeader(title) {
  return `<header class="top"><button type="button" class="text-btn" data-action="go" data-href="#/">返回</button><h1 class="page-title">${esc(title)}</h1><div class="top-actions">${themeButton()}</div></header>`;
}

function renderPractice() {
  if (round.phase === "study") return renderStudy();
  return renderQuestion();
}

function renderStudy() {
  const word = findWord(round.questions[round.studyIndex].wordId);
  const total = round.questions.length;
  return `
    ${practiceHeader("先学一遍")}
    <section class="panel">
      <p class="fine">${round.studyIndex + 1} / ${total}</p>
      <div class="progress-line"><span style="width:${((round.studyIndex + 1) / total) * 100}%"></span></div>
      ${promptHtml(word.word)}
      <p class="ipa">${esc(word.ipa || "")}</p>
      <p class="meaning">${esc(word.meaning)}</p>
      ${word.example ? `<p class="example">${esc(word.example)}</p>` : ""}
      <p class="fine" id="play-status">${esc(playStatus)}</p>
      <div class="bar" style="margin-top:12px">
        <button type="button" class="secondary" data-action="replay">再听</button>
        <button type="button" class="primary" data-action="study-next">${round.studyIndex + 1 === total ? "开始计时练习" : "下一个"}</button>
      </div>
    </section>`;
}

function renderSlots(word, question) {
  const slots = presentSlots(word, question.hint);
  const typed = round.letters || "";
  let index = 0;
  const words = [[]];
  for (const slot of slots) {
    if (slot.kind === "gap") {
      if (words[words.length - 1].length) words.push([]);
      continue;
    }
    words[words.length - 1].push(slot);
  }
  const groups = words.filter((group) => group.length);
  const letterCount = groups.reduce((sum, group) => sum + group.length, 0);
  const html = groups.map((group) => {
    const cells = group.map((slot) => {
      if (slot.kind === "mark") return `<span class="slot-mark">${esc(slot.char)}</span>`;
      if (slot.kind === "fixed") return `<span class="slot fixed">${esc(slot.char)}</span>`;
      const char = typed[index] || "";
      index += 1;
      return `<span class="slot${char ? " filled" : ""}" data-blank>${esc(char) || " "}</span>`;
    }).join("");
    return `<span class="slot-word" style="--n:${group.length}">${cells}</span>`;
  }).join("");
  const letterGaps = Math.max(0, letterCount - groups.length);
  return `<div class="slot-measure" style="--n:${letterCount};--words:${groups.length};--letter-gaps:${letterGaps}"><div class="slots" aria-hidden="true">${html}</div></div>`;
}

function hintLine(word, hint) {
  if (!hint) return "";
  if (hint.kind === "pos" && word.pos) return `<p class="hint">词性 ${esc(word.pos)}</p>`;
  if (hint.kind === "example") {
    const text = blankedExample(word);
    if (text) return `<p class="hint">${esc(text)}</p>`;
  }
  if (hint.kind === "letters") return `<p class="hint">前两个字母已经写出</p>`;
  return "";
}

function openLetterCount(word, question) {
  return presentSlots(word, question.hint).filter((slot) => slot.kind === "letter").length;
}

function correctChoice(question, word) {
  return question.type === "zh-en-choice" ? practiceHead(word) : word.meaning;
}

function promptHtml(text, extra = "") {
  const longest = String(text || "").split(/\s+/).reduce((max, part) => Math.max(max, part.length), 1);
  const cls = extra ? `prompt-word ${extra}` : "prompt-word";
  return `<p class="${cls}" style="--len:${longest}">${esc(text)}</p>`;
}

function renderQuestion() {
  const question = round.questions[round.index];
  const word = findWord(question.wordId);
  const total = round.questions.length;
  const listen = question.type === "dictation" || question.type === "listen-meaning";
  const spelling = SPELL_TYPES.has(question.type);
  const asking = round.phase === "ask";
  const typeLabel = MODE_LABEL[question.type] || question.type;
  const roundLabel = MODE_LABEL[round.mode] || round.mode;
  const showWord = question.type === "en-zh" || !asking;
  const limit = round.minutes ? ` / ${round.minutes}:00` : "";
  const progressText = round.mode === "consolidate"
    ? `${round.mastered || 0} / ${round.goal} 已巩固`
    : `${round.index + 1} / ${total}`;
  const progressWidth = round.mode === "consolidate"
    ? ((round.mastered || 0) / round.goal) * 100
    : ((round.index + 1) / total) * 100;
  let prompt = "";
  if (listen && asking && question.type !== "dictation") prompt = promptHtml("听一听", "listen");
  else if (showWord && !(listen && asking && !spelling)) {
    prompt = promptHtml(practiceHead(word));
    if (question.type === "en-zh" || !asking) prompt += `<p class="ipa">${esc(word.ipa || "")}</p>`;
  }
  const secondaryParts = [];
  if (spelling || question.type === "zh-en-choice" || !asking) {
    secondaryParts.push(`<p class="meaning">${esc(word.meaning)}</p>`);
  }
  if (spelling) secondaryParts.push(hintLine(word, question.hint));
  const secondary = secondaryParts.join("");
  let answerArea = "";
  if (question.choices) {
    const right = correctChoice(question, word);
    answerArea = `<div class="choices">${question.choices.map((choice, index) => {
      const good = !asking && choice === right;
      const bad = !asking && !round.lastCorrect && choice === round.lastAnswer;
      const tag = asking ? "button" : "div";
      const action = asking ? ` type="button" data-action="choose" data-index="${index}"` : "";
      return `<${tag} class="choice${good ? " good" : ""}${bad ? " bad" : ""}"${action}>${esc(choice)}</${tag}>`;
    }).join("")}</div>`;
  } else if (spelling) {
    const tone = asking ? "" : (round.lastCorrect ? " good" : " bad");
    answerArea = `<div class="spell-field${tone}">${renderSlots(word, question)}
      <input id="spell-input" class="spell-input" type="text" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" aria-label="拼写" value="${esc(round.letters || "")}" ${asking ? "" : "disabled"}></div>`;
  }
  const canReplay = listen || question.type === "en-zh" || question.type === "zh-en-choice";
  const finished = round.index + 1 >= round.questions.length;
  const primaryLabel = asking && spelling ? "提交" : (finished && !asking ? "查看成绩" : "下一题");
  const primaryAction = asking && spelling ? "submit-typed" : "next";
  const primaryDisabled = asking && !spelling ? "disabled" : "";
  const clockText = round.mode === "consolidate"
    ? "巩固"
    : `${round.deadline ? clock(round.deadline - Date.now()) : "不限时"}${round.deadline ? limit : ""}`;
  return `
    <header class="top">
      <button type="button" class="text-btn" data-action="abandon">结束</button>
      <div><h1 class="page-title">${esc(typeLabel)}</h1>${round.mode === question.type ? "" : `<div class="fine">${esc(roundLabel)}</div>`}</div>
      <div class="top-actions"><span class="timer" id="timer">${clockText}</span>${themeButton()}</div>
    </header>
    <section class="panel practice">
      <p class="fine">${progressText}</p>
      <div class="progress-line"><span style="width:${progressWidth}%"></span></div>
      <div class="prompt-slot">${prompt}</div>
      <div class="secondary-slot">${secondary}</div>
      <div class="answer-slot">${answerArea}</div>
      <p class="fine play-status" id="play-status">${esc(playStatus)}</p>
      <div class="bar practice-bar">
        <button type="button" class="secondary${canReplay ? "" : " slot-hidden"}" data-action="replay" tabindex="${canReplay ? "0" : "-1"}">播放</button>
        <button type="button" class="primary" data-action="${primaryAction}" ${primaryDisabled}>${primaryLabel}</button>
      </div>
    </section>`;
}

function renderResult(result) {
  const missed = Array.isArray(result.missed)
    ? (result.missed.length
      ? result.missed.map((item) => `<li><strong>${esc(item.word || "未记录")}</strong> <span class="ipa">${esc(item.ipa || "")}</span><br>${esc(item.meaning || "释义未记录")}</li>`).join("")
      : `<li>这一轮没有错词。</li>`)
    : `<li>这轮没有留下错词明细。</li>`;
  const limit = result.minutes ? ` / ${result.minutes}:00` : "";
  const seconds = Number.isFinite(Number(result.seconds)) ? formatSeconds(Number(result.seconds)) : "未记录";
  const header = backHeader("这一轮");
  const passedText = result.passed == null ? "未记录" : (result.passed ? "通过" : "未通过");
  return `
    ${header}
    <article class="panel result-card" id="result-card">
      <header>
        <div>
          <p class="fine">LibreLex</p>
          <p class="who">${esc(result.displayName || "")}</p>
          <p class="fine">${result.date ? formatDate(result.date) : "日期未记录"}</p>
        </div>
        <p class="stamp ${result.passed ? "pass" : "fail"}">${esc(passedText)}</p>
      </header>
      <div class="score-row"><p class="score">${esc(result.percent == null ? "—" : String(result.percent))}<span>%</span></p><p class="fine">${result.correct == null || result.total == null ? "成绩未记录" : `${result.correct} / ${result.total}`}</p></div>
      <dl class="meta">
        <div><dt>词表</dt><dd>${esc(result.listsLabel || "未记录")}</dd></div>
        <div><dt>模式</dt><dd>${esc(MODE_LABEL[result.mode] || result.mode || "未记录")}</dd></div>
        <div><dt>类型</dt><dd>${esc(kindLabel(result))}</dd></div>
        <div><dt>词数</dt><dd>${result.total == null ? "未记录" : result.total}</dd></div>
        <div><dt>用时</dt><dd>${seconds}${limit}${result.timedOut ? " · 时间到" : ""}</dd></div>
        <div><dt>及格线</dt><dd>${result.threshold == null ? "未记录" : `${result.threshold}%`}</dd></div>
      </dl>
      <h2>这次没记住</h2>
      <ul class="missed">${missed}</ul>
    </article>
    <div class="bar wrap">
      ${Array.isArray(result.missed) && result.missed.length ? `<button type="button" class="primary" data-action="consolidate">巩固本轮错词</button>` : ""}
      <button type="button" class="secondary" data-action="go" data-href="#/">回首页</button>
      <button type="button" class="primary" data-action="again">再来一轮</button>
    </div>`;
}

function practiceHeader(title) {
  return `<header class="top"><button type="button" class="text-btn" data-action="abandon">结束</button><h1 class="page-title">${esc(title)}</h1><div class="top-actions"><span class="fine">${round.questions.length} 词</span>${themeButton()}</div></header>`;
}

function queueSpeech(word, delay, { skipIfPlaying = false, failure = "没有播放出来，点「播放」再试一次" } = {}) {
  window.clearTimeout(speakTimer);
  speakQueued = true;
  const token = practiceSpeechToken(round);
  speakTimer = window.setTimeout(() => {
    speakTimer = 0;
    speakQueued = false;
    if (!round || practiceSpeechToken(round) !== token) return;
    if (skipIfPlaying && isWordPlaying()) return;
    playStatus = "正在播放…";
    const status = document.getElementById("play-status");
    if (status) status.textContent = playStatus;
    speakWord(word, state.settings).then((result) => {
      if (!round || practiceSpeechToken(round) !== token) return;
      playStatus = result.via === "device" ? "正在用设备语音播放" : "";
      const node = document.getElementById("play-status");
      if (node) node.textContent = playStatus;
    }).catch(() => {
      if (!round || practiceSpeechToken(round) !== token) return;
      playStatus = failure;
      const node = document.getElementById("play-status");
      if (node) node.textContent = playStatus;
    });
  }, Math.max(0, delay));
}

function afterRender() {
  const spell = document.getElementById("spell-input");
  if (spell && !spell.disabled && document.activeElement !== spell) {
    spell.focus({ preventScroll: true });
  }
  const input = document.getElementById("answer");
  if (input && document.activeElement !== input) input.focus({ preventScroll: true });
  fitSlots();
  syncKeyboardInset();
  const route = location.hash;
  if (route === "#/credits" && !credits) loadCredits();
  const question = round && round.questions ? round.questions[round.index] : null;
  const autoAsk = round && round.phase === "ask" && question && (question.type === "dictation" || question.type === "listen-meaning");
  const autoFeedback = round && round.phase === "feedback" && question && CHOICE_TYPES.has(question.type);
  const token = practiceSpeechToken(round);
  if (route === "#/practice" && round && (round.phase === "study" || autoAsk || autoFeedback) && round.spokenToken !== token) {
    round.spokenToken = token;
    stopAudio();
    const word = round.phase === "study"
      ? findWord(round.questions[round.studyIndex].wordId)
      : findWord(question.wordId);
    queueSpeech(word, waitForSound(), { skipIfPlaying: true });
  }
}

async function loadCredits() {
  try {
    const response = await fetch(new URL("data/audio-credits.json", document.baseURI));
    credits = await response.json();
  } catch {
    credits = { summary: {}, ttsVoice: {}, files: [], processing: "发音说明没有加载。" };
  }
  if (location.hash === "#/credits") render();
}

function startRound(mode, options = {}) {
  homeNote = "";
  const words = wordsForRound(mode, options);
  const questions = words.map((word) => makeQuestion(word, questionType(mode), allWords()));
  if (!questions.length) {
    homeNote = mode === "wrong" ? "错词本是空的，或所选词表里没有错词。" : "所选词表里没有词。";
    go("#/");
    return;
  }
  playSound("start");
  const limit = state.settings.minutes * 60;
  round = {
    mode,
    questions,
    index: 0,
    studyIndex: 0,
    phase: state.settings.studyFirst ? "study" : "ask",
    correct: 0,
    missed: [],
    startedAt: state.settings.studyFirst ? null : Date.now(),
    deadline: state.settings.studyFirst || !limit ? null : Date.now() + limit * 1000,
    listIds: options.allWrong ? [...new Set(words.map((word) => word.listId))] : activeListIds(),
    threshold: state.settings.threshold,
    minutes: state.settings.minutes,
    result: null,
    lastCorrect: null,
    lastAnswer: "",
    bookNote: "",
    letters: "",
  };
  playStatus = "";
  saveRound();
  go("#/practice");
}

function startConsolidation(ids) {
  const unique = shuffle([...new Set(ids)].map((id) => findWord(id)).filter(Boolean));
  if (!unique.length) return;
  playSound("start");
  round = {
    mode: "consolidate",
    questions: [makeQuestion(unique[0], questionType("mixed"), allWords())],
    queue: unique.slice(1).map((item) => item.id),
    consolidateIds: unique.map((item) => item.id),
    goal: unique.length,
    mastered: 0,
    solved: [],
    index: 0,
    studyIndex: 0,
    phase: "ask",
    correct: 0,
    missed: [],
    startedAt: Date.now(),
    deadline: null,
    listIds: [...new Set(unique.map((item) => item.listId))],
    threshold: state.settings.threshold,
    minutes: 0,
    result: null,
    lastCorrect: null,
    lastAnswer: "",
    bookNote: "",
    letters: "",
  };
  playStatus = "";
  saveRound();
  go("#/practice");
}

function currentSpelling() {
  const question = round.questions[round.index];
  const word = findWord(question.wordId);
  return assembleAnswer(presentSlots(word, question.hint), round.letters || "");
}

function beginQuiz() {
  const limit = round.minutes * 60;
  round.phase = "ask";
  round.startedAt = Date.now();
  round.deadline = limit ? Date.now() + limit * 1000 : null;
  playStatus = "";
  saveRound();
  render();
}

function gradeCurrent(answer) {
  const question = round.questions[round.index];
  const word = findWord(question.wordId);
  let ok = false;
  if (question.type === "zh-en") ok = isTranslationCorrect(answer, word, allWords());
  else if (question.type === "dictation") ok = isCorrect(answer, word);
  else if (question.type === "zh-en-choice") ok = answer.trim().toLowerCase() === practiceHead(word).toLowerCase();
  else ok = answer === word.meaning;
  const before = state.wrongBook[word.id]?.remaining;
  state.wrongBook = applyAnswer(state.wrongBook, word, ok);
  saveState(state);
  if (ok) round.correct += 1;
  else round.missed.push(word.id);
  if (round.mode === "consolidate") {
    if (ok && !(round.solved || []).includes(word.id)) {
      round.solved = [...(round.solved || []), word.id];
      round.mastered = round.solved.length;
    }
    round.queue = requeue(round.queue || [], word.id, ok, 2);
    if (round.queue.length) {
      const upcoming = findWord(round.queue[0]);
      round.queue = round.queue.slice(1);
      round.questions.push(makeQuestion(upcoming, questionType("mixed"), allWords()));
    }
  }
  round.lastCorrect = ok;
  round.lastAnswer = answer;
  round.phase = "feedback";
  playSound(ok ? "correct" : "wrong");
  if (!ok) round.bookNote = "已记入错词本。之后再答对 2 次就会移出；中间再错会重新计算。";
  else if (before === 1) round.bookNote = "这个词已从错词本移出。";
  else if (before === 2) round.bookNote = "错词本里还差 1 次答对。";
  else round.bookNote = "";
  saveRound();
  render();
}

function finish(timedOut) {
  if (!round || round.phase === "done" || round.closing) return;
  round.closing = true;
  const start = round.phase === "feedback" ? round.index + 1 : round.index;
  for (let i = start; i < round.questions.length; i += 1) {
    const word = findWord(round.questions[i].wordId);
    if (!word) continue;
    state.wrongBook = applyAnswer(state.wrongBook, word, false);
    round.missed.push(word.id);
  }
  saveState(state);
  const elapsed = round.startedAt ? Math.round((Date.now() - round.startedAt) / 1000) : 0;
  const cap = round.minutes ? round.minutes * 60 : 0;
  const seconds = cap ? Math.min(elapsed, cap) : elapsed;
  const total = round.questions.length;
  const correct = round.correct;
  const percent = Number(formatPercent(correct, total));
  const missedWords = [];
  const seen = new Set();
  const missedIds = round.mode === "consolidate"
    ? (round.consolidateIds || []).filter((id) => !(round.solved || []).includes(id))
    : round.missed;
  for (const id of missedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const word = findWord(id);
    if (word) missedWords.push({ id, word: word.word, ipa: word.ipa || "", meaning: word.meaning });
  }
  const consolidateDone = round.mode === "consolidate" && missedWords.length === 0;
  const result = {
    id: crypto.randomUUID(),
    date: new Date().toISOString(),
    displayName: state.settings.displayName,
    listsLabel: listsLabel(round.listIds),
    listIds: round.listIds,
    mode: round.mode,
    correct: consolidateDone ? round.goal : correct,
    total: consolidateDone ? round.goal : total,
    percent: consolidateDone ? 100 : percent,
    passed: consolidateDone ? true : correct * 100 >= round.threshold * total,
    seconds,
    timedOut: Boolean(timedOut),
    threshold: round.threshold,
    minutes: round.minutes,
    missed: missedWords,
    consolidation: round.mode === "consolidate",
  };
  state = pushHistory(state, result);
  saveState(state);
  round.phase = "done";
  round.result = result;
  saveRound();
  playSound(result.passed ? "pass" : "fail");
  go("#/result");
}

function timeout() {
  if (!round || round.phase === "done" || round.phase === "study" || !round.deadline) return;
  if (Date.now() + 200 < round.deadline) return;
  finish(true);
}

function ensureTimer() {
  if (timerId) return;
  timerId = window.setInterval(() => {
    const node = document.getElementById("timer");
    if (!round || !round.deadline || round.phase === "done" || round.phase === "study") return;
    const left = round.deadline - Date.now();
    if (node) {
      node.textContent = `${clock(left)}${round.minutes ? ` / ${round.minutes}:00` : ""}`;
      node.classList.toggle("urgent", left < 60000);
    }
    if (left <= 0) timeout();
  }, 250);
}

function readSettingsFromForm() {
  const minutes = document.getElementById("set-minutes");
  if (!minutes) return;
  state.settings = clampSettings({
    ...state.settings,
    minutes: minutes.value,
    threshold: document.getElementById("set-threshold").value,
    displayName: document.getElementById("set-name").value,
  });
  saveState(state);
}

app.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  const finishes = action === "next" && round && round.index + 1 >= round.questions.length;
  const primaryTap = target.classList.contains("primary") && !["start", "start-wrong", "choose", "submit-typed"].includes(action) && !finishes;
  const toggled = ["mode", "theme", "sound", "toggle-list", "voice", "select-all", "select-none"].includes(action);
  const grid = Boolean(target.closest(".home-grid"));
  if (primaryTap || toggled || grid) playSound("tap");
  if (action === "theme") {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
    render();
  } else if (action === "sound") {
    setSoundEnabled(!soundEnabled());
    unlockSound();
    render();
  } else if (action === "go") go(target.dataset.href);
  else if (action === "toggle-list") {
    const ids = new Set(activeListIds());
    if (ids.has(target.dataset.id)) ids.delete(target.dataset.id);
    else ids.add(target.dataset.id);
    state.settings.selectedListIds = [...ids];
    saveState(state);
    render();
  } else if (action === "select-all") {
    state.settings.selectedListIds = visibleLists().map((list) => list.id);
    saveState(state);
    render();
  } else if (action === "select-none") {
    state.settings.selectedListIds = [];
    saveState(state);
    render();
  } else if (action === "mode") {
    chosenMode = target.dataset.mode;
    render();
  } else if (action === "start") startRound(chosenMode);
  else if (action === "start-wrong") {
    chosenMode = "wrong";
    startRound("wrong", { allWrong: true });
  } else if (action === "study-next") {
    if (round.studyIndex + 1 >= round.questions.length) beginQuiz();
    else {
      round.studyIndex += 1;
      playStatus = "";
      saveRound();
      render();
    }
  } else if (action === "choose") {
    const choice = round.questions[round.index].choices[Number(target.dataset.index)];
    gradeCurrent(choice);
  } else if (action === "submit-typed") {
    gradeCurrent(currentSpelling());
  } else if (action === "consolidate") {
    startConsolidation((round?.result?.missed || []).map((item) => item.id));
  } else if (action === "next") {
    if (round.index + 1 >= round.questions.length) finish(false);
    else {
      round.index += 1;
      round.phase = "ask";
      round.letters = "";
      playStatus = "";
      saveRound();
      render();
    }
  } else if (action === "replay") {
    // A tap while the automatic pronunciation is still waiting out the cue
    // leaves that play queued, so the word is spoken once.
    if (!speakQueued) {
      const word = round.phase === "study"
        ? findWord(round.questions[round.studyIndex].wordId)
        : findWord(round.questions[round.index].wordId);
      queueSpeech(word, waitForSound(), { failure: "没有播放出来" });
    }
  } else if (action === "abandon") {
    round = null;
    saveRound();
    go("#/");
  } else if (action === "again") {
    const mode = round?.result?.mode || chosenMode;
    startRound(mode);
  } else if (action === "voice") {
    state.settings.voice = target.dataset.voice === "tts" ? "tts" : "human";
    saveState(state);
    render();
  } else if (action === "preview-import") previewImport(document.getElementById("import-text").value);
  else if (action === "save-import") saveImport();
  else if (action === "delete-list") {
    state.customWords = state.customWords.filter((word) => word.listId !== target.dataset.id);
    saveState(state);
    render();
  } else if (action === "export") downloadBackup();
});

app.addEventListener("change", (event) => {
  if (event.target.id === "study-first") {
    playSound("tap");
    state.settings.studyFirst = event.target.checked;
    saveState(state);
  } else if (event.target.id === "import-file") {
    const file = event.target.files[0];
    if (!file) return;
    file.text().then((text) => {
      document.getElementById("import-text").value = text;
      previewImport(text);
    });
  } else if (event.target.id === "backup-file") {
    const file = event.target.files[0];
    if (!file) return;
    file.text().then((text) => {
      try {
        const next = applyImport(JSON.parse(text));
        if (!window.confirm("用这份备份替换本机的设置、错词本、练习记录和导入的词表？内置词库不会变。")) return;
        state = next;
        saveState(state);
        importPreview = null;
        go("#/history");
      } catch {
        window.alert("这个文件不是本应用的备份。");
      }
    });
  } else if (event.target.id === "set-minutes" || event.target.id === "set-threshold" || event.target.id === "set-name") {
    readSettingsFromForm();
  }
});

function syncSpellInput(input) {
  if (!round || round.phase !== "ask") return;
  const question = round.questions[round.index];
  const word = findWord(question.wordId);
  const open = openLetterCount(word, question);
  const letters = input.value.toLowerCase().replace(/[^a-z]/g, "").slice(0, open);
  if (input.value !== letters) {
    input.value = letters;
    input.setSelectionRange(letters.length, letters.length);
  }
  round.letters = letters;
  document.querySelectorAll("[data-blank]").forEach((node, index) => {
    const char = letters[index] || "";
    node.textContent = char || " ";
    node.classList.toggle("filled", Boolean(char));
  });
  saveRound();
}

app.addEventListener("input", (event) => {
  if (event.target.id === "spell-input") {
    syncSpellInput(event.target);
    return;
  }
  if (event.target.id === "credit-filter" && credits) {
    const query = event.target.value.trim().toLowerCase();
    const human = credits.files.filter((row) => row.kind === "human" && (!query || `${row.word} ${row.author} ${row.license}`.toLowerCase().includes(query)));
    const list = document.querySelector(".credit-list");
    if (list) {
      list.innerHTML = human.map((row) => `<li><strong>${esc(row.word)}</strong> · ${esc(row.author)} · ${esc(row.license)}${row.sourceUrl ? `<br><a href="${esc(row.sourceUrl)}" target="_blank" rel="noreferrer">来源页面</a>` : ""}</li>`).join("") || "<li>没有匹配的录音。</li>";
    }
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || !round || round.phase !== "ask") return;
  const type = round.questions[round.index]?.type;
  if (!SPELL_TYPES.has(type)) return;
  event.preventDefault();
  gradeCurrent(currentSpelling());
});

function previewImport(text) {
  importDraft = text;
  importPreview = rowsToWords(parseTable(text));
  render();
}

function saveImport() {
  if (!importPreview?.words.length) return;
  state.customWords = mergeCustom(state.customWords, importPreview.words);
  const ids = new Set(activeListIds());
  for (const word of importPreview.words) ids.add(word.listId);
  state.settings.selectedListIds = [...ids];
  saveState(state);
  importPreview = null;
  importDraft = "";
  go("#/");
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(exportPayload(state), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `vocab-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function boot() {
  try {
    const response = await fetch(new URL("data/words.json", document.baseURI));
    if (!response.ok) throw new Error(String(response.status));
    bank = await response.json();
  } catch {
    app.innerHTML = `<section class="panel"><h1>词库没有加载</h1><p>请用本地服务器打开这个页面，不要直接双击 HTML 文件。例如：<br><code>python3 -m http.server</code></p></section>`;
    return;
  }
  try {
    const saved = sessionStorage.getItem("vocabtrainer.round");
    if (saved) round = JSON.parse(saved);
  } catch {
    round = null;
  }
  ensureTimer();
  applyTheme(localStorage.getItem(THEME_KEY));
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", () => {
    if (localStorage.getItem(THEME_KEY) !== "light" && localStorage.getItem(THEME_KEY) !== "dark") {
      applyTheme(null);
      render();
    }
  });
  if (!location.hash) location.hash = "#/";
  else render();
}

function fitSlots() {
  const measure = document.querySelector(".slot-measure");
  if (!measure || measure.clientWidth < 20) return;
  const row = measure.querySelector(".slots");
  if (!row) return;
  const words = [...row.querySelectorAll(".slot-word")];
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 17;
  const plan = slotLayout(measure.clientWidth, words.map((word) => word.children.length), {
    wordGapMax: 1.35 * root,
  });
  row.style.flexWrap = plan.mode === "line" ? "nowrap" : "wrap";
  row.style.columnGap = `${plan.wordGap}px`;
  words.forEach((word, index) => {
    const group = plan.groups[index];
    if (!group) return;
    word.style.setProperty("--slot", `${group.slot}px`);
    word.style.setProperty("--gap", `${group.letterGap}px`);
  });
}

window.addEventListener("hashchange", render);
window.addEventListener("resize", fitSlots);
window.addEventListener("click", () => unlockSound());
window.addEventListener("touchend", () => unlockSound(), { passive: true });
document.addEventListener("focusin", (event) => {
  if (event.target.id !== "spell-input") return;
  window.scrollTo(0, 0);
  const shell = document.getElementById("app");
  if (shell) shell.scrollTop = 0;
});
document.addEventListener("touchend", (event) => {
  if (!document.documentElement.classList.contains("kb")) return;
  if (event.target.id === "spell-input" && document.activeElement === event.target) {
    event.preventDefault();
  }
}, { passive: false });
if (window.visualViewport) {
  const onViewport = () => {
    syncKeyboardInset();
    fitSlots();
  };
  window.visualViewport.addEventListener("resize", onViewport);
  window.visualViewport.addEventListener("scroll", onViewport);
  syncKeyboardInset();
}
boot();
