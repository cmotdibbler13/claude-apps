// A quick preview of one score take under the user's voice: the first minute, the score lowered and ducked
// under the voice. One ffmpeg run, stereo 48 kHz WAV. An existing preview is never replaced.
import { runProcess } from "../proc.js";
import { tool } from "../toolpaths.js";
import { SIDECHAIN } from "./mixdown.js";

const FFMPEG_MS = 5 * 60 * 1000;

export function quickMixArgs({ voice, score, out, seconds = 60, musicDb = -26 }) {
  const filter = `[0:a]asplit=2[v][vk];[1:a]volume=${musicDb}dB[m];[m][vk]${SIDECHAIN}[d];`
    + "[v][d]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[o]";
  return ["-y", "-i", voice, "-i", score, "-filter_complex", filter, "-map", "[o]", "-t", String(seconds), "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", out];
}

export async function quickMix(host, { voice, score, out }) {
  if (await host.fs.exists(out)) return out;
  const part = out.replace(/\.wav$/, ".part.wav");
  const discard = async () => { try { if (await host.fs.exists(part)) await host.fs.trash(part); } catch { /* best effort */ } };
  let r;
  try { r = await runProcess(host, tool("ffmpeg"), quickMixArgs({ voice, score, out: part }), { timeout: FFMPEG_MS }); }
  catch (e) { await discard(); throw e; }
  if (r.code !== 0) {
    await discard();
    throw new Error(`ffmpeg failed (code ${r.code}):\n${String(r.stderr ?? "").trim().split(/\r?\n/).slice(-5).join("\n")}`);
  }
  if (!(await host.fs.exists(part))) throw new Error("ffmpeg finished but the score preview was not created.");
  try { await host.fs.rename(part, out); } catch (e) { await discard(); throw e; }
  return out;
}
