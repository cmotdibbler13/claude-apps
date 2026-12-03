// "Frame Notes.exe" --self-test "<folder>" "<output folder>"
// Drives the real window the way a person would (open the first video, step a frame, click the picture,
// type a note, press Enter), then checks the note and its snapshot reached the folder.
// Writes result.json and window.png to the output folder. Give it a copy of a folder: it adds a note.
import fsp from "node:fs/promises";
import path from "node:path";

const IN_PAGE = `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(100); } return false; };
  const $ = (id) => document.getElementById(id), v = $("v");
  // The page is ready once it lists videos, shows the welcome screen (no folder) or says the folder has no videos.
  await until(() => $("picker").options.length || getComputedStyle($("welcome")).display !== "none" || $("msg").textContent, 15000);
  const out = { title: document.title, version: $("ver").textContent, videos: $("picker").options.length,
    welcome: getComputedStyle($("welcome")).display !== "none", updateButton: getComputedStyle($("upd")).display !== "none" };
  if (!out.videos) return out;
  out.loaded = await until(() => v.readyState >= 2 && v.videoWidth > 0, 15000);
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
  out.saved = await until(() => /^Saved/.test($("saved").textContent), 8000);
  out.notes = document.querySelectorAll("#list .note").length;
  out.message = $("msg").textContent;
  return out;
})()`;

/** Returns the exit code: 0 if everything worked. */
export async function selfTest(win, { root, out }) {
  await fsp.mkdir(out, { recursive: true });
  let result = {};
  try {
    win.show();
    const page = await Promise.race([
      win.webContents.executeJavaScript(IN_PAGE, true),
      new Promise((_, reject) => setTimeout(() => reject(new Error("The window didn't answer within 45 seconds.")), 45000)),
    ]);
    result = { ...page };
    if (root) {
      const notes = path.join(root, "review_notes");
      result.noteInFile = /Self-test note/.test(await fsp.readFile(path.join(notes, "NOTES.md"), "utf8").catch(() => ""));
      const snaps = await fsp.readdir(path.join(notes, "snapshots")).catch(() => []);
      result.snapshotBytes = snaps.length ? (await fsp.stat(path.join(notes, "snapshots", snaps[0]))).size : 0;
      result.ok = !!(page.loaded && page.videoWidth > 0 && !page.playError && page.timecodeMatchesFrame && page.notes >= 1 && result.noteInFile && result.snapshotBytes > 2000);
    } else result.ok = !!(page.welcome && page.videos === 0);
    await fsp.writeFile(path.join(out, "window.png"), (await win.webContents.capturePage()).toPNG());
  } catch (e) { result.ok = false; result.error = String(e && e.message || e); }
  await fsp.writeFile(path.join(out, "result.json"), JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}
