// "Frame Notes.exe" --self-test "<folder>" "<output folder>"
// Drives the real window the way a person would: open the first video (making a preview copy first if it
// needs one), step a frame, click the picture, type a note, press Enter, turn the volume down, then drop
// another folder on the window, once with a note half typed (it must be kept) and once without (it must open).
// Checks the note, its snapshot and the volume were saved. Writes result.json and window.png to the output folder.
// Give it a copy of a folder: it adds a note. Nothing outside the two folders is touched.
import fsp from "node:fs/promises";
import path from "node:path";
import { listVideos } from "./server.mjs";

// No backslashes in here: this text is a template, so a regular expression's \s or \b would not survive.
const IN_PAGE = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(100); } return false; };
  const $ = (id) => document.getElementById(id), v = $("v");
  const shown = (id) => getComputedStyle($(id)).display !== "none";
  // The page is ready once it lists videos, shows the welcome screen (no folder) or says the folder has no videos.
  await until(() => $("picker").options.length || shown("welcome") || $("msg").textContent, 15000);
  const out = { title: document.title, version: $("ver").textContent, videos: $("picker").options.length,
    welcome: shown("welcome"), updateButton: shown("upd"), dropApi: !!window.frameNotesApp };
  if (!out.videos) return out;
  const playable = () => v.readyState >= 2 && v.videoWidth > 0;
  await until(() => playable() || (shown("prev") && shown("prevBtn")), 15000);
  out.previewOffered = shown("prev");
  if (out.previewOffered) { out.previewText = $("prevText").textContent; $("prevBtn").click(); }
  out.loaded = await until(playable, out.previewOffered ? 180000 : 15000);
  out.previewUsed = (v.getAttribute("src") || "").includes("preview=1") && shown("chip");
  out.previewMessage = shown("prev") ? $("prevText").textContent : "";
  out.videoWidth = v.videoWidth; out.videoHeight = v.videoHeight; out.playError = v.error ? v.error.message : null;
  $("nextF").click();
  await until(() => !v.seeking && v.currentTime > 0, 5000);
  out.readout = $("readout").textContent;
  out.timecodeMatchesFrame = out.readout.startsWith("0:00:01 frame 1 ");  // one step from the start is frame 1 in both
  const r = v.getBoundingClientRect();
  v.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
  const ta = document.querySelector("#composer textarea");
  out.composer = !!ta;
  if (ta) { ta.value = "Self-test note"; ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }
  out.saved = await until(() => $("saved").textContent.startsWith("Saved"), 8000);
  out.notes = document.querySelectorAll("#list .note").length;
  $("vol").value = "0.35"; $("vol").dispatchEvent(new Event("input", { bubbles: true }));
  out.volume = v.volume;
  await sleep(900);  // the volume is saved a moment after the slider stops
  out.message = $("msg").textContent;
  return out;
})()`;

const withTimeout = (promise, ms, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(what)), ms))]);

/** Drop a folder on the middle of the window through Chromium's own drag events, as a real drag from Explorer would. */
async function dropOnWindow(win, folder) {
  const dbg = win.webContents.debugger;
  dbg.attach("1.3");
  try {
    const [w, h] = win.getContentSize();
    const data = { items: [], files: [folder], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"]) await dbg.sendCommand("Input.dispatchDragEvent", { type, x: Math.round(w / 2), y: Math.round(h / 2), data });
  } finally { dbg.detach(); }
}

/** Returns the exit code: 0 if everything worked. */
export async function selfTest(win, { root, out }) {
  await fsp.mkdir(out, { recursive: true });
  let result = {};
  try {
    win.show();
    const page = await withTimeout(win.webContents.executeJavaScript(IN_PAGE, true), 240000, "The window didn't answer within 4 minutes.");
    result = { ...page };
    await fsp.writeFile(path.join(out, "window.png"), (await win.webContents.capturePage()).toPNG());
    if (!root) result.ok = !!(page.welcome && page.videos === 0 && page.dropApi);
    else {
      const notes = path.join(root, "review_notes");
      result.noteInFile = /Self-test note/.test(await fsp.readFile(path.join(notes, "NOTES.md"), "utf8").catch(() => ""));
      const snaps = await fsp.readdir(path.join(notes, "snapshots")).catch(() => []);
      result.snapshotBytes = snaps.length ? (await fsp.stat(path.join(notes, "snapshots", snaps[0]))).size : 0;
      result.volumeSaved = JSON.parse(await fsp.readFile(path.join(out, "settings.json"), "utf8").catch(() => "{}")).volume ?? null;

      // Drop another folder (holding a copy of this folder's first video) on the window.
      const first = (await listVideos(root))[0];
      const dropped = path.join(out, "dropped");
      await fsp.mkdir(dropped, { recursive: true });
      await fsp.copyFile(path.join(root, first.path), path.join(dropped, "dropped clip" + path.extname(first.path)));
      // First with a note half typed: the drop must not throw it away (in the self-test the answer is always "keep typing").
      const wc = win.webContents;
      await wc.executeJavaScript(`(() => { const v = document.getElementById("v"), r = v.getBoundingClientRect();
        v.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + r.width / 3, clientY: r.top + r.height / 3 }));
        const ta = document.querySelector("#composer textarea"); if (ta) ta.value = "half typed"; })()`, true);
      await dropOnWindow(win, dropped);
      await new Promise((r) => setTimeout(r, 2000));
      result.noteKeptOnDrop = await wc.executeJavaScript(
        `document.title !== "Frame Notes · dropped" && (document.querySelector("#composer textarea") || {}).value === "half typed"`, true).catch(() => false);
      await wc.executeJavaScript(`(() => { const ta = document.querySelector("#composer textarea"); if (ta) ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); })()`, true).catch(() => {});

      await dropOnWindow(win, dropped);
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline && !result.dropOpened) {
        await new Promise((r) => setTimeout(r, 300));
        result.dropOpened = await win.webContents.executeJavaScript(
          `document.title === "Frame Notes · dropped" && [...document.getElementById("picker").options].some((o) => o.value.startsWith("dropped clip"))`, true).catch(() => false);
      }

      result.ok = !!(page.loaded && page.videoWidth > 0 && !page.playError && page.timecodeMatchesFrame && page.notes >= 1
        && result.noteInFile && result.snapshotBytes > 2000 && page.volume === 0.35 && result.volumeSaved === 0.35
        && page.dropApi && result.noteKeptOnDrop && result.dropOpened && (!page.previewOffered || page.previewUsed));
    }
  } catch (e) { result.ok = false; result.error = String(e && e.message || e); }
  await fsp.writeFile(path.join(out, "result.json"), JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}
