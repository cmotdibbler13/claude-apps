// Frame Notes: watch a film or clip in the browser, click on any frame and leave a note.
// Notes are saved in a review_notes folder inside the folder you open, for Claude Code to read and fix.
// No installs needed beyond Node 18+. ffprobe (optional) gives the exact frame rate.
//
//   node server.mjs "<folder or video file>" [--port 4870] [--no-open] [--port-file <file>]
//
// Exit code 3 means "updated, please start me again" (Frame Notes.cmd does that).

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isNewer, localVersion, remoteVersion, update } from "./updater.mjs";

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

export function timecode(seconds, fps) {
  const f = Math.max(0, Math.round(seconds * fps));
  const fr = Math.round(fps);
  const s = Math.floor(f / fr), ff = f % fr;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n) => String(n).padStart(2, "0");
  return (h ? `${h}:${p(m)}` : `${m}`) + `:${p(ss)}:${p(ff)}`;
}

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
      lines.push(`- [${n.status === "done" ? "x" : " "}] **${n.timecode}** (frame ${n.frame}, ${where}): ${n.text}${n.snapshot ? ` — [snapshot](${n.snapshot})` : ""}${n.reply ? `\n  - Reply: ${n.reply}` : ""}`);
    }
    lines.push("");
  }
  lines.splice(4, 0, `${open} open note${open === 1 ? "" : "s"}.`, "");
  lines.splice(6, 1);
  return lines.join("\n");
}

function probe(file) {
  return new Promise((resolve) => {
    execFile("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,codec_name,width,height:format=duration", "-of", "json", file],
      { timeout: 15000 }, (err, stdout) => {
        if (err) return resolve(null);
        try {
          const j = JSON.parse(stdout); const s = j.streams?.[0] || {};
          const [a, b] = String(s.r_frame_rate || "0/1").split("/").map(Number);
          resolve({ fps: b ? Math.round((a / b) * 1000) / 1000 : null, codec: s.codec_name, width: s.width, height: s.height, duration: Number(j.format?.duration) || null });
        } catch { resolve(null); }
      });
  });
}

// ---------- server ----------

/**
 * root: the folder being reviewed (null = none chosen yet).
 * onUpdated: called after a successful update (the launcher restarts us).
 * pickFolder: shows a folder picker and resolves to the chosen folder or null.
 * onFolder: called with the new folder whenever it changes.
 * onSeen / onBye: the app window is still open / has just closed (heartbeat for app mode).
 */
export function createServer(root, { onUpdated = () => {}, pickFolder = async () => null, onFolder = () => {}, onSeen = () => {}, onBye = () => {} } = {}) {
  const state = { root: root ? path.resolve(root) : null };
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

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const p = url.pathname;
      // Only this page may save notes or update the app: refuse requests sent by other websites.
      if (req.method === "POST" && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(res, 403, { error: "not allowed" });
      onSeen();
      if (req.method === "GET" && (p === "/" || p === "/index.html")) return serveFile(req, res, path.join(HERE, "public", "index.html"));
      if (req.method === "GET" && p.startsWith("/static/")) return serveFile(req, res, safeJoin(path.join(HERE, "public"), p.slice(8)));
      if (req.method === "GET" && p === "/favicon.ico") return serveFile(req, res, path.join(HERE, "frame-notes.ico"));
      if (req.method === "GET" && p === "/api/ping") return send(res, 200, { ok: true });
      if (req.method === "POST" && p === "/api/bye") { onBye(); return send(res, 200, { ok: true }); }
      if (req.method === "GET" && p === "/api/info")
        return send(res, 200, { root: state.root, name: state.root ? path.basename(state.root) : null, version: await localVersion(HERE).catch(() => "?") });
      if (req.method === "POST" && p === "/api/open-folder") {
        const dir = await pickFolder();
        if (!dir) return send(res, 200, { changed: false, root: state.root });
        const st = await fsp.stat(dir).catch(() => null);
        if (!st || !st.isDirectory()) return send(res, 400, { error: "That folder can't be opened." });
        state.root = path.resolve(dir);
        onFolder(state.root);
        return send(res, 200, { changed: true, root: state.root, name: path.basename(state.root) });
      }
      if (req.method === "GET" && p === "/api/version") {
        const local = await localVersion(HERE).catch(() => "0");
        try { const remote = await remoteVersion(); return send(res, 200, { local, remote, newer: isNewer(remote, local) }); }
        catch (e) { return send(res, 200, { local, error: String(e.message || e) }); }
      }
      if (req.method === "POST" && p === "/api/update") {
        const local = await localVersion(HERE).catch(() => "0");
        const remote = await remoteVersion();
        if (!isNewer(remote, local)) return send(res, 200, { updated: false, version: local });
        const v = await update(HERE, (m) => console.log("[update] " + m));
        console.log(`[update] Updated to version ${v}. Restarting...`);
        send(res, 200, { updated: true, version: v });
        setTimeout(onUpdated, 300);
        return;
      }
      if (req.method === "GET" && p === "/api/videos") {
        const vids = await listVideos(needRoot());
        const all = await readAllNotes();
        for (const v of vids) { const d = all.find((x) => x.video === v.path); v.open = d ? d.notes.filter((n) => n.status !== "done").length : 0; v.total = d ? d.notes.length : 0; }
        return send(res, 200, vids);
      }
      if (req.method === "GET" && p === "/media") return serveFile(req, res, safeJoin(needRoot(), url.searchParams.get("path")));
      if (req.method === "GET" && p === "/api/probe") return send(res, 200, (await probe(safeJoin(needRoot(), url.searchParams.get("video")))) || {});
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
}

// ---------- command line ----------

const STORE = path.join(process.env.LOCALAPPDATA || os.homedir(), "FrameNotes");
const LAST_FOLDER = path.join(STORE, "last-folder.txt");

async function lastFolder() {
  const p = (await fsp.readFile(LAST_FOLDER, "utf8").catch(() => "")).replace(/^\uFEFF/, "").trim();
  const st = p ? await fsp.stat(p).catch(() => null) : null;
  return st && st.isDirectory() ? p : null;
}
async function rememberFolder(dir) {
  await fsp.mkdir(STORE, { recursive: true }).catch(() => {});
  await fsp.writeFile(LAST_FOLDER, dir, "utf8").catch(() => {});
}

/** The Windows folder picker (pick-folder.ps1), started from the app's Open folder button. */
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

/** Edge (on every Windows 11 PC), or Chrome, to show the page as its own app window. */
function findAppBrowser() {
  const pf86 = process.env["ProgramFiles(x86)"], pf = process.env.ProgramFiles, la = process.env.LOCALAPPDATA;
  return [
    pf86 && path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
    pf && path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
    pf && path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
    pf86 && path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
    la && path.join(la, "Google", "Chrome", "Application", "chrome.exe"),
  ].filter(Boolean).find((f) => fs.existsSync(f));
}

/** First run of a new version on Windows: give launch files Windows line endings and point the existing
 *  shortcuts (only ones that already open this copy) at the current launcher. Runs once per version. */
async function afterUpdate() {
  if (process.platform !== "win32") return;
  const v = await localVersion(HERE).catch(() => null);
  const marker = path.join(HERE, ".setup-done");  // per copy of the app, not per computer
  if (!v || (await fsp.readFile(marker, "utf8").catch(() => "")).trim() === v) return;
  for (const f of await fsp.readdir(HERE).catch(() => [])) {
    if (!/\.(cmd|vbs)$/i.test(f)) continue;
    const file = path.join(HERE, f), text = await fsp.readFile(file, "utf8"), fixed = text.replace(/\r?\n/g, "\r\n");
    if (fixed !== text) await fsp.writeFile(file, fixed, "utf8");
  }
  await new Promise((resolve) => execFile("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "Install-Shortcuts.ps1"), "-RefreshOnly"],
    { windowsHide: true, timeout: 60000 }, () => resolve()));
  await fsp.mkdir(STORE, { recursive: true }).catch(() => {});
  await fsp.writeFile(marker, v).catch(() => {});
}

async function main() {
  afterUpdate().catch(() => {});
  const args = process.argv.slice(2);
  let port = 4870, open = true, target = null, sessionFile = null, app = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") port = Number(args[++i]);
    else if (args[i] === "--port-file") sessionFile = args[++i];
    else if (args[i] === "--no-open") open = false;
    else if (args[i] === "--app") app = true;
    else if (args[i].trim()) target = args[i];
  }

  // The session file keeps the port and open folder, so after an update the restarted app
  // comes back on the same address with the same folder and the open window just reloads.
  let session = {};
  if (sessionFile) {
    const txt = await fsp.readFile(sessionFile, "utf8").catch(() => "");
    try { session = JSON.parse(txt) || {}; } catch { if (Number(txt) > 0) session = { port: Number(txt) }; }
  }
  if (session.port > 0) port = session.port;

  let root = null, first = "";
  if (session.root) root = session.root;
  else if (target) {
    target = path.resolve(target.replace(/^"|"$/g, ""));
    const st = await fsp.stat(target).catch(() => null);
    if (st) { root = st.isDirectory() ? target : path.dirname(target); first = st.isDirectory() ? "" : path.basename(target); }
    else if (!app) { console.error("Not found: " + target); process.exit(1); }
  } else if (app) root = await lastFolder();
  if (!root && !app) { console.error('Usage: node server.mjs "<folder or video file>" [--app] [--port 4870] [--no-open]'); process.exit(1); }
  if (root) rememberFolder(root);

  let used = port, lastSeen = Date.now(), byeTimer = null;
  const saveSession = (r) => sessionFile && fsp.writeFile(sessionFile, JSON.stringify({ port: used, root: r })).catch(() => {});
  const server = createServer(root, {
    onUpdated: () => process.exit(3),
    pickFolder: pickFolderDialog,
    onFolder: (r) => { saveSession(r); rememberFolder(r); },
    onSeen: () => { lastSeen = Date.now(); if (byeTimer) { clearTimeout(byeTimer); byeTimer = null; } },
    // The window said goodbye: stop soon, unless it was only reloading (it pings again within seconds).
    onBye: () => { if (app) byeTimer = setTimeout(() => process.exit(0), 8000); },
  });
  const tryListen = (p, left) => new Promise((resolve, reject) => {
    server.once("error", (e) => (e.code === "EADDRINUSE" && left > 0 ? resolve(tryListen(p + 1, left - 1)) : reject(e)));
    server.listen(p, "127.0.0.1", () => resolve(p));
  });
  used = await tryListen(port, 20);
  await saveSession(root);
  // App mode: if the window is gone without saying goodbye (closed while asleep, crashed), stop after a few minutes.
  if (app) setInterval(() => { if (Date.now() - lastSeen > 4 * 60 * 1000) process.exit(0); }, 30 * 1000);

  const url = `http://127.0.0.1:${used}/${first ? "?video=" + encodeURIComponent(first) : ""}`;
  console.log(`Frame Notes ${await localVersion(HERE).catch(() => "")} is open for: ${root || "(no folder yet)"}`);
  if (root) console.log(`Notes are saved in:      ${path.join(root, "review_notes")}`);
  console.log(`Page: ${url}`);
  if (!app) console.log("Leave this window open while you review. Close it (or press Ctrl+C) when you're done.");
  if (open) {
    const browser = app && process.platform === "win32" ? findAppBrowser() : null;
    if (browser) {
      // Its own window and taskbar button, with its own small profile so it never mixes with your normal browsing.
      spawn(browser, [`--app=${url}`, `--user-data-dir=${path.join(STORE, "window")}`, "--no-first-run", "--no-default-browser-check", "--window-size=1600,960"],
        { stdio: "ignore", detached: true }).unref();
    } else {
      const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
      spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref();
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
