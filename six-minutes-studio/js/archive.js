// Archive pictures: items from the script, the user's own, credits and hand-over files.
// archive = { items: [{ id, item, from, words, where, picks, chosen, handedOver, refused, gone? }] }
// chosen is the `n` of the chosen pick (or null). A pick is { n, file|null, pageid, title, author, licence,
// licenceUrl, page, original, credit, width, height, bySa, saveAs? }. saveAs is the file name a handed-over pick is to
// be saved as, recorded when it is handed over so it never moves (older picks have none and are named afresh).
import { join } from "./paths.js";
import { copyAsideOnceADay, writeSafely } from "./libraryio.js";
import { searchLinks } from "./archivelinks.js";

const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const cell = (v) => String(v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function scriptItems(state) {
  const p = state?.part1;
  if (!p?.approvedAt) return [];
  const list = p.drafts?.at(-1)?.script?.archive ?? [];
  return list.map((a) => ({ item: a.item ?? "", licence: a.licence ?? "", credit: a.credit ?? "" }));
}

const splitRow = (line) => {
  const s = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") { cur += "|"; i++; } else if (s[i] === "|") { cells.push(cur.trim()); cur = ""; } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
};

export function legacyItems(mdText) {
  const lines = String(mdText ?? "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^##\s+Archive and rights\s*$/i.test(l));
  if (at < 0) return [];
  const out = [];
  let seenHead = false;
  for (const line of lines.slice(at + 1)) {
    if (/^##\s/.test(line)) break;
    if (!line.trim().startsWith("|")) continue;
    const c = splitRow(line);
    if (!seenHead) { seenHead = norm(c[0]) === "item"; continue; }
    if (c.every((x) => /^:?-+:?$/.test(x) || x === "")) continue;
    out.push({ item: c[0] ?? "", licence: c[1] ?? "", credit: c[2] ?? "" });
  }
  return out;
}

const blank = (id, item, from, words, where) => ({ id, item, from, words, where, picks: [], chosen: null, handedOver: false, refused: false });
const nextId = (items) => `A${items.reduce((m, i) => Math.max(m, Number(/^A(\d+)$/.exec(i.id ?? "")?.[1] ?? 0)), 0) + 1}`;

export function syncItems(archive, items) {
  const have = (archive?.items ?? []).map((i) => ({ ...i }));
  const keys = new Set(items.map((i) => norm(i.item)));
  for (const it of have) {
    if (it.from !== "script") continue;
    if (keys.has(norm(it.item))) delete it.gone; else it.gone = true;
  }
  const known = new Set(have.filter((i) => i.from === "script").map((i) => norm(i.item)));
  for (const s of items) {
    const k = norm(s.item);
    if (known.has(k)) continue;
    known.add(k);
    have.push(blank(nextId(have), s.item, "script", [], ""));
  }
  return { ...archive, items: have };
}

export function addItem(archive, { item, words = [], where = "" }) {
  const items = (archive?.items ?? []).map((i) => ({ ...i }));
  const id = nextId(items);
  items.push(blank(id, item, "jon", words, where));
  return { archive: { ...archive, items }, id };
}

export function slug(item) {
  const s = String(item ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40).replace(/_+$/, "");
  return s || "picture";
}

// The first of name, name_2, name_3... not on disk and not in `taken` (file names, any case).
export async function freeName(host, dir, name, ext, { taken = [] } = {}) {
  const t = new Set(taken.map((n) => String(n).toLowerCase()));
  const busy = async (file) => t.has(file.toLowerCase()) || host.fs.exists(join(dir, file));
  let file = `${name}${ext}`;
  for (let n = 2; await busy(file); n++) file = `${name}_${n}${ext}`;
  return join(dir, file);
}

// File names the archive already claims: every pick's saved file and every recorded hand-over Save as.
export const claimedNames = (archive) => (archive?.items ?? []).flatMap((i) => i.picks ?? [])
  .flatMap((p) => [p.file ? baseName(p.file) : null, p.saveAs || null]).filter(Boolean);

export const chosenPick = (it) => (it.picks ?? []).find((p) => p.n === it.chosen) ?? null;
const extOf = (url) => (/\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(url ?? "").split("?")[0])?.[0] ?? ".jpg").toLowerCase();
const label = (it) => (it.gone ? `${it.item} (no longer in the script)` : it.item);
const baseName = (p) => String(p).split(/[\\/]/).pop();
const wantedName = (it, p) => (p.file ? baseName(p.file) : p.saveAs || `${slug(it.item)}${extOf(p.original)}`);
// The pick an item hands over: a refused item hands over search links unless its chosen pick is itself handed over
// (no file); otherwise the chosen pick, else (handed over with nothing chosen) the first.
const handedPick = (it) => {
  const p = chosenPick(it);
  if (it.refused) return p && !p.file ? p : null;
  return p ?? it.picks?.[0] ?? null;
};

export function creditsTable(archive) {
  const head = ["File", "Item", "Where", "Title", "Author", "Licence", "Licence link", "Commons page", "Credit line", "BY-SA"];
  const rows = [];
  for (const it of archive?.items ?? []) {
    const p = chosenPick(it);
    if (!p) continue;
    rows.push([wantedName(it, p), label(it), it.where, p.title, p.author, p.licence, p.licenceUrl, p.page, p.credit, p.bySa ? "yes" : "no"]);
  }
  return [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");
}

// The path each item's picture is to be saved as: the film's archive folder, the item's slug and extension, then _2, _3...
// when another item, an existing pick file or a name in `taken` already has it. Items the user hands over (or Wikimedia
// refused) are named first, in list order, so handoverText is stable; a chosen pick with no file comes after them.
export function saveAsNames(archive, film, { taken = [] } = {}) {
  const folder = join(film?.dir, "archive");
  const used = new Set(taken.map((n) => String(n).toLowerCase()));
  for (const it of archive?.items ?? []) for (const p of it.picks ?? []) {
    if (p.file) used.add(baseName(p.file).toLowerCase());
    if (p.saveAs) used.add(String(p.saveAs).toLowerCase());
  }
  // A pick's own file or recorded Save as is its name as it stands; only the rest are numbered.
  const nameOf = (it, p) => (p.file ? baseName(p.file) : p.saveAs ? String(p.saveAs) : unique(wantedName(it, p)));
  const unique = (name) => {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    let n = name, i = 1;
    while (used.has(n.toLowerCase())) n = `${stem}_${++i}${ext}`;
    used.add(n.toLowerCase());
    return n;
  };
  const names = new Map();
  for (const it of archive?.items ?? []) {
    if (!it.handedOver && !it.refused) continue;
    const p = handedPick(it);
    const name = p ? nameOf(it, p) : unique(`${slug(it.item)}.jpg`);
    names.set(it.id, join(folder, name));
  }
  for (const it of archive?.items ?? []) {
    const p = chosenPick(it);
    if (names.has(it.id) || !p) continue;
    names.set(it.id, join(folder, nameOf(it, p)));
  }
  return names;
}

export function handoverText(archive, film, { taken = [] } = {}) {
  const out = ["# Pictures to download yourself", ""];
  const names = saveAsNames(archive, film, { taken });
  for (const it of archive?.items ?? []) {
    if (!it.handedOver && !it.refused) continue;
    const p = handedPick(it);
    out.push(`## ${label(it)}`, "");
    if (it.where) out.push(`- Where: ${it.where}`);
    if (p) {
      out.push(`- Commons page: ${p.page}`, `- Original: ${p.original}`, `- Licence: ${p.licence}${p.licenceUrl ? ` (${p.licenceUrl})` : ""}`, `- Author: ${p.author}`, `- Credit line: ${p.credit}`,
        "- Resolution wanted: full size", `- Save as: ${names.get(it.id)}`);
      if (/\.tiff?$/i.test(p.original ?? "")) out.push("- Studio would save a TIFF as a 4,000 px JPEG; the full TIFF is fine to download.");
    } else {
      out.push("- Nothing chosen yet. Search here:");
      for (const l of searchLinks(it.words, it.item)) out.push(`  - ${l.label}: ${l.url}`);
      out.push("- Resolution wanted: full size", `- Save as: ${names.get(it.id)}`);
    }
    out.push("");
  }
  return out.join("\n");
}

export async function writeBetween(host, path, start, end, body, { now = host.now?.() ?? Date.now() } = {}) {
  const block = `${start}\n${body}\n${end}\n`;
  let old = null;
  if (await host.fs.exists(path)) old = String(await host.fs.read(path, "utf8")).replace(/^﻿/, "");
  let next;
  const b = old == null ? -1 : old.indexOf(end);
  const a = b < 0 ? -1 : old.lastIndexOf(start, b);
  if (a >= 0 && b >= 0) {
    let tail = old.slice(b + end.length);
    if (tail.startsWith("\r\n")) tail = tail.slice(2); else if (tail.startsWith("\n")) tail = tail.slice(1);
    next = old.slice(0, a) + block + tail;
  } else if (old == null || !old.trim()) {
    next = block;
  } else {
    next = old.replace(/\s*$/, "") + "\n\n" + block;
  }
  if (old != null) await copyAsideOnceADay(host, path, now);
  await writeSafely(host, path, next);
}

export async function writeArchiveFiles(host, filmDir, archive, film, { now = host.now?.() ?? Date.now() } = {}) {
  const dir = join(filmDir, "archive");
  await host.fs.mkdir(dir);
  await writeBetween(host, join(dir, "archive_credits.md"), "<!-- studio:archive -->", "<!-- /studio:archive -->", creditsTable(archive), { now });
  let taken = [];
  try { taken = (await host.fs.list(dir)).map((f) => f.name); } catch { /* none */ }
  await writeBetween(host, join(dir, "images_to_download.md"), "<!-- studio:handover -->", "<!-- /studio:handover -->", handoverText(archive, film, { taken }), { now });
}
