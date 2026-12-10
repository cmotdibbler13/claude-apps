// Frame Notes versions: this copy's number (the VERSION file) and how two version numbers compare.
// The Windows app updates itself from installer releases: see app-update.mjs.
import fsp from "node:fs/promises";
import path from "node:path";

export const REPO = "cmotdibbler13/claude-apps";

/** True if version a is newer than b ("1.10.0" > "1.9.2"). */
export function isNewer(a, b) {
  const pa = String(a).trim().split(".").map(Number), pb = String(b).trim().split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function localVersion(appDir) {
  return (await fsp.readFile(path.join(appDir, "VERSION"), "utf8")).trim();
}
