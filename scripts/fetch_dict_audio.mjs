// Look up UK pronunciations in the Free Dictionary API.
// A real Chrome navigation is used because plain HTTP clients get a
// Cloudflare challenge. This script only records which file the API
// names; the audio bytes are downloaded afterwards from that file's
// Wikimedia Commons source URL.

import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";

const require = createRequire(import.meta.url);

function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_CORE, "playwright-core"].filter(Boolean);
  for (const name of candidates) {
    try {
      return require(name).chromium;
    } catch {
      /* try the next */
    }
  }
  throw new Error("playwright-core is not installed. Run: npm install --no-save playwright-core");
}

function licenseOk(license) {
  if (!license) return false;
  const blob = `${license.name || ""} ${license.url || ""}`.toLowerCase();
  if (/non-?commercial|\bnc\b|\bnd\b/.test(blob)) return false;
  return /\bby\b|public domain|\bcc0\b|by-sa/.test(blob);
}

async function readEntry(page, word) {
  const response = await page.goto(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    { waitUntil: "domcontentloaded", timeout: 45000 }
  );
  const status = response ? response.status() : 0;
  const text = await page.evaluate(() => (document.body && document.body.innerText) || "");
  if (status === 200 && text.trim().startsWith("[")) {
    const body = JSON.parse(text);
    const phonetics = ((body[0] && body[0].phonetics) || []).map((item) => ({
      audio: item.audio || "",
      sourceUrl: item.sourceUrl || "",
      license: item.license || null,
    }));
    return { status, phonetics };
  }
  return { status, error: text.slice(0, 60) };
}

async function main() {
  const [queriesPath, , manifestPath] = process.argv.slice(2);
  const queries = JSON.parse(await readFile(queriesPath, "utf8"));
  const chromium = loadChromium();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage({
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  let manifest = {};
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    manifest = {};
  }
  const done = (record) => record && (record.ok || Array.isArray(record.audios) || record.error === "status 404");
  let index = 0;
  let sincePause = 0;
  for (const item of queries) {
    index += 1;
    if (done(manifest[item.key])) continue;
    const record = { ok: false, key: item.key, queries: item.queries };
    try {
      for (const query of item.queries) {
        let found = await readEntry(page, query);
        if (!found.phonetics && found.status !== 404) {
          console.log(`cool down after ${query} status ${found.status}`);
          await new Promise((resolve) => setTimeout(resolve, 40000));
          found = await readEntry(page, query);
        }
        if (!found.phonetics) {
          record.error = `status ${found.status || "none"}`;
          continue;
        }
        const hit = found.phonetics.find((entry) => entry.audio && entry.audio.toLowerCase().includes("-uk."));
        record.audios = found.phonetics.map((entry) => entry.audio).filter(Boolean);
        record.error = "";
        if (!hit) break;
        if (hit.license && !licenseOk(hit.license)) {
          record.rejectedLicense = hit.license.name || "";
          break;
        }
        record.ok = true;
        record.query = query;
        record.audioUrl = hit.audio;
        record.sourceUrl = hit.sourceUrl || "";
        record.licenseName = (hit.license && hit.license.name) || "";
        record.licenseUrl = (hit.license && hit.license.url) || "";
        break;
      }
    } catch (error) {
      record.error = String(error && error.message ? error.message : error);
    }
    manifest[item.key] = record;
    sincePause += 1;
    const hits = Object.values(manifest).filter((row) => row.ok).length;
    console.log(`dictionary ${index}/${queries.length} hits ${hits} ${item.key} ${record.ok ? "uk" : record.error || "no-uk"}`);
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
    if (sincePause >= 8) {
      sincePause = 0;
      await new Promise((resolve) => setTimeout(resolve, 20000));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 450));
    }
  }
  await browser.close();
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  const hits = Object.values(manifest).filter((row) => row.ok).length;
  console.log(`dictionary hits ${hits}/${queries.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
