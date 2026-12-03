// Updates for the Windows app: find the newest Frame Notes installer among the repository's GitHub
// releases, download it, check it, run it and quit. The installer shows its progress and opens Frame Notes again.
// Releases are tagged frame-notes-v<version> and carry Frame-Notes-Setup-<version>.exe.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { REPO, isNewer } from "./updater.mjs";

const TAG = /^frame-notes-v(\d+(?:\.\d+){1,3})$/;
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const HEADERS = { "User-Agent": "frame-notes-updater", Accept: "application/vnd.github+json" };

/** The newest release that is newer than `current` and has an installer: { version, url, size, sha256 } or null. */
export function pickRelease(releases, current) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const m = TAG.exec(String(r?.tag_name || ""));
    if (!m || r.draft || r.prerelease) continue;
    const version = m[1];
    const asset = (r.assets || []).find((a) => a.name === `Frame-Notes-Setup-${version}.exe`);
    if (!asset || !isNewer(version, best ? best.version : current)) continue;
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(asset.digest || ""));
    best = { version, url: asset.browser_download_url, size: asset.size, sha256: digest ? digest[1].toLowerCase() : null };
  }
  return best;
}

export async function latestRelease(current, fetchImpl = fetch) {
  let r;
  try { r = await fetchImpl(`https://api.github.com/repos/${REPO}/releases?per_page=50`, { headers: HEADERS, signal: AbortSignal.timeout(20000) }); }
  catch { throw new Error("Couldn't reach GitHub to check for a new version. Check the internet connection."); }
  if (!r.ok) throw new Error(`Couldn't check for a new version: GitHub answered ${r.status}. Try again later.`);
  return pickRelease(await r.json(), current);
}

/** Download a release's installer into dir and return its path. Nothing is kept unless the size and checksum match. */
export async function downloadInstaller(rel, dir, fetchImpl = fetch) {
  if (!/^\d+(\.\d+){1,3}$/.test(String(rel.version))) throw new Error("That update has an odd version number; nothing was downloaded.");
  if (!String(rel.url).startsWith(DOWNLOADS)) throw new Error("That update is not from the Frame Notes releases; nothing was downloaded.");
  const r = await fetchImpl(rel.url, { headers: { "User-Agent": HEADERS["User-Agent"] }, signal: AbortSignal.timeout(15 * 60 * 1000) });
  if (!r.ok) throw new Error(`Couldn't download the update: GitHub answered ${r.status}.`);
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, `Frame-Notes-Setup-${rel.version}.exe`);
  const hash = crypto.createHash("sha256");
  let size = 0;
  const out = await fsp.open(file, "w");
  let dropped = false;
  try {
    for await (const chunk of r.body) { size += chunk.length; hash.update(chunk); await out.write(chunk); }
  } catch { dropped = true; }
  finally { await out.close(); }
  if (dropped) { await fsp.rm(file, { force: true }); throw new Error("The update download was interrupted. Try again."); }
  const problem = size !== rel.size ? "The update download was incomplete. Try again."
    : rel.sha256 && hash.digest("hex") !== rel.sha256 ? "The update download doesn't match its checksum, so it was thrown away. Try again."
    : null;
  if (problem) { await fsp.rm(file, { force: true }); throw new Error(problem); }
  return file;
}

/** Clear installers left in dir by earlier updates. Never fails: one still in use is left for next time. */
export async function cleanDownloads(dir) {
  await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/** The updater the engine's Update button uses inside the app. run(file, args) starts the installer (it may return
 *  a promise that rejects if it can't be started); quit() closes the app. */
export function installerUpdater({ current, tmpDir, run, quit, fetchImpl = fetch }) {
  let running = null;
  async function apply() {
    const rel = await latestRelease(current, fetchImpl);
    if (!rel) return { updated: false, version: current };
    const file = await downloadInstaller(rel, tmpDir, fetchImpl);
    // "--updated" alone: the installer shows its small progress window, closes Frame Notes if it is still open and reopens it.
    // Only quit once the installer really is running: if Windows or an antivirus refuses to start it, stay open and say so.
    try { await run(file, ["--updated"]); }
    catch (e) { throw new Error("The update was downloaded but Windows wouldn't start it: " + String(e.message || e)); }
    quit();
    return { updated: true, version: rel.version };
  }
  return {
    async check() {
      try {
        const rel = await latestRelease(current, fetchImpl);
        return { local: current, remote: rel ? rel.version : current, newer: !!rel };
      } catch (e) { return { local: current, error: String(e.message || e) }; }
    },
    /** One update at a time: a second click while one is downloading gets the same result. */
    apply() {
      if (!running) running = apply().finally(() => { running = null; });
      return running;
    },
  };
}
