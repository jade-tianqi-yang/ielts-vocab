import { canon } from "./grade.js";

function fnv(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function listIdFor(name) {
  return `list-${fnv(name.trim().toLowerCase())}`;
}

export function parseTable(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === "," || char === "\t" || char === "|") {
      row.push(cell.trim());
      cell = "";
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell.trim());
      cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
      continue;
    }
    cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows.map((cells) => {
    if (cells.length === 1 && /\s[-–—]\s/.test(cells[0])) {
      const [word, meaning] = cells[0].split(/\s[-–—]\s/, 2);
      return [word.trim(), meaning.trim()];
    }
    return cells;
  });
}

function headerIndex(header, names) {
  const normalised = header.map((cell) => cell.toLowerCase().replace(/\s+/g, ""));
  for (const name of names) {
    const index = normalised.indexOf(name);
    if (index >= 0) return index;
  }
  return -1;
}

export function rowsToWords(rows, fallbackList = "我的词表") {
  if (!rows.length) return { words: [], skipped: 0, lists: [] };
  const header = rows[0].map((cell) => cell.toLowerCase().replace(/\s+/g, ""));
  const hasHeader = header.includes("word") || header.includes("单词") || header.includes("meaning") || header.includes("中文");
  const body = hasHeader ? rows.slice(1) : rows;
  const wordAt = hasHeader ? headerIndex(rows[0], ["word", "单词", "phrase"]) : 0;
  const meaningAt = hasHeader ? headerIndex(rows[0], ["meaning", "中文", "意思", "definition"]) : 1;
  const ipaAt = hasHeader ? headerIndex(rows[0], ["ipa", "音标", "phonetic"]) : 2;
  const listAt = hasHeader ? headerIndex(rows[0], ["list", "listname", "词表", "列表"]) : 3;
  const words = [];
  let skipped = 0;
  for (const cells of body) {
    const word = (cells[wordAt] || "").trim();
    const meaning = (cells[meaningAt] || "").trim();
    if (!word || !meaning || word.toLowerCase() === "word") {
      skipped += 1;
      continue;
    }
    const listName = ((listAt >= 0 ? cells[listAt] : "") || fallbackList).trim() || fallbackList;
    const ipa = ipaAt >= 0 ? (cells[ipaAt] || "").trim() : "";
    const listId = listIdFor(listName);
    words.push({
      id: `custom-${fnv(`${listId}\n${canon(word)}`)}`,
      word,
      ipa,
      meaning,
      pos: "",
      example: "",
      listId,
      listName,
      classNumber: null,
      origin: "custom",
      audio: "",
      audioTts: "",
      audioKind: "runtime",
    });
  }
  const byId = new Map();
  for (const word of words) byId.set(word.id, word);
  const unique = [...byId.values()];
  const lists = [...new Set(unique.map((word) => word.listName))];
  return { words: unique, skipped, lists };
}

export function mergeCustom(existing, imported) {
  const replaced = new Set(imported.map((word) => word.listId));
  return existing.filter((word) => !replaced.has(word.listId)).concat(imported);
}
