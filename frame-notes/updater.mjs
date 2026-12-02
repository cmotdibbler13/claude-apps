// Frame Notes updater: compares this folder's VERSION with the one on GitHub and, if GitHub's is
// newer, downloads this app's files from the repository and copies them over this folder.
// Notes are never touched (they live in each film's review_notes folder, not here).
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const REPO = "cmotdibbler13/claude-apps";
export const BRANCH = "main";
export const FOLDER = "frame-notes";
const API = `https://api.github.com/repos/${REPO}/contents`;

/** True if version a is newer than b ("1.10.0" > "1.9.2"). */
export function isNewer(a, b) {
  const pa = String(a).trim().split(".").map(Number), pb = String(b).trim().split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function get(url, as = "json") {
  const r = await fetch(url, {
    headers: { "User-Agent": "frame-notes-updater", Accept: as === "json" ? "application/vnd.github+json" : "application/vnd.github.raw" },
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  return as === "json" ? r.json() : Buffer.from(await r.arrayBuffer());
}

export async function localVersion(appDir) {
  return (await fsp.readFile(path.join(appDir, "VERSION"), "utf8")).trim();
}

export async function remoteVersion() {
  try {
    return (await get(`${API}/${FOLDER}/VERSION?ref=${BRANCH}`, "raw")).toString("utf8").trim();
  } catch {
    // The plain file address is the fallback; it can lag GitHub by a few minutes.
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${FOLDER}/VERSION`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error("Couldn't reach GitHub to check for a new version. Check the internet connection.");
    return (await r.text()).trim();
  }
}

async function listFiles(dir) {
  const out = [];
  for (const it of await get(`${API}/${dir}?ref=${BRANCH}`)) {
    if (it.type === "dir") out.push(...(await listFiles(it.path)));
    else if (it.type === "file") out.push(it.path);
  }
  return out;
}

/** Download the app's files into a staging folder, then copy them over appDir (VERSION last). */
export async function update(appDir, log = () => {}) {
  const files = await listFiles(FOLDER);
  if (!files.includes(`${FOLDER}/VERSION`)) throw new Error("The copy on GitHub looks incomplete; nothing was changed.");
  const stage = await fsp.mkdtemp(path.join(os.tmpdir(), "frame-notes-update-"));
  const root = path.resolve(appDir);
  try {
    const rels = [];
    for (const f of files) {
      const rel = f.slice(FOLDER.length + 1);
      if (!rel || rel.includes("..")) continue;
      log(`Downloading ${rel}`);
      let data = await get(`${API}/${f.split("/").map(encodeURIComponent).join("/")}?ref=${BRANCH}`, "raw");
      // Windows batch files need Windows line endings (GitHub stores them with Unix ones).
      if (/\.(cmd|vbs)$/i.test(rel)) data = Buffer.from(data.toString("utf8").replace(/\r?\n/g, "\r\n"), "utf8");
      const to = path.join(stage, rel);
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.writeFile(to, data);
      rels.push(rel);
    }
    // Everything downloaded: now copy over the app, with VERSION last so a failed copy retries next time.
    rels.sort((a, b) => (a === "VERSION") - (b === "VERSION"));
    for (const rel of rels) {
      const to = path.resolve(root, rel);
      if (!to.startsWith(root + path.sep)) continue;
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(path.join(stage, rel), to);
    }
    return (await fsp.readFile(path.join(stage, "VERSION"), "utf8")).trim();
  } finally {
    await fsp.rm(stage, { recursive: true, force: true });
  }
}
