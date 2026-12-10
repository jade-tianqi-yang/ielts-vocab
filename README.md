# LibreLex

LibreLex 是 Jade 的 IELTS 词汇练习，也是一个任何人都能用的静态网页。Libre 取自由之意。内置词库来自她 Class 12 到 Class 27 的课堂笔记。练习记录只存在自己的浏览器里。代码用 MIT 许可证；发音文件各自带许可证，不在 MIT 授权范围内。页面不跳出 iframe，可以嵌进别的网站。仓库名和 Pages 地址保持不变：`https://jade-tianqi-yang.github.io/ielts-vocab/`。

LibreLex is Jade's IELTS vocabulary trainer, and a static web app anyone can use. Libre means freedom. The built-in word bank comes from her Class 12–27 notes. Practice history stays in the browser. The code is MIT; audio files keep their own licenses and are not covered by that grant. The page does not break out of an iframe, so another site can embed it. The repository name and the Pages URL stay `https://jade-tianqi-yang.github.io/ielts-vocab/`.

## 做什么 · What it does

- 选择一个、多个或全部词表，也可以导入自己的 CSV。
- 六种练习：英译中、中选英、中译英、听音写词、听音选义、混合。另有错词回炉。
- 一轮最多 40 个词。只选一个词表就练完它；选多个词表一共 40 个，错词优先，同一个词不重复。开始按钮写着这一轮的词数。默认 15 分钟，答对至少 95% 才算通过（40 题里要 38 题；37 题是 92.5%，不算通过）。时间和及格线可以在设置里改。以前保存的 25 词 / 10 分钟会在下次打开时把时间改成 15 分钟，练习记录和错词本都还在。
- 可以先学一遍：看单词、音标、中文，并听发音，计时从练习开始才走。
- 打字不区分大小写，忽略首尾空格。明显的英式 / 美式拼写都算对，例如 prioritise / prioritize、subsidise / subsidize、in favour of / in favor of。
- 答错的词进入错词本。之后要再答对两次才会移出；中途再错，重新数两次。
- 练习记录可以导出、导入 JSON 备份。页首有总轮数、通过率和练习天数。点开一条记录会看到那一轮的成绩卡。
- 一轮结束有一张适合手机截图的成绩卡：日期和时间、词表、模式、普通或巩固、词数、正确率、用时、通过与否，以及错词的音标和意思。

Choose one list, several, or all of them, or import a CSV. Practice is English-to-Chinese, Chinese-to-English choices, typed Chinese-to-English, dictation, listen-and-choose-meaning, or a mix of those five. A wrong-word round uses only the words that still need review. A round is at most 40 words: one list uses all of its words, and two or more lists share 40, with wrong-book words first and no duplicate headword. The start button shows the count. The timer defaults to 15 minutes and the pass mark is 95% (38 of 40; 37 of 40 is 92.5% and fails). Time and the pass mark are editable. An optional study pass shows the word, IPA, meaning, and audio before the timer starts. Typed answers are case-insensitive, trimmed, and accept obvious British/American spelling pairs. A missed word stays in the wrong-word list until it has been answered correctly twice later; another miss starts that count over. History can be exported and imported as JSON, and opening a record shows that round's card. The result card is meant to be screenshotted on a phone.

界面文字是简体中文，词条内容是英文。

Labels are Simplified Chinese. The words, IPA, and examples are English.

## 内置词库 · Built-in word bank

`data/words.json` 共 **578** 条。Class 1–11 的 153 条来自课堂笔记附录「单词抽背」，分成 Class 1–3（30）、Class 5（31）、Class 6–8（32）、Class 9–10（32）、Class 11（28），排在 Class 12 前面。文档里没有 Class 4。Class 12–27 仍是原来的 425 条。课堂表格里写成一对的词（例如 subsidise / subsidy、just under / just over）拆成两条，这样每条都有自己的发音和中译英答案。Class 22 的表格之外，笔记里另有三个尚未收录的红色短语，补在该课末尾。Class 27 是从 Class 18–26 抽出来的 30 个复习词，中文和英式音标沿用它们第一次出现的那一课。

There are **578** entries. The 153 Class 1–11 entries come from the 单词抽背 appendix and are listed before Class 12: Class 1–3 (30), Class 5 (31), Class 6–8 (32), Class 9–10 (32), and Class 11 (28). The document has no Class 4. Classes 12–27 are the original 425 entries. Pair rows in the notes were split so each headword has its own audio. Three Class 22 phrases that were not already in that class's table were added. Class 27 is a 30-word review drawn from Classes 18–26; its Chinese gloss and British IPA come from the earlier class.

| Class | Entries | What the notes call it |
| ---: | ---: | --- |
| 12 | 33 | Discussion Essays |
| 13 | 30 | Part 2 Long Turn |
| 14 | 28 | Speaking HW Feedback |
| 15 | 25 | Part 3 & Speaking Mock |
| 16 | 25 | Listening: Traps & Distractors |
| 17 | 25 | Listening: Maps & Who Said What |
| 18 | 25 | Listening: Part 4 Lectures |
| 19 | 25 | Reading: Matching Headings |
| 20 | 25 | Reading: True / False / Not Given |
| 21 | 25 | Reading: Summary & Timed Passage |
| 22 | 28 | Writing Task 2: Problem & Solution |
| 23 | 25 | Task 2: Two-Part Qs & Timed Essay |
| 24 | 26 | Writing Task 1: Trends & Overview |
| 25 | 25 | Speaking: Part 1–2 To the Point |
| 26 | 25 | Speaking: Part 3 Extend Answers |
| 27 | 30 | Review from Classes 18–26 |

Class 12 的 33 条来自原表 30 行，其中 3 行是成对的词。Class 22 的 28 条是原表 25 行，加上 small flat、past decade、have no choice but to。root causes、property prices、stagnant wages、Consequently 已经在原表里，没有再加一遍。Class 24 的 26 条是因为 just under / just over 拆成了两条。

词性只在笔记写了的时候才收录，主要是 Class 12–15 的表格，以及少数带 “(v.)” 的词。后面的课没有词性列，就留空。

Part of speech is stored only when the notes gave it.

### Class 1–11

这 153 条用的是附录「单词抽背 · Vocab Quiz」里已经归好组的词，不是把下面这些散页再收一遍。中文按文档保留，没有另写例句。完整笔记里较早的课仍然是这些形式：

- Lesson 1：课上随手列的电影类型、五项运动和歌手名字，没有释义表。
- Lesson 2–3：口语方法笔记，没有单独的词表。
- Lesson 4：听力用的 Useful Language。
- Lesson 5：一小段高价值同义替换。
- Lesson 6：白蚁图听力用的两组学术词汇。
- Lesson 7：阅读方法，没有词表。
- Class 8：学习笔记里的 10 个重点词（congestion, fluctuation, density, spontaneously, trigger, persist, synchronized, skepticism, constrict, condensation）。
- Class 9：Useful vocabulary 16 条，从 assumption 到 distinct，带中文解释。
- Class 10：范文词汇 14 条，从 mandatory 到 employability。
- Lesson 11：标题写明的 30 个词，从 convenience 到 ultimately，带中文和例句。Class 12 还把其中 8 个（flexibility, drawback, trade-off, autonomy, procrastination, cultivate, foster，以及 Class 8 的 congestion）标成复习词，它们不属于 Class 12 那 30 个新词。

The 153 entries are the grouped 单词抽背 list, not a second copy of the uneven lesson pages above. Chinese follows that list, and no example sentences were added.

### 拿不准的音标和释义

中文释义和英式音标都按课堂整理稿保留，没有另改一版。下面几处读的时候可以再看一眼：

- tolerant of、hit a low of、keep track of 里的 of，笔记写成强读 /ɒv/。连读里更常见的是弱读 /əv/。这里保留了笔记的写法。
- artificial intelligence (AI) 同时记下了整条短语的音标和 /eɪ ˈaɪ/。
- 拆开的成对词共用原来的例句，例句有时只出现其中一边，例如 proponent 的例句里没有 opponent。

Chinese meanings and British IPA follow the class sheets. The three points above are the places a second look is most useful. Nothing else was changed because the source and the English gloss disagreed.

## 发音从哪里来 · Audio and licenses

每一条内置词都有音频，练习时不会再请求外部接口。设置里可以改成「只用合成音」，整本词库就用同一个声音。

Every built-in entry has audio in the repository. Practice does not call an outside API. A setting plays the synthesized voice for every built-in entry.

两种来源：

1. **真人英音。** 构建时查询 [Free Dictionary API](https://dictionaryapi.dev/)（`/api/v2/entries/en/<word>`）。只用文件名里带 `-uk` 的录音，并且许可证允许改编（CC BY 或 CC BY-SA，拒绝 NC 和 ND）。这些 URL 指向维基词典 / Wikimedia Commons。API 自己的镜像在这里下不到，所以字节是从 API 给出的 Commons 原文件下载的，再转成 MP3。
2. **其余全部，包括所有短语，用 Piper。** 声音是 `en_GB-cori-medium`，espeak 音素是 `en-gb-x-rp`。数据集是 [Hi-Fi TTS](https://www.openslr.org/109/)（CC BY 4.0），说话人是 LibriVox 朗读者 Cori Samuel。这个声音是从同一批 CC BY 4.0 录音微调来的，不是用非商业语料训练的底模。模型卡在 `data/sources/piper-en_GB-cori-medium.MODEL_CARD`。合成音频可以再分发，但要保留署名。

真人录音的许可证不完全一样：很多是 CC BY-SA，也有 CC BY。每条的作者、许可证和来源页面在 `data/audio-credits.json`，应用里的「发音来源」页也列着。CC BY 和 CC BY-SA 都要署名。CC BY-SA 的改编还要以相同许可分享。不要把这些录音当成 MIT 代码的一部分。

Human recordings were chosen from Free Dictionary API `-uk` files whose license allows adaptation. The bytes were fetched from the Wikimedia Commons original that the API cites. Everything else, including every phrase, is Piper `en_GB-cori-medium` (CC BY 4.0, commercial use allowed with attribution). Per-file credits are in `data/audio-credits.json` and in the app.

所有文件都用 ffmpeg 去掉首尾静音，并用 `loudnorm=I=-16:TP=-1.5:LRA=11` 对齐响度，再压成单声道 22050 Hz、48 kbps MP3。

`python3 scripts/check_audio.py` 检查每条都能播放。这一版是 **21** 条真人录音、**557** 条 Piper，合计 578，覆盖率 100%。Class 1–11 里有 8 条用了带 `-uk`、且允许改编的真人录音（genre、thrilling、accommodation、controversy、constrict、integral、compromise、accessible），其余 145 条用 Piper。house 的词条是动词「容纳；安置」，词典里的 `-uk` 文件是名词，所以这一条用 Piper。作者和来源页都在 credits 里。

Imported words are different. They are not in the repo. At practice time the app tries the Free Dictionary API for a UK file and otherwise uses the phone's Web Speech voice with `en-GB` when the device has one. That lookup sends the word to dictionaryapi.dev. The bundled bank never does this.

## 隐私 · Privacy

没有账号，也没有服务器。设置、错词本、练习记录和导入的词表都在 `localStorage`。备份是你自己导出的 JSON。

There is no account and no server. Settings, the wrong-word list, history, and imported lists live in `localStorage`.

## 本地打开 · Run it locally

静态页面，用任意静态服务器即可。直接双击 HTML 时，浏览器会拦截 `fetch`。

```bash
python3 -m http.server
```

然后打开 `http://localhost:8000`。

引擎测试：

```bash
node --test tests/engine.test.mjs
```

## 加上新的一课 · Add a class

在 `data/sources/extra/` 放一个 Markdown 文件：

```markdown
# Class 28 · Title

| word | meaning | pos | ipa | example |
| --- | --- | --- | --- | --- |
| glacier | 冰川 | n. | /ˈɡlæsiə/ | The glacier is melting. |
```

`pos`、`ipa`、`example` 可以空着。然后：

```bash
python3 scripts/build_words.py
python3 scripts/build_audio.py
python3 scripts/check_audio.py
```

`build_audio.py` 需要 ffmpeg、Piper 的 `en_GB-cori-medium` 模型（环境变量 `PIPER_MODEL`）、以及能打开 Free Dictionary API 的 Chrome。本机如果被 Cloudflare 拦住，脚本会用 Playwright 打开系统里的 Chrome：

```bash
npm install --no-save playwright-core
export PLAYWRIGHT_CORE=./node_modules/playwright-core
export PIPER_MODEL=/path/to/en_GB-cori-medium.onnx
```

Piper 用的是 `piper-tts`（1.5 或更高；这里用的是 1.9）。模型不要提交进仓库。提交 `data/words.json`、`data/audio-credits.json` 和新的 `audio/` 文件。

Class 12–26 的原表在 `data/sources/class-notes.md`，音标在 `ipa-*.md`。改这些文件后同样跑上面的三个脚本。

## 发布到 GitHub Pages · Deploy

`.github/workflows/pages.yml` 在推到 `main` 时，把 `index.html`、`css/`、`js/`、`data/words.json`、`data/audio-credits.json` 和 `audio/` 部署到 GitHub Pages。

需要仓库所有者自己做的一步：打开仓库 **Settings → Pages → Build and deployment → Source**，选 **GitHub Actions**。合并到 `main` 之后，Actions 里的 “Deploy GitHub Pages” 成功，站点就在：

`https://jade-tianqi-yang.github.io/ielts-vocab/`

如果 Pages 环境要手动批准，在 Actions 里批准那一次部署。词库和音频已经在仓库里，不需要再生成。

## 代码和数据是分开的 · Engine and data

`js/engine/` 只处理判分、组卷、导入、本地存储和播放。它不包含 Jade 的词。换一份 `data/words.json`，或者只用导入的词表，同一套练习还能用。界面文案在 `js/app.js`。

`js/engine/` is the reusable practice engine. Jade's lists are data, not code.
