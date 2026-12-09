# LibreLex 设计说明

本文只描述这个仓库里已经实现的行为。没有使用人数，也没有考试成绩。产品名叫 LibreLex；Libre 取自由之意。页面可以放在 iframe 里，不会把自己跳到顶层窗口。外观有浅色和深色两套，右上角可以切换。第一次打开时跟随系统的 prefers-color-scheme；手动选过之后记在 localStorage 的 librelex.theme。

## 要解决的问题

Class 12 到 Class 27 的词已经写在课堂笔记里，但分散在几份整理稿中。原来的练习没有把这些课收成一本可以离线使用的词库，也没有为每条词准备可以再分发的英音。这个项目做两件事：把笔记规范成一个词库，并让每一条都能在手机上播放，而且练习时不再请求外部接口。

它同时也是一个公开工具。Jade 的词库是内置默认词表。别人可以导入自己的 CSV，设置每轮词数、时间和及格线。代码按 MIT 发布，以便以后可以商用；发音文件单独授权。

## 练习是怎样设计的

默认一轮 25 个词、10 分钟、正确率达到 95% 才通过。这三个数在设置里可以改，并写入 `localStorage`。时间设为 0 表示不限时。及格的判断是 `答对数 × 100 ≥ 及格线 × 题数`，所以 25 题、95% 时，24 题通过，23 题不通过。词表不够 25 个时，这一轮就用现有的全部，及格线仍按实际题数计算。

先学一遍是可选项。它在计时开始之前展示单词、音标、中文和发音。计时从第一道题开始。时间到了，还没做的题算错。

四种题对应不同的提取方式：

- 英译中是多项选择，练识别。
- 中译英要打出单词，练回忆。
- 听音写词是听写。
- 听音选义是听音之后选中文。

混合模式在这四种里随机。错词回炉只出错词，题目类型同样在这四种里随机，这样识别和回忆都会再碰到。

打字判断忽略大小写和首尾空格，并接受成对的英式 / 美式拼写（-ise/-ize、-our/-or，以及 centre/center 这类成对词）。词条开头的 a / an / the / to 可以不打。听写只接受当前这一个词。中译英里，如果两条词的中文完全一样（例如 subsidise 和 subsidy 都是「补贴」），打其中任意一个都算对。

答错会进入错词本，并记下「还要再对 2 次」。之后每答对一次减 1，减到 0 就移出。中途再错，次数回到 2。进入错词本的那一次答错本身不算在这两次里。普通练习会优先抽所选词表里的错词，再用其他词补满，然后打乱顺序，所以复习不是只发生在错词回炉里。错词本页面上的「练习这些词」则不按首页的词表筛选，而是练习当前错词本里还在词库中的全部词。

一轮结束的成绩卡包含日期、词表、模式、正确率、用时、及格线、通过与否，以及错词的音标和中文。它按手机竖屏排版，方便截图发给老师。成绩卡上的名字默认是 Jade，可以在设置里改。

## 数据怎么来的

`scripts/build_words.py` 读取 `data/sources/`：

- `class-notes.md` 里 Class 12–26 的「必背词汇 / 新词预习」表，提供词头、中文、例句，以及表格里已有的词性。
- `ipa-12-16.md`、`ipa-17-21.md`、`ipa-18-26.md` 提供英式音标。18–26 以第三份为准。
- `class22-red.md` 只补充该课还没有的短语。
- `class27.md` 的 30 个词用前面课里已经写好的中文和英式音标，不用这份复习稿里偏美式的音标。
- `extra/*.md` 用来加以后的课，不需要改解析器。

同一课里重复的词只留一条。不同课里出现的同一个词都保留，所以 Class 27 可以单独练。应用只读 `data/words.json`，不解析笔记。

## 发音怎么来的

构建脚本 `scripts/build_audio.py` 做两件事，运行时都不再访问网络。

单词（不含空格）先问 Free Dictionary API。只采用 URL 里带 `-uk`、且许可证允许改编的录音。字节从 API 指向的 Wikimedia Commons 原文件下载，因为 API 的媒体镜像在构建环境里返回的不是音频。短语和没有合格英音的词用 Piper `en_GB-cori-medium`。这个声音的音素设置是 `en-gb-x-rp`，训练数据是 CC BY 4.0 的 Hi-Fi TTS（Cori Samuel 的录音），并且是从同一批录音微调的，没有用限制商业使用的语料做底模。每一条词都另有一份 Piper 文件，设置里的「只用合成音」播放的就是它。

所有文件都去掉首尾静音，并用 ffmpeg `loudnorm`（I=-16, TP=-1.5, LRA=11）对齐响度，输出为单声道 MP3。这一版的构建结果是 13 条真人录音、412 条 Piper。`scripts/check_audio.py` 检查每条词的主文件和合成文件都存在、时长不短于 0.2 秒，并且 credits 里有对应的一行。

导入的词没有打包音频。播放时先向 Free Dictionary API 要 `-uk` 录音，没有再用浏览器的 Web Speech API，语言设为 `en-GB`，并优先选择设备上的 en-GB 声音。设备没有这个声音时，实际发音取决于手机。「只用合成音」对导入词的意思是跳过词典、直接用设备语音。这和内置词的 Piper 文件不是同一个声音。

## 隐私

没有账号。设置、错词本、历史和导入的词都在本机 `localStorage`。内置词的练习不向外发送内容。给导入词查发音时，会把这个词发给 dictionaryapi.dev。导出的 JSON 只包含用户自己的进度和词表，不含内置音频。

## 许可

应用代码是 MIT。`audio/` 里的文件不是。真人录音按每条文件的 CC BY 或 CC BY-SA 署名，CC BY-SA 的改编还要相同方式分享。Piper 生成的文件随 CC BY 4.0 的 Hi-Fi TTS 署名再分发。商用代码是允许的；商用这些音频必须遵守对应的署名（以及 BY-SA 的分享要求），不能只靠 MIT。

## 局限和以后可以做的

- Class 1–11 还在笔记里，格式不统一，这一版没有收。
- 错词只要求之后答对两次，没有按天安排的间隔重复。
- 没有进度曲线，只有每次练习的列表。
- 导入词的语音取决于设备和网络，不能保证和内置的 Piper 英音一致。
- 词性在 Class 16 之后大多空着，因为原表没有这一列。

下一步可以是：把 Class 1–11 收成同样的词库，给错词加上按时间的复习安排，以及用已有的练习记录画简单的正确率图。

---

# LibreLex design notes

This note describes only what the repository does. It does not report usage or scores. The product name is LibreLex; Libre means freedom. The page can sit in an iframe and does not navigate the parent window. Light and dark appearances are both available from the control at the top right. The first visit follows prefers-color-scheme; a manual choice is stored in localStorage as librelex.theme.

## The problem

The Class 12–27 vocabulary already existed in the class notes, split across several write-ups. There was no offline bank of those lists, and no redistributable British audio for each entry. This project normalizes the notes into one bank and gives every entry a recording that plays on a phone without a network call during practice.

It is also a public tool. Jade's bank is the default. Other people can import a CSV and change the round length, time limit, and pass mark. The code is MIT so it can be used commercially later. The audio is licensed separately.

## How practice is shaped

A round defaults to 25 words, 10 minutes, and a 95% pass mark. All three are settings stored in `localStorage`. A time limit of 0 means the round is untimed. A round passes when `correct × 100 ≥ threshold × number of questions`. At the defaults, 24 out of 25 passes and 23 out of 25 does not. If the selected lists have fewer words than the round size, the round uses all of them and the threshold still applies to that smaller total.

The optional study pass shows the word, IPA, meaning, and audio before the clock starts. When time runs out, unanswered questions count as wrong.

The four tasks ask for different kinds of retrieval: multiple-choice recognition, typed recall, dictation, and choosing a meaning after listening. Mixed mode picks one of the four for each question. The wrong-word mode uses only the wrong-word list and also mixes those four tasks.

Typed checking ignores case and surrounding spaces, and accepts regular British/American pairs (`-ise`/`-ize`, `-our`/`-or`, and pairs such as centre/center). A leading a/an/the/to may be omitted. Dictation accepts only the current headword. Chinese-to-English also accepts another headword when the Chinese gloss is identical, as with subsidise and subsidy, both glossed 补贴.

A miss enters the wrong-word list with two correct answers still required. Each later correct answer reduces that count by one. Another miss sets it back to two. The miss that put the word on the list is not one of the two. Ordinary rounds take wrong-list words from the selected lists first, fill the rest at random, and shuffle. The button on the wrong-word page practices every remaining wrong word, not only the lists selected on the home screen.

The result card shows the date, lists, mode, percent, time, threshold, pass or fail, and each missed word with IPA and Chinese. It is laid out for a phone screenshot. The name on the card defaults to Jade and can be changed.

## Data

`scripts/build_words.py` reads `data/sources/`. The Class 12–26 tables in the class notes supply the headword, Chinese, example, and part of speech when the table has one. The IPA files supply British transcriptions, with the Class 18–26 file preferred where it overlaps. The Class 22 red-phrase notes add only phrases that class did not already contain. Class 27 reuses the Chinese and British IPA from the earlier class, not the American-leaning transcriptions in the review sheet. Later classes can be added as markdown tables in `data/sources/extra/` without changing the parser. The app reads `data/words.json` only.

Duplicate headwords inside one class are removed. The same headword in two classes is kept, so Class 27 can be practiced on its own.

## Audio

`scripts/build_audio.py` runs at build time. Single words are looked up in the Free Dictionary API. A recording is kept only when its URL contains `-uk` and the license allows adaptation. The bytes are downloaded from the Wikimedia Commons original cited by the API, because the API's own media host did not return audio in this build environment. Phrases, and words without a qualifying UK file, are synthesized with Piper `en_GB-cori-medium` (`en-gb-x-rp`). That voice is fine-tuned from CC BY 4.0 Hi-Fi TTS recordings of Cori Samuel, not from a non-commercial base corpus. A Piper file also exists for entries that have a human recording, so the "synthesized voice only" setting is one speaker for the whole built-in bank.

ffmpeg trims leading and trailing silence and applies `loudnorm` at I=-16, TP=-1.5, LRA=11. Output is mono 48 kbps MP3. This build has 13 human recordings and 412 Piper files. `scripts/check_audio.py` requires a file for every entry, a duration of at least 0.2 seconds, and a credits row.

Imported words have no bundled file. Playback tries the Free Dictionary API for a `-uk` recording, then the browser Web Speech API with `lang` `en-GB`. The synthesized-only setting skips the API and uses the device voice. That device voice is not the Piper voice used for the built-in bank.

## Privacy

There is no account. Settings, the wrong-word list, history, and imported lists stay in `localStorage`. Built-in practice does not send the words anywhere. Looking up audio for an imported word sends that word to dictionaryapi.dev. A JSON backup contains only the user's own progress and lists.

## Licensing

The application code is MIT. Files under `audio/` are not. Human recordings follow the CC BY or CC BY-SA license recorded for that file; BY-SA adaptations stay under BY-SA. Piper output is redistributed with CC BY 4.0 attribution to Hi-Fi TTS and Cori Samuel. Commercial use of the code is allowed. Commercial use of the audio still has to follow those attribution and share-alike terms.

## Limits and what comes next

Classes 1–11 are in the notes but not in this bank, because they are not in the same table format. Wrong words need two later correct answers, not a calendar-based schedule. History is a list, not a chart. Imported audio depends on the network and the phone. Part of speech is empty for most entries from Class 16 onward because those tables did not have the column.

A later version can add Classes 1–11, schedule wrong words over time, and chart the history that is already stored.
