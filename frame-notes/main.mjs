// Frame Notes for Windows: the program itself. It runs the engine (server.mjs) inside this process and
// shows its page in the app's own window. No browser and no separate Node.js are involved.
//
//   "Frame Notes.exe" ["<folder or video file>"]
//   "Frame Notes.exe" --self-test "<folder>" "<output folder>"    checks itself and quits (see README, Tests)
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createServer, STORE, lastFolder, rememberFolder } from "./server.mjs";
import { installerUpdater, cleanDownloads } from "./app-update.mjs";
import { targetFromArgv, resolveTarget, visibleBounds } from "./app-helpers.mjs";
import { createPreviews, prunePreviews } from "./preview.mjs";
import { selfTest } from "./self-test.mjs";

const DEFAULT_SIZE = { width: 1600, height: 960 };
const args = process.argv.slice(app.isPackaged ? 1 : 2);
const testAt = args.indexOf("--self-test");
const test = testAt >= 0 ? { folder: args[testAt + 1] || "", out: path.resolve(args[testAt + 2] || "frame-notes-self-test") } : null;

let win = null, server = null, base = "";

app.setAppUserModelId("com.cmotdibbler13.framenotes");
Menu.setApplicationMenu(null);
// The self-test keeps its own settings folder, so it can run while Frame Notes is open and leaves no trace in the real one.
if (test) app.setPath("userData", path.join(test.out, "profile"));

const stateFile = () => path.join(app.getPath("userData"), "window.json");
const readState = async () => { try { return JSON.parse(await fsp.readFile(stateFile(), "utf8")); } catch { return null; } };
function saveState() {
  if (!win || test) return;
  try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch { /* not worth stopping for */ }
}

async function pickFolder() {
  const r = await dialog.showOpenDialog(win, {
    title: "Choose a film folder (or any folder with videos in it)", buttonLabel: "Open folder",
    defaultPath: server.getRoot() || (await lastFolder()) || undefined, properties: ["openDirectory"],
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
}

const pageFor = (found) => base + "/" + (found && found.first ? "?video=" + encodeURIComponent(found.first) : "");

/** A note is being typed: ask before throwing it away. True means go ahead. (The self-test always keeps the note.) */
async function okToLeave() {
  const typing = await win.webContents.executeJavaScript("typeof frameNotesNoteInProgress === 'function' && frameNotesNoteInProgress()", true).catch(() => false);
  if (!typing) return true;
  if (test) return false;
  const { response } = await dialog.showMessageBox(win, {
    type: "question", title: "Frame Notes", message: "You're in the middle of typing a note.",
    detail: "Opening something else now will discard it.", buttons: ["Keep typing", "Discard the note"], defaultId: 0, cancelId: 0,
  });
  return response === 1;
}

/** Switch the open window to another folder (or a video in it). False if the person chose to carry on with their note. */
async function openTarget(found) {
  if (!(await okToLeave())) return false;
  server.setRoot(found.root);
  if (!test) rememberFolder(found.root);
  // Answer first, then load: loading replaces the page that is waiting for the answer.
  setImmediate(() => win && win.loadURL(pageFor(found)).catch(() => {}));
  return true;
}

async function createWindow(found) {
  const saved = await readState();
  const bounds = visibleBounds(saved, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
  win = new BrowserWindow({
    ...bounds, minWidth: 900, minHeight: 600, show: false, backgroundColor: "#111214", title: "Frame Notes",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(import.meta.dirname, "preload.cjs") },
  });
  if (saved && saved.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());
  win.on("close", saveState);
  win.on("closed", () => { win = null; });

  // This window only ever shows Frame Notes' own page.
  const wc = win.webContents;
  wc.on("will-navigate", (e, url) => { if (!url.startsWith(base + "/")) e.preventDefault(); });
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown") return;
    if (input.key === "F11") { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    else if (input.key === "F12" && !app.isPackaged) wc.toggleDevTools();
  });
  await win.loadURL(pageFor(found));
}

async function start() {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, allow) => allow(false));

  let found = await resolveTarget(test ? test.folder : targetFromArgv(args));
  if (!found && !test) { const last = await lastFolder(); if (last) found = { root: last, first: "" }; }
  if (found && !test) rememberFolder(found.root);

  // Updates come as installers, so only the installed program offers them.
  const updateDir = path.join(app.getPath("temp"), "frame-notes-update");
  const updater = app.isPackaged && !test ? installerUpdater({
    current: app.getVersion(), tmpDir: updateDir,
    run: (file, a) => new Promise((resolve, reject) => {
      const child = spawn(file, a, { detached: true, stdio: "ignore" });
      child.once("error", reject);
      child.once("spawn", () => { child.unref(); resolve(); });
    }),
    quit: () => setTimeout(() => app.quit(), 800),
  }) : null;

  // The self-test keeps its settings and preview copies in its own output folder.
  const store = test ? test.out : STORE;
  const previewDir = path.join(store, "previews");
  server = createServer(found ? found.root : null, {
    pickFolder, onFolder: (r) => { if (!test) rememberFolder(r); }, updater, app: true,
    settingsFile: path.join(store, "settings.json"), previews: createPreviews({ cacheDir: previewDir }),
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  // A folder or video dropped on the window: the page hands over its path (preload.cjs). Only our own page may ask.
  ipcMain.handle("open-path", async (e, dropped) => {
    if (!win || e.sender !== win.webContents || !String(e.senderFrame?.url || "").startsWith(base + "/")) return false;
    const target = await resolveTarget(typeof dropped === "string" ? dropped : "");
    if (!target) return false;
    return (await openTarget(target)) ? true : "kept";
  });

  await createWindow(found);
  if (test) return app.exit(await selfTest(win, { root: found ? found.root : null, out: test.out }));

  // Frame Notes 1.2 showed its page in an Edge window with its own profile folder: clear that away.
  fsp.rm(path.join(STORE, "window"), { recursive: true, force: true }).catch(() => {});
  // The installer an earlier update downloaded has done its job.
  cleanDownloads(updateDir);
  // Preview copies nobody has played for a month.
  prunePreviews(previewDir, 30 * 24 * 3600 * 1000);
}

if (!test && !app.requestSingleInstanceLock()) app.quit();
else {
  // Frame Notes is already open and was started again (perhaps with a folder or video dropped on the shortcut).
  app.on("second-instance", async (_e, argv, cwd) => {
    if (!win) return;
    const found = await resolveTarget(targetFromArgv(argv.slice(1)), cwd);
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    if (found) await openTarget(found);
  });
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(start).catch((e) => {
    if (test) { console.error(e); return app.exit(1); }
    dialog.showErrorBox("Frame Notes couldn't start", String(e && e.message || e));
    app.exit(1);
  });
}
