#!/usr/bin/env python3
"""Build pronunciation files for every bundled entry.

1. UK recordings from the Free Dictionary API, when that entry has a
   Creative Commons audio URL whose file name contains "-uk".
2. Piper TTS (en_GB-cori-medium, CC BY 4.0) for every entry, including
   phrases and words the API does not cover. The in-app "合成音" setting
   plays these files.

Every file is trimmed and loudness-matched with ffmpeg. Nothing here is
called by the browser at runtime.
"""

from __future__ import annotations

import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import urllib.parse
import urllib.request
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORDS_PATH = ROOT / "data" / "words.json"
CREDITS_PATH = ROOT / "data" / "audio-credits.json"
CACHE = ROOT / "data" / "cache"
RAW = CACHE / "dict-raw"
QUERY_PATH = CACHE / "dict-queries.json"
MANIFEST_PATH = CACHE / "dict-manifest.json"
TTS_WAV = CACHE / "tts-wav"
MODEL = Path(os.environ.get("PIPER_MODEL", "/tmp/piper-voices/en_GB-cori-medium.onnx"))
UA = "JadeIELTSVocab/1.0 (educational vocabulary trainer; local audio build)"

VOICE = {
    "engine": "Piper TTS",
    "voice": "en_GB-cori-medium",
    "language": "en-GB",
    "speaker": "Cori Samuel",
    "dataset": "Hi-Fi Multi-Speaker English TTS Dataset (OpenSLR 109), reader 92",
    "datasetUrl": "https://www.openslr.org/109/",
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "commercialUse": True,
    "phonemizer": "espeak-ng en-gb-x-rp",
    "note": (
        "Medium British English voice, phonemised as Received Pronunciation. "
        "Fine-tuned from the hifi_tts_92 base, which was trained on the same "
        "CC BY 4.0 recordings. Generated audio is redistributed with attribution. "
        "Model card: data/sources/piper-en_GB-cori-medium.MODEL_CARD."
    ),
}


def lookup_key(word: str) -> str | None:
    text = re.sub(r"\([^)]*\)", "", word).strip().replace("’", "'")
    if re.fullmatch(r"[A-Za-z]+(?:['-][A-Za-z]+)*", text):
        return text
    return None


def queries_for(word: str) -> list[str]:
    found = [word]
    swaps = [
        ("isation", "ization"),
        ("ization", "isation"),
        ("ising", "izing"),
        ("izing", "ising"),
        ("ised", "ized"),
        ("ized", "ised"),
        ("ises", "izes"),
        ("izes", "ises"),
        ("iser", "izer"),
        ("izer", "iser"),
        ("ise", "ize"),
        ("ize", "ise"),
    ]
    for source, target in swaps:
        if word.endswith(source):
            found.append(word[: -len(source)] + target)
            break
    if "our" in word and word not in {"hour", "your", "our", "tour", "four", "pour"}:
        found.append(word.replace("our", "or", 1))
    unique = []
    for item in found:
        if item not in unique:
            unique.append(item)
    return unique


def spoken_text(word: str) -> str:
    text = word.replace("’", "'").replace("…", ".")
    text = re.sub(r"\((?:n|v|adj|adv|phr|prep)\.(?:\s*phr\.)?\)", " ", text, flags=re.I)
    text = text.replace("(", " ").replace(")", " ")
    text = re.sub(r"\bAI\b", "A.I.", text)
    text = re.sub(r"\s+", " ", text).strip(" ,")
    return text or word


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=False, capture_output=True, text=True)


def duration_seconds(path: Path) -> float:
    result = run([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=nw=1:nk=1", str(path),
    ])
    try:
        return float(result.stdout.strip() or "0")
    except ValueError:
        return 0.0


def render_mp3(source: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    filters = [
        "silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.03:detection=rms,areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.03:detection=rms,areverse,loudnorm=I=-16:TP=-1.5:LRA=11,adelay=40:all=1,apad=pad_dur=0.08",
        "loudnorm=I=-16:TP=-1.5:LRA=11,adelay=40:all=1,apad=pad_dur=0.08",
    ]
    for audio_filter in filters:
        result = run([
            "ffmpeg", "-y", "-i", str(source), "-af", audio_filter,
            "-ar", "22050", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "48k",
            str(dest),
        ])
        if result.returncode == 0 and dest.exists() and duration_seconds(dest) >= 0.2:
            return
    raise RuntimeError(f"ffmpeg failed for {source}: {result.stderr[-400:]}")


def fetch_dictionary(queries: list[dict]) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    RAW.mkdir(parents=True, exist_ok=True)
    QUERY_PATH.write_text(json.dumps(queries, ensure_ascii=False, indent=2), encoding="utf-8")
    env = os.environ.copy()
    env.setdefault("PLAYWRIGHT_CORE", "/tmp/pw/node_modules/playwright-core")
    env.setdefault("CHROME_PATH", "/usr/bin/google-chrome")
    script = ROOT / "scripts" / "fetch_dict_audio.mjs"
    result = subprocess.run(
        ["node", str(script), str(QUERY_PATH), str(RAW), str(MANIFEST_PATH)],
        check=False,
        env=env,
    )
    if result.returncode != 0 or not MANIFEST_PATH.exists():
        raise SystemExit("Dictionary audio fetch failed")
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def clean_author(author: str) -> str:
    author = re.sub(r"\s+", " ", author or "").strip()
    speaker = re.search(r"Speaker:\s*(.+?)(?:\s+Recorder:|$)", author)
    if speaker and speaker.group(1).strip(" ."):
        return speaker.group(1).strip(" .")
    if author.lower().startswith("no machine-readable"):
        return "Wikimedia Commons contributor (see source page)"
    return author


def strip_html(value: str) -> str:
    text = re.sub(r"<[^>]+>", " ", value or "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def commons_details(page_ids: list[str]) -> dict[str, dict]:
    details = {}
    for start in range(0, len(page_ids), 40):
        batch = page_ids[start : start + 40]
        params = urllib.parse.urlencode({
            "action": "query",
            "format": "json",
            "pageids": "|".join(batch),
            "prop": "imageinfo",
            "iiprop": "user|url|extmetadata",
        })
        request = urllib.request.Request(
            "https://commons.wikimedia.org/w/api.php?" + params,
            headers={"User-Agent": UA},
        )
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = json.loads(response.read().decode("utf-8"))
        for page_id, page in payload.get("query", {}).get("pages", {}).items():
            info = (page.get("imageinfo") or [{}])[0]
            meta = info.get("extmetadata") or {}
            artist = strip_html((meta.get("Artist") or {}).get("value", ""))
            credit = strip_html((meta.get("Credit") or {}).get("value", ""))
            license_name = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
            license_url = strip_html((meta.get("LicenseUrl") or {}).get("value", ""))
            original = info.get("url") or ""
            if "upload.wikimedia.org" in original:
                original = original.split("?", 1)[0]
            details[str(page_id)] = {
                "author": artist or credit,
                "uploader": info.get("user") or "",
                "licenseName": license_name,
                "licenseUrl": license_url,
                "commonsUrl": info.get("descriptionurl") or "",
                "originalUrl": original,
            }
    return details


def download_url(url: str, dest: Path) -> None:
    last_error = "download failed"
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(request, timeout=60) as response:
                data = response.read()
            if len(data) < 800 or data[:20].lstrip().lower().startswith(b"<"):
                raise RuntimeError(f"not an audio file: {url}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            return
        except Exception as error:
            last_error = str(error)
            if "429" not in last_error and "Too Many" not in last_error:
                break
            import time
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(last_error)


def license_blocks(name: str, url: str) -> bool:
    blob = f"{name} {url}".lower()
    return bool(re.search(r"non-?commercial|\bnc\b|\bnd\b", blob))


def curid(url: str) -> str | None:
    match = re.search(r"curid=(\d+)", url or "")
    return match.group(1) if match else None


def synthesise(voice, text: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(dest), "wb") as handle:
        voice.synthesize_wav(text, handle)


def main() -> None:
    bank = json.loads(WORDS_PATH.read_text(encoding="utf-8"))
    words = bank["words"]
    by_key: dict[str, dict] = {}
    for word in words:
        key = lookup_key(word["word"])
        if not key:
            continue
        by_key.setdefault(key, {"key": key, "queries": queries_for(key)})
    print(f"dictionary lookups: {len(by_key)} single-word headwords")
    manifest = fetch_dictionary(list(by_key.values()))

    page_ids = []
    for record in manifest.values():
        if record.get("ok"):
            page_id = curid(record.get("sourceUrl", ""))
            if page_id:
                page_ids.append(page_id)
    print(f"commons attribution lookups: {len(set(page_ids))}")
    commons = commons_details(sorted(set(page_ids))) if page_ids else {}

    human_by_key = {}
    for key, record in manifest.items():
        if not record.get("ok"):
            continue
        page_id = curid(record.get("sourceUrl", ""))
        meta = commons.get(page_id or "", {})
        license_name = meta.get("licenseName") or record.get("licenseName") or ""
        license_url = meta.get("licenseUrl") or record.get("licenseUrl") or ""
        if license_blocks(license_name, license_url):
            print(f"skip {key}: license {license_name}")
            continue
        author = clean_author(meta.get("author") or "")
        if not author and meta.get("uploader"):
            author = meta["uploader"]
        if not author:
            author = "Wikimedia Commons contributor (see source page)"
        original = meta.get("originalUrl") or ""
        if not original or not license_name:
            print(f"skip {key}: no Commons file or license")
            continue
        suffix = ".mp3" if original.lower().endswith(".mp3") else ".ogg"
        raw_path = RAW / f"{re.sub(r'[^a-z0-9]+', '_', key.lower())}{suffix}"
        if not raw_path.exists() or raw_path.stat().st_size < 800:
            try:
                download_url(original, raw_path)
            except Exception as error:
                print(f"skip {key}: download failed ({error})")
                continue
        human_by_key[key] = {
            "raw": str(raw_path),
            "audioUrl": record.get("audioUrl") or "",
            "sourceUrl": meta.get("commonsUrl") or record.get("sourceUrl") or "",
            "author": author,
            "license": license_name,
            "licenseUrl": license_url,
            "query": record.get("query") or key,
        }

    from piper_tts import PiperVoice

    if not MODEL.exists():
        raise SystemExit(f"Piper model not found: {MODEL}")
    voice = PiperVoice.load(MODEL)
    TTS_WAV.mkdir(parents=True, exist_ok=True)
    spoken_cache: dict[str, Path] = {}
    unique = []
    for word in words:
        text = spoken_text(word["word"])
        if text not in spoken_cache:
            unique.append(text)
            spoken_cache[text] = TTS_WAV / f"{len(unique):04d}.wav"
    print(f"synthesising {len(unique)} distinct Piper clips")
    for index, text in enumerate(unique, start=1):
        dest = spoken_cache[text]
        if not dest.exists() or dest.stat().st_size < 400:
            synthesise(voice, text, dest)
        if index % 50 == 0 or index == len(unique):
            print(f"piper {index}/{len(unique)}")

    tts_mp3: dict[str, Path] = {}
    human_mp3: dict[str, Path] = {}
    credits = []
    human_entries = 0
    for index, word in enumerate(words, start=1):
        text = spoken_text(word["word"])
        tts_out = ROOT / "audio" / "tts" / f"{word['id']}.mp3"
        if text not in tts_mp3:
            digest = hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]
            shared = CACHE / "tts-mp3" / f"{digest}.mp3"
            if not shared.exists():
                render_mp3(spoken_cache[text], shared)
            tts_mp3[text] = shared
        tts_out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(tts_mp3[text], tts_out)
        key = lookup_key(word["word"])
        human = human_by_key.get(key or "")
        if human:
            human_out = ROOT / "audio" / f"{word['id']}.mp3"
            if key not in human_mp3:
                shared_h = CACHE / "human-mp3" / f"{key}.mp3"
                if not shared_h.exists():
                    render_mp3(Path(human["raw"]), shared_h)
                human_mp3[key] = shared_h
            shutil.copyfile(human_mp3[key], human_out)
            word["audio"] = f"audio/{word['id']}.mp3"
            word["audioTts"] = f"audio/tts/{word['id']}.mp3"
            word["audioKind"] = "human"
            human_entries += 1
            credits.append({
                "id": word["id"],
                "word": word["word"],
                "kind": "human",
                "file": word["audio"],
                "ttsFile": word["audioTts"],
                "source": "Free Dictionary API",
                "audioUrl": human["audioUrl"],
                "sourceUrl": human["sourceUrl"],
                "author": human["author"],
                "license": human["license"],
                "licenseUrl": human["licenseUrl"],
                "queriedAs": human["query"],
            })
        else:
            word["audio"] = f"audio/tts/{word['id']}.mp3"
            word["audioTts"] = f"audio/tts/{word['id']}.mp3"
            word["audioKind"] = "tts"
            credits.append({
                "id": word["id"],
                "word": word["word"],
                "kind": "tts",
                "file": word["audio"],
                "ttsFile": word["audioTts"],
                "source": "Piper TTS",
                "audioUrl": "",
                "sourceUrl": VOICE["datasetUrl"],
                "author": VOICE["speaker"],
                "license": VOICE["license"],
                "licenseUrl": VOICE["licenseUrl"],
                "voice": VOICE["voice"],
            })
        if index % 50 == 0 or index == len(words):
            print(f"rendered {index}/{len(words)}")

    WORDS_PATH.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    payload = {
        "summary": {
            "entries": len(words),
            "human": human_entries,
            "tts": len(words) - human_entries,
        },
        "processing": "ffmpeg silenceremove + loudnorm I=-16 TP=-1.5 LRA=11, mono 22050 Hz, 48 kbps MP3",
        "humanNote": "A UK recording is used when the Free Dictionary API lists a phonetics audio URL containing -uk and a Creative Commons license that allows adaptation. The file itself is downloaded from the Wikimedia Commons original cited by that API entry, then trimmed and loudness-matched. Every other entry uses Piper.",
        "ttsVoice": VOICE,
        "files": credits,
    }
    CREDITS_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(payload["summary"], indent=2))


if __name__ == "__main__":
    main()
