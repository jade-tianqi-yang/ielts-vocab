#!/usr/bin/env python3
"""Rebuild data/words.json from the class-note sources.

Sources (kept in data/sources so a new class can be added without
rewriting the app):

  class-notes.md     Teacher's notes. Vocabulary tables for classes 12–26
                     are the authority for the headword, Chinese meaning,
                     part of speech (when the table has one) and example.
  ipa-12-16.md       British IPA for classes 12–16.
  ipa-17-21.md       British IPA for class 17, and a fallback for 18–21.
  ipa-18-26.md       British IPA for classes 18–26 (preferred over 17–21).
  class22-red.md     Extra Class 22 phrases. Added only when that class
                     does not already contain the same item.
  class27.md         Class 27 review list (30 items drawn from 18–26).
                     Chinese meanings and British IPA are copied from the
                     earlier class when the headword matches.
  extra/*.md         Optional later classes. See the README.

The app itself never parses these notes. It only reads data/words.json.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "data" / "sources"
OUT = ROOT / "data" / "words.json"
REPORT = ROOT / "data" / "build-report.json"

OFFICIAL_ROWS = {12: 30, 13: 30, 14: 28, 15: 25}
OFFICIAL_ROWS.update({n: 25 for n in range(16, 27)})

POS_PAREN = re.compile(
    r"\s*\((n\.|v\.|adj\.|adv\.|phr\.|prep\.|v\.\s*phr\.)\)\s*$",
    re.IGNORECASE,
)


def unescape_md(text: str) -> str:
    text = text.replace("\u00a0", " ").replace("\u200b", "")
    text = text.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    text = re.sub(r"\\([\\`*_{}\[\]()#+\-.!|>])", r"\1", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    text = text.replace("**", "").replace("`", "").replace("*", "")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def loose_key(text: str) -> str:
    text = unescape_md(text).lower()
    text = re.sub(r"\([^)]*\)", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    tokens = [t for t in text.split() if t not in {"a", "an", "the", "to"}]
    return " ".join(tokens)


def singular_key(text: str) -> str:
    tokens = loose_key(text).split()
    if tokens and len(tokens[-1]) > 3 and tokens[-1].endswith("s") and not tokens[-1].endswith("ss"):
        tokens[-1] = tokens[-1][:-1]
    return " ".join(tokens)


def split_pair(text: str, require_latin: bool = False) -> list[str]:
    if " / " not in text:
        return [text]
    parts = [p.strip() for p in text.split(" / ")]
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return [text]
    if require_latin and not (
        re.search(r"[A-Za-z]", parts[0]) and re.search(r"[A-Za-z]", parts[1])
    ):
        return [text]
    return parts


def split_row(line: str) -> list[str] | None:
    raw = line.strip()
    if not raw.startswith("|"):
        return None
    raw = raw.replace(r"\|", "¦")
    cells = [unescape_md(c.replace("¦", "|")) for c in raw.strip("|").split("|")]
    if not cells:
        return None
    if all(re.fullmatch(r":?-{3,}:?", c.replace(" ", "")) or c == "" for c in cells):
        return []  # markdown separator; keep reading the table
    return cells


def heading_title(class_no: int, rest: str) -> str:
    rest = unescape_md(rest)
    rest = re.sub(r"^Prep\s*·\s*", "", rest)
    rest = re.sub(r"\s*·\s*\d{1,2}\.\d{1,2}\s*$", "", rest)
    rest = rest.strip(" ·-—")
    if rest:
        return f"Class {class_no} · {rest}"
    return f"Class {class_no}"


def parse_class_sections(text: str) -> dict[int, dict]:
    """Split the notes on top-level Class N headings."""
    lines = text.splitlines()
    marks: list[tuple[int, int, str]] = []
    for i, line in enumerate(lines):
        match = re.match(r"^#\s+.*?Class\s+(\d+)\b\s*(.*)$", line)
        if match:
            marks.append((i, int(match.group(1)), match.group(2)))
    sections: dict[int, dict] = {}
    for idx, (start, number, rest) in enumerate(marks):
        end = marks[idx + 1][0] if idx + 1 < len(marks) else len(lines)
        # Keep the first section for each class. Later mentions are cross-links.
        if number in sections:
            continue
        if not 12 <= number <= 26:
            continue
        sections[number] = {
            "title": heading_title(number, rest),
            "text": "\n".join(lines[start:end]),
        }
    return sections


def find_vocab_table(section: str) -> list[list[str]]:
    lines = section.splitlines()
    start = 0
    for i, line in enumerate(lines):
        if "必背词汇" in line or "新词预习" in line:
            start = i
            break
    table: list[list[str]] = []
    seen_header = False
    for line in lines[start:]:
        if not line.strip():
            if seen_header and table:
                break
            continue
        cells = split_row(line)
        if cells is None:
            if seen_header and table:
                break
            continue
        if not cells:
            continue
        header = " ".join(cells).lower()
        if not seen_header:
            if "word" in header or "中文" in header:
                seen_header = True
            continue
        table.append(cells)
    return table


def row_from_cells(cells: list[str], class_no: int, row_index: int) -> dict | None:
    if len(cells) < 3:
        return None
    headerish = cells[0].strip().lstrip("#").strip().lower()
    joined = " ".join(cells).lower()
    if headerish in {"", "#", "no", "no."} and "word" in joined:
        return None
    if headerish in {"word", "word / phrase"}:
        return None
    # Drop a leading index column when it is a number.
    body = cells[1:] if re.fullmatch(r"\d+", cells[0].strip()) else cells[:]
    if len(body) < 2:
        return None
    word = body[0]
    pos = ""
    meaning = ""
    example = ""
    if len(body) >= 4:
        pos, meaning, example = body[1], body[2], body[3]
    elif len(body) == 3:
        meaning, example = body[1], body[2]
    else:
        meaning = body[1]
    if not word or not meaning:
        return None
    return {
        "classNumber": class_no,
        "row": row_index,
        "word": word,
        "pos": pos,
        "meaning": meaning,
        "example": example,
        "ipa": "",
    }


def parse_ipa_file(path: Path) -> dict[int, dict[int, dict]]:
    by_class: dict[int, dict[int, dict]] = {}
    current = None
    if not path.exists():
        return by_class
    for line in path.read_text(encoding="utf-8").splitlines():
        class_match = re.match(r"^##\s+Class\s+(\d+)\b", line)
        if class_match:
            current = int(class_match.group(1))
            by_class.setdefault(current, {})
            continue
        entry = re.match(r"^\*\*(\d+)\.\s+(.+?)\*\*\s*(.*)$", line.strip())
        if not entry or current is None:
            continue
        index = int(entry.group(1))
        head = unescape_md(entry.group(2))
        ipas = re.findall(r"/[^/\n]+/", entry.group(3))
        by_class[current][index] = {"head": head, "ipas": [i.strip() for i in ipas]}
    return by_class


def attach_ipa(rows: list[dict], ipa_by_class: dict[int, dict[int, dict]], warnings: list[str]) -> None:
    grouped: dict[int, list[dict]] = {}
    for row in rows:
        grouped.setdefault(row["classNumber"], []).append(row)
    for class_no, class_rows in grouped.items():
        ipa_rows = ipa_by_class.get(class_no, {})
        by_key = {loose_key(item["head"]): item for item in ipa_rows.values()}
        for row in class_rows:
            item = ipa_rows.get(row["row"])
            if item and loose_key(item["head"]) != loose_key(row["word"]):
                alt = by_key.get(loose_key(row["word"]))
                warnings.append(
                    f"Class {class_no} row {row['row']}: IPA head {item['head']!r} "
                    f"does not match table head {row['word']!r}; using key match."
                )
                item = alt or item
            if item is None:
                item = by_key.get(loose_key(row["word"]))
            if not item or not item["ipas"]:
                warnings.append(f"Class {class_no} row {row['row']}: no IPA for {row['word']!r}")
                continue
            parts = split_pair(row["word"])
            if len(parts) == len(item["ipas"]):
                row["ipaParts"] = item["ipas"]
            elif len(parts) == 1 and len(item["ipas"]) > 1:
                # The sheet gives the phrase and then a short form, e.g. AI.
                row["ipaParts"] = [" · ".join(item["ipas"])]
            elif len(item["ipas"]) == 1:
                row["ipaParts"] = item["ipas"] * len(parts)
            else:
                row["ipaParts"] = item["ipas"]
                warnings.append(
                    f"Class {class_no} row {row['row']}: {len(item['ipas'])} IPA "
                    f"for {len(parts)} headword(s) ({row['word']!r})"
                )


def peel_pos(word: str, pos: str) -> tuple[str, str]:
    match = POS_PAREN.search(word)
    if not match:
        return word, pos
    tag = match.group(1)
    tag = re.sub(r"\s+", " ", tag).lower()
    if tag == "v. phr.":
        tag = "v. phr."
    else:
        tag = tag if tag.endswith(".") else tag + "."
    word = POS_PAREN.sub("", word).strip()
    if not pos:
        pos = tag
    return word, pos


def expand_row(row: dict) -> list[dict]:
    words = split_pair(row["word"], require_latin=True)
    meanings = split_pair(row["meaning"]) if len(words) > 1 else [row["meaning"]]
    if len(meanings) != len(words):
        meanings = [row["meaning"]] * len(words)
    poses = split_pair(row["pos"]) if row["pos"] and len(words) > 1 else [row["pos"]] * len(words)
    if len(poses) != len(words):
        poses = [row["pos"]] * len(words)
    ipas = row.get("ipaParts") or [row.get("ipa") or ""]
    if len(ipas) != len(words):
        ipas = (ipas + [""] * len(words))[: len(words)]
    entries = []
    for word, meaning, pos, ipa in zip(words, meanings, poses, ipas):
        word, pos = peel_pos(word, pos)
        entries.append(
            {
                "classNumber": row["classNumber"],
                "word": word,
                "meaning": meaning,
                "pos": pos,
                "ipa": ipa,
                "example": row["example"],
            }
        )
    return entries


def parse_red_words(path: Path) -> list[dict]:
    if not path.exists():
        return []
    lines = path.read_text(encoding="utf-8").splitlines()
    entries = []
    i = 0
    while i < len(lines):
        match = re.match(r"^\*\*(\d+)\.\s+(.+?)\*\*\s*(.*)$", lines[i].strip())
        if not match:
            i += 1
            continue
        word = unescape_md(match.group(2))
        ipas = re.findall(r"/[^/\n]+/", match.group(3))
        meaning = ""
        example = ""
        j = i + 1
        while j < len(lines) and not re.match(r"^\*\*\d+\.", lines[j].strip()):
            text = lines[j].strip()
            mean = re.match(r"^\*\*意思：\*\*\s*(.+)$", text)
            ex = re.match(r"^\*\*例句：\*\*\s*(.+)$", text)
            if mean:
                meaning = unescape_md(mean.group(1))
            elif ex:
                example = unescape_md(ex.group(1))
                example = re.sub(r"\s*（[^）]*）\s*$", "", example).strip()
            j += 1
        entries.append(
            {
                "classNumber": 22,
                "word": word,
                "meaning": meaning,
                "pos": "",
                "ipa": ipas[0] if ipas else "",
                "example": example,
                "extra": True,
            }
        )
        i = j
    return entries


def parse_class27(path: Path) -> list[dict]:
    entries = []
    if not path.exists():
        return entries
    lines = path.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines):
        if lines[i].startswith("## Quiz"):
            break
        match = re.match(r"^(\d+)\.\s+(.+?)\s*$", lines[i])
        if not match or i > 0 and "cue:" in lines[i]:
            i += 1
            continue
        # The quiz section repeats the same numbers. Stop at the first quiz heading,
        # and ignore lines that are not in the opening list (before a blank '## Quiz').
        word = unescape_md(match.group(1) and match.group(2))
        ipa = ""
        gloss = ""
        if i + 1 < len(lines) and lines[i + 1].strip().startswith("/"):
            ipa = lines[i + 1].strip()
            if i + 2 < len(lines) and lines[i + 2].strip() and not lines[i + 2].startswith("#"):
                gloss = unescape_md(lines[i + 2])
        entries.append({"word": word, "ipa": ipa, "gloss": gloss, "row": int(match.group(1))})
        i += 1
    # The file repeats the list under "Quiz mode". Keep the first 30 only.
    deduped = []
    seen = set()
    for entry in entries:
        if entry["row"] in seen:
            continue
        if entry["row"] < 1 or entry["row"] > 30:
            continue
        seen.add(entry["row"])
        deduped.append(entry)
    deduped.sort(key=lambda e: e["row"])
    return deduped


def parse_extra(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    match = re.search(r"^#\s+.*?Class\s+(\d+)\b\s*(.*)$", text, re.MULTILINE)
    if not match:
        raise SystemExit(f"{path} needs a heading like '# Class 28 · Title'")
    class_no = int(match.group(1))
    title = heading_title(class_no, match.group(2))
    rows = []
    header = None
    for line in text.splitlines():
        cells = split_row(line)
        if not cells:
            continue
        if header is None:
            header = [c.lower() for c in cells]
            continue
        data = {header[i]: cells[i] if i < len(cells) else "" for i in range(len(header))}
        word = data.get("word") or data.get("word / phrase") or ""
        meaning = data.get("meaning") or data.get("中文") or ""
        if not word or not meaning or word.lower() == "word":
            continue
        rows.append(
            {
                "classNumber": class_no,
                "word": word,
                "meaning": meaning,
                "pos": data.get("pos") or data.get("词性") or "",
                "ipa": data.get("ipa") or "",
                "example": data.get("example") or data.get("例句") or "",
                "title": title,
            }
        )
    return rows


def finish_entry(raw: dict, titles: dict[int, str], seq: dict[int, int]) -> dict:
    class_no = raw["classNumber"]
    seq[class_no] = seq.get(class_no, 0) + 1
    list_id = f"class-{class_no}"
    entry_id = f"c{class_no}-{seq[class_no]:03d}"
    return {
        "id": entry_id,
        "word": raw["word"],
        "ipa": raw.get("ipa") or "",
        "meaning": raw["meaning"],
        "pos": raw.get("pos") or "",
        "example": raw.get("example") or "",
        "listId": list_id,
        "listName": titles.get(class_no, f"Class {class_no}"),
        "classNumber": class_no,
        "origin": "bundled",
        "audio": f"audio/tts/{entry_id}.mp3",
        "audioTts": f"audio/tts/{entry_id}.mp3",
        "audioKind": "tts",
    }


def early_lesson_notes(text: str) -> list[dict]:
    """Describe Classes/Lessons 1–11 without turning them into the v1 bank."""
    lines = text.splitlines()
    marks = []
    for i, line in enumerate(lines):
        if re.match(r"^#\s+", line) and not line.startswith("##"):
            marks.append(i)
    notes = []
    # Known slices before Class 12. Count definition-like lines, don't invent a word bank.
    interesting = []
    for idx, start in enumerate(marks):
        end = marks[idx + 1] if idx + 1 < len(marks) else len(lines)
        heading = unescape_md(lines[start].lstrip("#").strip())
        if re.search(r"Class\s+12\b", heading):
            break
        blob = "\n".join(lines[start:end])
        gloss_lines = []
        for line in lines[start:end]:
            stripped = line.strip()
            if re.search(r"[（(](n\.|v\.|adj\.|adv\.|名词|动词|形容词|副词)", stripped) and (
                "—" in stripped or " - " in stripped or "：" in stripped or ":" in stripped
            ):
                gloss_lines.append(unescape_md(stripped)[:80])
        if gloss_lines or re.search(r"Lesson|Class", heading, re.I):
            interesting.append(
                {
                    "heading": heading[:140],
                    "glossLikeLines": len(gloss_lines),
                    "hasVocabTable": "必背词汇" in blob or "新词预习" in blob,
                }
            )
    return interesting


def main() -> int:
    warnings: list[str] = []
    notes = (SRC / "class-notes.md").read_text(encoding="utf-8")
    sections = parse_class_sections(notes)
    missing = [n for n in range(12, 27) if n not in sections]
    if missing:
        raise SystemExit(f"Missing class sections: {missing}")

    titles = {n: sections[n]["title"] for n in sections}
    rows: list[dict] = []
    table_counts: dict[int, int] = {}
    for class_no in range(12, 27):
        table = find_vocab_table(sections[class_no]["text"])
        class_rows = []
        index = 0
        for cells in table:
            index += 1
            row = row_from_cells(cells, class_no, index)
            if row:
                class_rows.append(row)
        # The header was counted if row_from_cells skipped it. Re-number by the
        # original first-column number when present.
        fixed = []
        number = 0
        for cells in table:
            if cells and cells[0].lstrip("#").strip().lower() in {"#", "no", "no.", "word", "word / phrase"}:
                continue
            if cells and re.fullmatch(r"\d+", cells[0].strip()):
                number = int(cells[0].strip())
            else:
                number += 1
            row = row_from_cells(cells, class_no, number)
            if row:
                fixed.append(row)
        class_rows = fixed
        table_counts[class_no] = len(class_rows)
        expected = OFFICIAL_ROWS[class_no]
        if len(class_rows) != expected:
            warnings.append(
                f"Class {class_no}: parsed {len(class_rows)} table rows, expected {expected}"
            )
        rows.extend(class_rows)

    ipa: dict[int, dict[int, dict]] = {}
    for path in (SRC / "ipa-17-21.md", SRC / "ipa-12-16.md", SRC / "ipa-18-26.md"):
        parsed = parse_ipa_file(path)
        for class_no, items in parsed.items():
            ipa.setdefault(class_no, {}).update(items)
    attach_ipa(rows, ipa, warnings)

    expanded: list[dict] = []
    for row in rows:
        expanded.extend(expand_row(row))

    # Class 22 red phrases that are not already in the class list.
    present = set()
    for entry in expanded:
        if entry["classNumber"] != 22:
            continue
        present.add(loose_key(entry["word"]))
        present.add(singular_key(entry["word"]))
    red_added = []
    red_skipped = []
    for extra in parse_red_words(SRC / "class22-red.md"):
        key = loose_key(extra["word"])
        sing = singular_key(extra["word"])
        if key in present or sing in present:
            red_skipped.append(extra["word"])
            continue
        present.add(key)
        present.add(sing)
        red_added.append(extra["word"])
        expanded.append({k: extra[k] for k in ("classNumber", "word", "meaning", "pos", "ipa", "example")})

    # Class 27: Chinese and British IPA come from classes 12–26 when the
    # headword matches. The Class 27 file's own IPA is a fallback only.
    lookup: dict[str, dict] = {}
    for entry in expanded:
        lookup[loose_key(entry["word"])] = entry
    titles[27] = "Class 27 · Review from Classes 18–26"
    class27_unmatched = []
    class27_american_fallback = []
    for item in parse_class27(SRC / "class27.md"):
        match = lookup.get(loose_key(item["word"]))
        if match:
            expanded.append(
                {
                    "classNumber": 27,
                    "word": item["word"],
                    "meaning": match["meaning"],
                    "pos": match.get("pos") or "",
                    "ipa": match.get("ipa") or item["ipa"],
                    "example": match.get("example") or "",
                }
            )
        else:
            class27_unmatched.append(item["word"])
            warnings.append(f"Class 27: no Class 12–26 match for {item['word']!r}")
            expanded.append(
                {
                    "classNumber": 27,
                    "word": item["word"],
                    "meaning": item["gloss"],
                    "pos": "",
                    "ipa": item["ipa"],
                    "example": "",
                }
            )
            if re.search(r"[ɝɚ]|oʊ|ɜːr", item["ipa"]):
                class27_american_fallback.append(item["word"])

    for path in sorted((SRC / "extra").glob("*.md")):
        for extra in parse_extra(path):
            titles.setdefault(extra["classNumber"], extra.pop("title"))
            extra.pop("title", None)
            expanded.append(extra)

    seq: dict[int, int] = {}
    words = [finish_entry(raw, titles, seq) for raw in expanded]
    # Stable order: class, then id.
    words.sort(key=lambda w: (w["classNumber"], w["id"]))

    lists = []
    for class_no in sorted(titles):
        count = sum(1 for w in words if w["classNumber"] == class_no)
        if count == 0:
            continue
        lists.append(
            {
                "id": f"class-{class_no}",
                "name": titles[class_no],
                "classNumber": class_no,
                "count": count,
            }
        )

    missing_ipa = [w["id"] + " " + w["word"] for w in words if not w["ipa"]]
    missing_meaning = [w["id"] + " " + w["word"] for w in words if not w["meaning"]]
    american = [
        w["id"] + " " + w["word"] + " " + w["ipa"]
        for w in words
        if re.search(r"[ɝɚ]|oʊ|ɜːr", w["ipa"])
    ]
    if missing_meaning:
        raise SystemExit("Entries without a meaning: " + ", ".join(missing_meaning))

    payload = {
        "version": 1,
        "name": "Jade IELTS",
        "description": "Built-in word bank for classes 12–27. Custom lists are stored in the browser.",
        "lists": lists,
        "words": words,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    per_class = {str(item["classNumber"]): item["count"] for item in lists}
    report = {
        "entries": len(words),
        "perClass": per_class,
        "tableRows": {str(k): v for k, v in table_counts.items()},
        "class22RedAdded": red_added,
        "class22RedAlreadyInList": red_skipped,
        "class27Unmatched": class27_unmatched,
        "missingIpa": missing_ipa,
        "ipaLooksAmerican": american,
        "warnings": warnings,
        "earlyLessonsBeforeClass12": early_lesson_notes(notes),
        "lists": lists,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("entries", "perClass", "class22RedAdded", "class22RedAlreadyInList", "class27Unmatched", "missingIpa", "ipaLooksAmerican", "warnings")}, ensure_ascii=False, indent=2))
    if any("parsed" in w for w in warnings):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
