// Frame Notes engine: lists the videos in a folder, plays them to the page and saves the notes.
// Notes are saved in a review_notes folder inside the folder you open, for Claude Code to read and fix.
// The Windows app (main.mjs) runs this inside its own window. On a Mac or Linux, or for development,
// it also runs by itself with Node 18+ and opens in the default browser:
//
//   node server.mjs "<folder or video file>" [--port 4870] [--no-open]
//
// ffprobe (optional) gives the exact frame rate.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { localVersion } from "./updater.mjs";
import { resolveTarget } from "./app-helpers.mjs";
import { needsPreview, createPreviews, prunePreviews } from "./preview.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIDEO_EXT = new Set([".mp4", ".m4v", ".webm", ".mov", ".mkv"]);
const SKIP_DIRS = new Set(["node_modules", ".git", ".cache", "review_notes", "__pycache__"]);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
  ".jpg": "image/jpeg", ".png": "image/png", ".json": "application/json; charset=utf-8" };

// ---------- helpers (exported for tests) ----------

/** Resolve a path relative to root, refusing anything outside it. */
export function safeJoin(root, rel) {
  const full = path.resolve(root, String(rel || "").replace(/^[/\\]+/, ""));
  const r = path.resolve(root);
  if (full !== r && !full.startsWith(r + path.sep)) throw Object.assign(new Error("outside folder"), { code: 403 });
  return full;
}

/** File name used for a video's notes: the relative path, flattened. */
export function notesName(relVideo) {
  return relVideo.replace(/[\\/]+/g, "__").replace(/[^\w.\- ]+/g, "_") + ".notes.json";
}

/** min:sec:frame for a frame number. Every timecode is made here, so it always agrees with the frame number. */
export function frameTimecode(frame, fps) {
  const f = Math.max(0, Math.floor(frame));
  const fr = Math.round(fps);
  const s = Math.floor(f / fr), ff = f % fr;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return (h ? `${h}:${p(m)}` : `${m}`) + `:${p(ss)}:${p(ff)}`;
}

/** min:sec:frame of the frame a time falls in (the same frame the page reports as the frame number). */
export function timecode(seconds, fps) {
  return frameTimecode(Math.floor(seconds * fps + 1e-4), fps);
}

/** A note's timecode, worked out from its frame number when it has one (older notes were saved one frame ahead). */
const noteTimecode = (n, fps) => (Number.isInteger(n.frame) && n.frame >= 0 && fps > 0 ? frameTimecode(n.frame, fps) : n.timecode);

export async function listVideos(root, maxDepth = 5) {
  const out = [];
  async function walk(dir, depth) {
    let ents;
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < maxDepth && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) await walk(full, depth + 1); }
      else if (VIDEO_EXT.has(path.extname(e.name).toLowerCase())) {
        const st = await fsp.stat(full).catch(() => null);
        if (st) out.push({ path: path.relative(root, full).split(path.sep).join("/"), size: st.size, modified: st.mtimeMs });
      }
    }
  }
  await walk(root, 0);
  out.sort((a, b) => b.modified - a.modified);
  return out;
}

export function notesMarkdown(all) {
  const lines = ["# Review notes", "", "Written by Frame Notes. Each note: time (min:sec:frame), frame number, where on screen (x, y as % from top left), the note, and a snapshot.", ""];
  let open = 0;
  for (const doc of all) {
    if (!doc.notes?.length) continue;
    lines.push(`## ${doc.video}`, "", `${doc.fps} fps${doc.duration ? `, ${doc.duration.toFixed(2)} s` : ""}`, "");
    for (const n of [...doc.notes].sort((a, b) => a.time - b.time)) {
      if (n.status !== "done") open++;
      const where = n.x == null ? "whole frame" : `at ${Math.round(n.x * 100)}% across, ${Math.round(n.y * 100)}% down`;
      lines.push(`- [${n.status === "done" ? "x" : " "}] **${noteTimecode(n, doc.fps)}** (frame ${n.frame}, ${where}): ${n.text}${n.snapshot ? ` — [snapshot](${n.snapshot})` : ""}${n.reply ? `\n  - Reply: ${n.reply}` : ""}`);
    }
    lines.push("");
  }
  lines.splice(4, 0, `${open} open note${open === 1 ? "" : "s"}.`, "");
  lines.splice(6, 1);
  return lines.join("\n");
}

/** windowsHide: the Windows app has no console, so without it ffprobe would flash one up for every video. */
export const PROBE_OPTIONS = { timeout: 15000, windowsHide: true };

function probe(file) {
  return new Promise((resolve) => {
    execFile("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,codec_name,pix_fmt,width,height:format=duration", "-of", "json", file],
      PROBE_OPTIONS, (err, stdout) => {
        if (err) return resolve(null);
        try {
          const j = JSON.parse(stdout); const s = j.streams?.[0] || {};
          const [a, b] = String(s.r_frame_rate || "0/1").split("/").map(Number);
          resolve({ fps: b ? Math.round((a / b) * 1000) / 1000 : null, codec: s.codec_name, pixFmt: s.pix_fmt, width: s.width, height: s.height, duration: Number(j.format?.duration) || null });
        } catch { resolve(null); }
      });
  });
}

// ---------- server ----------

/**
 * root: the folder being reviewed (null = none chosen yet).
 * pickFolder: shows a folder picker and resolves to the chosen folder or null.
 * onFolder: called with the new folder whenever the page changes it.
 * updater: { check(), apply() } for the Update button, or null when this copy can't update itself.
 * app: true inside the Windows app (the page words a few messages differently).
 * settingsFile: where volume and mute are remembered (null: only for this run).
 * previews: makes preview copies of files the app can't play (createPreviews in preview.mjs), or null.
 * The returned server also has setRoot(dir) and getRoot(), to switch folder from outside the page.
 */
export function createServer(root, { pickFolder = async () => null, onFolder = () => {}, updater = null, app = false, settingsFile = null, previews = null } = {}) {
  const state = { root: root ? path.resolve(root) : null, opened: 0 };  // opened: counts folder changes made from outside the page
  const notesDir = () => path.join(state.root, "review_notes");
  const snapDir = () => path.join(notesDir(), "snapshots");
  const needRoot = () => { if (!state.root) throw Object.assign(new Error("No folder is open yet."), { code: 409 }); return state.root; };

  async function readAllNotes() {
    const all = [];
    for (const f of await fsp.readdir(notesDir()).catch(() => [])) {
      if (!f.endsWith(".notes.json")) continue;
      try { all.push(JSON.parse(await fsp.readFile(path.join(notesDir(), f), "utf8"))); } catch { /* skip broken */ }
    }
    return all;
  }
  async function writeAtomic(file, text) {
    const tmp = file + ".tmp"; await fsp.writeFile(tmp, text, "utf8"); await fsp.rename(tmp, file);
  }

  // Volume and mute. Kept by the engine because the page's own storage is tied to an address that changes every launch.
  let settings = null;
  const cleanSettings = (base, input) => {
    const out = { ...base };
    if (typeof input?.volume === "number" && Number.isFinite(input.volume)) out.volume = Math.min(1, Math.max(0, input.volume));
    if (typeof input?.muted === "boolean") out.muted = input.muted;
    return out;
  };
  async function loadSettings() {
    if (settings) return settings;
    let saved = null;
    if (settingsFile) { try { saved = JSON.parse(await fsp.readFile(settingsFile, "utf8")); } catch { /* none yet, or unreadable: start fresh */ } }
    return (settings = cleanSettings({ volume: 1, muted: false }, saved));
  }

  async function body(req, limit = 20e6) {
    const chunks = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error("too big"), { code: 413 }); chunks.push(c); }
    return Buffer.concat(chunks).toString("utf8");
  }
  const send = (res, code, data, type = "application/json; charset=utf-8") => {
    res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };

  async function serveFile(req, res, file) {
    const st = await fsp.stat(file).catch(() => null);
    if (!st || !st.isFile()) return send(res, 404, { error: "not found" });
    const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range) {
      let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      if (!range[1]) end = st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { "Content-Range": `bytes */${st.size}` }); return res.end(); }
      end = Math.min(end, st.size - 1);
      res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Accept-Ranges": "bytes" });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Accept-Ranges": "bytes" });
      fs.createReadStream(file).pipe(res);
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const p = url.pathname;
      // Only answer requests addressed to this engine itself: a web page that points its own name at this computer is refused.
      const port = server.address()?.port, host = String(req.headers.host || "");
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: "not allowed" });
      // Only this page may save notes or update the app: refuse requests sent by other websites.
      if (req.method === "POST" && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(res, 403, { error: "not allowed" });
      if (req.method === "GET" && (p === "/" || p === "/index.html")) return serveFile(req, res, path.join(HERE, "public", "index.html"));
      if (req.method === "GET" && p.startsWith("/static/")) return serveFile(req, res, safeJoin(path.join(HERE, "public"), p.slice(8)));
      if (req.method === "GET" && p === "/favicon.ico") return serveFile(req, res, path.join(HERE, "public", "icon.ico"));
      if (req.method === "GET" && p === "/api/info")
        return send(res, 200, { root: state.root, name: state.root ? path.basename(state.root) : null, version: await localVersion(HERE).catch(() => "?"), updates: !!updater, app: !!app });
      if (req.method === "POST" && p === "/api/open-folder") {
        const before = state.opened;
        const dir = await pickFolder();
        // Something was opened from outside while the dialog was up (a video dropped on the shortcut or the window): the page now shows that, so keep it.
        if (!dir || state.opened !== before) return send(res, 200, { changed: false, root: state.root });
        const st = await fsp.stat(dir).catch(() => null);
        if (!st || !st.isDirectory()) return send(res, 400, { error: "That folder can't be opened." });
        state.root = path.resolve(dir);
        onFolder(state.root);
        return send(res, 200, { changed: true, root: state.root, name: path.basename(state.root) });
      }
      if (req.method === "GET" && p === "/api/version")
        return send(res, 200, updater ? await updater.check() : { local: await localVersion(HERE).catch(() => "0") });
      if (req.method === "POST" && p === "/api/update") return updater ? send(res, 200, await updater.apply()) : send(res, 404, { error: "not found" });
      if (req.method === "GET" && p === "/api/videos") {
        const vids = await listVideos(needRoot());
        const all = await readAllNotes();
        for (const v of vids) { const d = all.find((x) => x.video === v.path); v.open = d ? d.notes.filter((n) => n.status !== "done").length : 0; v.total = d ? d.notes.length : 0; }
        return send(res, 200, vids);
      }
      if (req.method === "GET" && p === "/media") {
        const file = safeJoin(needRoot(), url.searchParams.get("path"));
        if (!url.searchParams.has("preview")) return serveFile(req, res, file);
        const copy = previews ? await previews.file(file) : null;
        return copy ? serveFile(req, res, copy) : send(res, 404, { error: "not found" });
      }
      if (req.method === "GET" && p === "/api/probe") {
        const info = (await probe(safeJoin(needRoot(), url.searchParams.get("video")))) || {};
        return send(res, 200, { ...info, needsPreview: needsPreview(info.codec) });
      }
      if (p === "/api/preview" && (req.method === "GET" || req.method === "POST")) {
        const file = safeJoin(needRoot(), url.searchParams.get("video"));
        if (!VIDEO_EXT.has(path.extname(file).toLowerCase())) return send(res, 400, { error: "not a video" });
        // Deleted, moved or renamed since the list was made: say so, instead of offering a copy that can never be made.
        const there = await fsp.stat(file).catch(() => null);
        if (!there || !there.isFile()) return send(res, 200, { state: "missing" });
        if (!previews) return send(res, 200, { state: "unavailable" });
        if (req.method === "GET") return send(res, 200, await previews.status(file));
        const info = (await probe(file)) || {};
        return send(res, 200, await previews.start(file, { pixFmt: info.pixFmt || null, duration: info.duration || null }));
      }
      if (req.method === "GET" && p === "/api/settings") return send(res, 200, await loadSettings());
      if (req.method === "POST" && p === "/api/settings") {
        settings = cleanSettings(await loadSettings(), JSON.parse(await body(req, 10000)));
        if (settingsFile) { await fsp.mkdir(path.dirname(settingsFile), { recursive: true }); await writeAtomic(settingsFile, JSON.stringify(settings)); }
        return send(res, 200, settings);
      }
      if (req.method === "GET" && p === "/api/notes") {
        const rel = url.searchParams.get("video"); safeJoin(needRoot(), rel);
        const f = path.join(notesDir(), notesName(rel));
        const txt = await fsp.readFile(f, "utf8").catch(() => null);
        return send(res, 200, txt ? JSON.parse(txt) : { video: rel, notes: [] });
      }
      if (req.method === "POST" && p === "/api/notes") {
        const doc = JSON.parse(await body(req));
        if (!doc || typeof doc.video !== "string" || !Array.isArray(doc.notes)) return send(res, 400, { error: "bad notes" });
        safeJoin(needRoot(), doc.video);
        await fsp.mkdir(notesDir(), { recursive: true });
        for (const n of doc.notes) if (n && typeof n === "object") n.timecode = noteTimecode(n, doc.fps);
        doc.updated = new Date().toISOString();
        await writeAtomic(path.join(notesDir(), notesName(doc.video)), JSON.stringify(doc, null, 2));
        await writeAtomic(path.join(notesDir(), "NOTES.md"), notesMarkdown(await readAllNotes()));
        return send(res, 200, { ok: true, updated: doc.updated });
      }
      if (req.method === "POST" && p === "/api/snapshot") {
        const { id, data } = JSON.parse(await body(req));
        if (!/^[\w-]{1,80}$/.test(String(id)) || !/^data:image\/jpeg;base64,/.test(String(data))) return send(res, 400, { error: "bad snapshot" });
        needRoot();
        await fsp.mkdir(snapDir(), { recursive: true });
        await fsp.writeFile(path.join(snapDir(), id + ".jpg"), Buffer.from(data.split(",")[1], "base64"));
        return send(res, 200, { path: `snapshots/${id}.jpg` });
      }
      if (req.method === "GET" && p.startsWith("/notes-files/")) return serveFile(req, res, safeJoin((needRoot(), notesDir()), decodeURIComponent(p.slice(13))));
      send(res, 404, { error: "not found" });
    } catch (e) {
      send(res, [403, 409, 413].includes(e.code) ? e.code : 500, { error: String(e.message || e) });
    }
  });
  server.setRoot = (dir) => { state.root = path.resolve(dir); state.opened++; };
  server.getRoot = () => state.root;
  return server;
}

// ---------- the remembered folder (shared by the app and the command line) ----------

export const STORE = path.join(process.env.LOCALAPPDATA || os.homedir(), "FrameNotes");
const LAST_FOLDER = path.join(STORE, "last-folder.txt");

export async function lastFolder() {
  const p = (await fsp.readFile(LAST_FOLDER, "utf8").catch(() => "")).replace(/^\uFEFF/, "").trim();
  const st = p ? await fsp.stat(p).catch(() => null) : null;
  return st && st.isDirectory() ? p : null;
}
export async function rememberFolder(dir) {
  await fsp.mkdir(STORE, { recursive: true }).catch(() => {});
  await fsp.writeFile(LAST_FOLDER, dir, "utf8").catch(() => {});
}

// ---------- command line ----------

const INSTALL_PAGE = "https://github.com/cmotdibbler13/claude-apps/tree/main/frame-notes#install-windows";
const openInBrowser = (url) => {
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref();
};

/** The Windows folder picker (pick-folder.ps1), started from the page's Open folder button. */
function pickFolderDialog() {
  if (process.platform !== "win32") return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile("powershell", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "pick-folder.ps1")],
      { windowsHide: true, timeout: 30 * 60 * 1000 }, (err, stdout) => {
        const lines = String(stdout || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        resolve(err || !lines.length ? null : lines[lines.length - 1]);
      });
  });
}

async function main() {
  const args = process.argv.slice(2);
  let port = 4870, open = true, target = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") port = Number(args[++i]);
    else if (args[i] === "--port-file") i++;  // from the 1.2 launcher: no longer used
    else if (args[i] === "--no-open") open = false;
    else if (args[i] === "--app") {
      // Only the Frame Notes 1.2 shortcut passes --app. Frame Notes is now an installed program: show how to get it.
      openInBrowser(INSTALL_PAGE);
      return;
    }
    else if (args[i].trim()) target = args[i];
  }

  if (!target) { console.error('Usage: node server.mjs "<folder or video file>" [--port 4870] [--no-open]'); process.exit(1); }
  const found = await resolveTarget(target);
  if (!found) { console.error("Not found: " + target); process.exit(1); }
  const { root, first } = found;
  rememberFolder(root);

  const previewDir = path.join(STORE, "previews");
  prunePreviews(previewDir, 30 * 24 * 3600 * 1000);  // preview copies nobody has played for a month
  const server = createServer(root, { pickFolder: pickFolderDialog, onFolder: rememberFolder,
    settingsFile: path.join(STORE, "settings.json"), previews: createPreviews({ cacheDir: previewDir }) });
  const tryListen = (p, left) => new Promise((resolve, reject) => {
    server.once("error", (e) => (e.code === "EADDRINUSE" && left > 0 ? resolve(tryListen(p + 1, left - 1)) : reject(e)));
    server.listen(p, "127.0.0.1", () => resolve(p));
  });
  const used = await tryListen(port, 20);

  const url = `http://127.0.0.1:${used}/${first ? "?video=" + encodeURIComponent(first) : ""}`;
  console.log(`Frame Notes ${await localVersion(HERE).catch(() => "")} is open for: ${root}`);
  console.log(`Notes are saved in:      ${path.join(root, "review_notes")}`);
  console.log(`Page: ${url}`);
  console.log("Leave this window open while you review. Close it (or press Ctrl+C) when you're done.");
  if (open) openInBrowser(url);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
