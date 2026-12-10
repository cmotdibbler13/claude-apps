// Preview copies: Frame Notes can't play editing formats (ProRes, DNxHD, Animation, PNG layers), so with
// ffmpeg it makes an H.264 copy with exactly the same frames and plays that instead. The copies are kept
// in the app's own folder (never next to the film) and notes stay against the original file.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { execFile, spawn } from "node:child_process";

/** Codecs (as ffprobe names them) that need a preview copy. */
export const needsPreview = (codec) => /^(prores|dnxhd|qtrle|png)/i.test(String(codec || ""));

/** Pixel formats that carry transparency. */
export const hasAlpha = (pixFmt) => /^(yuva|gbrap|rgba|bgra|argb|abgr|ya\d)/i.test(String(pixFmt || ""));

/** ffmpeg arguments for a copy: every frame kept as it is, at most 1920 wide (and an even width, which H.264 needs),
 *  sound mixed down to stereo, a keyframe every 15 frames so stepping is quick. Needs ffmpeg 5.1 or later (-fps_mode). */
export function previewArgs({ input, output, pixFmt }) {
  // A transparent layer is shown over black: multiply the picture by its transparency before that is thrown away.
  const vf = (hasAlpha(pixFmt) ? "format=yuva444p,premultiply=inplace=1," : "") + "scale=w='trunc(min(1920,iw)/2)*2':h=-2";
  return ["-y", "-v", "error", "-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf, "-fps_mode", "passthrough",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-b:a", "160k",
    "-movflags", "+faststart", "-progress", "pipe:1", "-nostats", "-f", "mp4", output];
}

/** Where a file's copy lives. The name changes when the file is rendered again, so a stale copy is never played. */
export function previewPath(cacheDir, file, { size, mtimeMs }) {
  const hash = crypto.createHash("sha256").update(`${path.resolve(file)}|${size}|${Math.round(mtimeMs)}`).digest("hex").slice(0, 16);
  const name = path.basename(file, path.extname(file)).replace(/[^\w.\- ]+/g, "_").slice(0, 60);
  return path.join(cacheDir, `${name}-${hash}.mp4`);
}

/** Percentage from ffmpeg's -progress output (the last out_time_us it printed). Never 100: that is said when the copy is in place. */
export function parseProgress(text, duration) {
  const all = [...String(text).matchAll(/out_time_us=(\d+)/g)];
  if (!all.length || !(duration > 0)) return null;
  return Math.max(0, Math.min(99, Math.round((Number(all.at(-1)[1]) / 1e6 / duration) * 100)));
}

let ffmpegChecked = null;
/** Is ffmpeg installed? A yes is remembered for the run; a no is asked again next time, in case it has just been installed. */
export function ffmpegAvailable() {
  ffmpegChecked ??= new Promise((resolve) => execFile("ffmpeg", ["-version"], { timeout: 15000, windowsHide: true }, (err) => {
    if (err) ffmpegChecked = null;
    resolve(!err);
  }));
  return ffmpegChecked;
}

/** Make the copy with ffmpeg. Rejects with ffmpeg's own last words if it fails. */
export function ffmpegTranscode({ input, output, pixFmt, duration, onProgress = () => {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", previewArgs({ input, output, pixFmt }), { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stdout.on("data", (d) => { const p = parseProgress(d, duration); if (p != null) onProgress(p); });
    child.stderr.on("data", (d) => { if (err.length < 4000) err += d; });
    child.once("error", (e) => reject(new Error("ffmpeg couldn't be started: " + e.message)));
    child.once("close", (code) => {
      if (code === 0) return resolve();
      // The first thing ffmpeg complains about is the real reason; later lines are knock-on effects. Drop its "[part @ address]" prefix.
      const first = err.split(/\r?\n/).map((l) => l.replace(/^\[[^\]]*\]\s*/, "").trim()).find(Boolean);
      reject(new Error(first || `ffmpeg stopped with code ${code}`));
    });
  });
}

const exists = (f) => fsp.stat(f).then((s) => s.isFile() && s.size > 0, () => false);

/**
 * Keeps track of the copies. status(file) and start(file, { pixFmt, duration }) answer
 * { state: "none" | "working" | "ready" | "failed" | "unavailable", percent?, error? }; file(file) is the copy's path once ready.
 */
export function createPreviews({ cacheDir, transcode = ffmpegTranscode, available = ffmpegAvailable }) {
  const jobs = new Map();  // copy path -> { state: "working" | "failed", percent, error }
  const target = async (file) => { const st = await fsp.stat(file).catch(() => null); return st && st.isFile() ? previewPath(cacheDir, file, st) : null; };
  const report = (j) => (j.state === "working" ? { state: "working", percent: j.percent } : { state: "failed", error: j.error });

  async function status(file) {
    if (!(await available())) return { state: "unavailable" };
    const out = await target(file);
    if (!out) return { state: "none" };
    const j = jobs.get(out);
    if (j && j.state === "working") return report(j);
    if (await exists(out)) return { state: "ready" };
    return j ? report(j) : { state: "none" };
  }

  async function start(file, { pixFmt = null, duration = null } = {}) {
    const now = await status(file);
    if (now.state !== "none" && now.state !== "failed") return now;
    const out = await target(file);
    if (!out) return now;
    const already = jobs.get(out);  // another request got here first while this one was looking
    if (already && already.state === "working") return report(already);
    const job = { state: "working", percent: 0, error: null };
    jobs.set(out, job);
    const tmp = out + ".tmp";
    (async () => {
      try {
        await fsp.mkdir(cacheDir, { recursive: true });
        await transcode({ input: file, output: tmp, pixFmt, duration, onProgress: (p) => { job.percent = p; } });
        await fsp.rename(tmp, out);
        jobs.delete(out);
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        job.state = "failed"; job.error = String(e && e.message || e);
      }
    })();
    return report(job);
  }

  /** The copy to play, or null. Marks it as used today, so copies in use are never pruned. */
  async function file(f) {
    const out = await target(f);
    if (!out || !(await exists(out))) return null;
    const t = new Date(); await fsp.utimes(out, t, t).catch(() => {});
    return out;
  }

  return { status, start, file };
}

/** Delete copies not used for maxAgeMs, and half-made leftovers from a run that was closed mid-copy. Never fails. */
export async function prunePreviews(cacheDir, maxAgeMs, now = Date.now()) {
  for (const name of await fsp.readdir(cacheDir).catch(() => [])) {
    const f = path.join(cacheDir, name);
    const st = await fsp.stat(f).catch(() => null);
    if (!st || !st.isFile()) continue;
    if (name.endsWith(".tmp") || (name.endsWith(".mp4") && now - st.mtimeMs > maxAgeMs)) await fsp.rm(f, { force: true }).catch(() => {});
  }
}
