// Small pieces the Windows app (main.mjs) and the command line share. No Electron in here, so they can be tested with plain Node.
import fsp from "node:fs/promises";
import path from "node:path";

/** The folder or video a launch was given: the first argument that isn't blank or a switch. */
export function targetFromArgv(args) {
  for (const a of args || []) {
    const s = String(a).trim().replace(/^"|"$/g, "");
    if (s && !s.startsWith("-")) return s;
  }
  return null;
}

/** What to open for a folder or a video file: { root, first }. null if it isn't there (deleted, or a drive that's unplugged). */
export async function resolveTarget(p, cwd = process.cwd()) {
  if (!p || !String(p).trim()) return null;
  const full = path.resolve(cwd, String(p).trim().replace(/^"|"$/g, ""));
  const st = await fsp.stat(full).catch(() => null);
  if (!st) return null;
  return st.isDirectory() ? { root: full, first: "" } : { root: path.dirname(full), first: path.basename(full) };
}

/** Where to put the window: the saved place if enough of it is still on a screen, otherwise the usual size (centred by Electron). */
export function visibleBounds(saved, workAreas, fallback) {
  const ok = saved && ["x", "y", "width", "height"].every((k) => Number.isFinite(saved[k])) && saved.width >= 200 && saved.height >= 200;
  if (ok) {
    for (const a of workAreas || []) {
      const w = Math.min(saved.x + saved.width, a.x + a.width) - Math.max(saved.x, a.x);
      const h = Math.min(saved.y + saved.height, a.y + a.height) - Math.max(saved.y, a.y);
      if (w >= 100 && h >= 100) return { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
    }
  }
  const first = (workAreas || [])[0];
  return first ? { width: Math.min(fallback.width, first.width), height: Math.min(fallback.height, first.height) } : { ...fallback };
}
