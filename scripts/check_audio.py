#!/usr/bin/env python3
"""Confirm every bundled entry has a playable file and a credits row."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def duration(path: Path) -> float:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        check=False,
        capture_output=True,
        text=True,
    )
    try:
        return float(result.stdout.strip() or "0")
    except ValueError:
        return 0.0


def main() -> int:
    bank = json.loads((ROOT / "data" / "words.json").read_text(encoding="utf-8"))
    credits = json.loads((ROOT / "data" / "audio-credits.json").read_text(encoding="utf-8"))
    by_id = {row["id"]: row for row in credits["files"]}
    problems = []
    human = tts = 0
    for word in bank["words"]:
        if word.get("audioKind") == "human":
            human += 1
        elif word.get("audioKind") == "tts":
            tts += 1
        else:
            problems.append(f"{word['id']}: audioKind {word.get('audioKind')!r}")
        row = by_id.get(word["id"])
        if not row:
            problems.append(f"{word['id']}: missing credits row")
            continue
        if row.get("kind") != word.get("audioKind"):
            problems.append(f"{word['id']}: credits kind {row.get('kind')} != {word.get('audioKind')}")
        for field in ("audio", "audioTts"):
            rel = word.get(field) or ""
            path = ROOT / rel
            if not path.is_file() or path.stat().st_size < 800:
                problems.append(f"{word['id']}: missing {rel}")
                continue
        primary = ROOT / word["audio"]
        if primary.is_file() and duration(primary) < 0.2:
            problems.append(f"{word['id']}: {word['audio']} is shorter than 0.2s")
        if word["audioKind"] == "human":
            for field in ("author", "license", "sourceUrl", "audioUrl"):
                if not row.get(field):
                    problems.append(f"{word['id']}: human credit missing {field}")
    print(f"entries {len(bank['words'])}  human {human}  tts {tts}")
    if human + tts != len(bank["words"]):
        problems.append("human + tts does not equal the entry count")
    if problems:
        print("\n".join(problems[:40]))
        print(f"{len(problems)} problem(s)")
        return 1
    print("audio coverage 100%")
    return 0


if __name__ == "__main__":
    sys.exit(main())
