// Judging takes: Claude picks the better of two pictures from stills, and a score from measurements.
import { askJson, ClaudeError } from "../claude.js";
import { readImages, canSendImages } from "../images.js";
import { runProcess } from "../proc.js";
import { tool } from "../toolpaths.js";
import { join } from "../paths.js";

const FFMPEG_MS = 2 * 60 * 1000;
const FRACTIONS = [0.1, 0.5, 0.9];
const IS_PICTURE = /\.(png|jpe?g|webp)$/i;
const DEFAULT_MAX_IMAGES = 6;
// Which of the three stills (10%, 50%, 90%) to make when fewer are wanted; the file keeps its full-set number.
const WHICH = { 1: [1], 2: [0, 2], 3: [0, 1, 2] };
export const NO_PICTURES_REASON = "Claude couldn't look at the pictures, so pick at the contact sheet.";

export const PICK_INSTRUCTIONS = [
  "You are judging takes of one picture for a dark documentary film. The stills are in DATA.takes order; each take lists which stills (1-based, in the images you were sent) belong to it. A video take has three stills from its start, middle and end.",
  "Pick the better take. Rules: a dark documentary look; for line art, fine single-weight light lines on pure black, no fill, no text, no frame; no readable invented text, no logos, no distorted hands or faces; it must match the line it sits under (DATA.asset.line).",
  "goodEnough is true when the pick could go in the film as it is.",
  'Answer {"pick": n, "runnerUp": n|null, "reason": "<one plain sentence>", "goodEnough": true|false}, using the take numbers n from DATA.',
].join("\n");

export const SCORE_INSTRUCTIONS = [
  "You are choosing a music score for a film. You can't hear the music, so pick from the measurements against the brief and the film length (DATA.filmS, in seconds).",
  "Prefer a take within 10% of filmS, not quiet, with headroom (a peak below 0 dB, not clipped). Mean and peak are in dB.",
  'Answer {"pick": n, "runnerUp": n|null, "reason": "<one plain sentence>"}, using the take numbers n from DATA.',
].join("\n");

export function stillArgs(file, out, atS) {
  return ["-y", "-ss", String(atS), "-i", file, "-frames:v", "1", "-vf", "scale=640:-2", out];
}

const round = (x) => Math.round(x * 100) / 100;

export async function stillsFor(host, file, { lengthS, outBase, count = 3 }) {
  if (IS_PICTURE.test(file)) return [file];
  const outs = [];
  for (const i of WHICH[Math.min(3, Math.max(1, count))]) {
    const out = `${outBase}_s${i + 1}.png`;
    if (!(await host.fs.exists(out))) {
      const r = await runProcess(host, tool("ffmpeg"), stillArgs(file, out, round(lengthS * FRACTIONS[i])), { timeout: FFMPEG_MS });
      if (r.code !== 0) throw new Error(`Couldn't take a still from ${String(file).split(/[\\/]/).pop()}.`);
    }
    outs.push(out);
  }
  return outs;
}

function checkPick(out, ns, { goodEnough }) {
  if (!out || typeof out !== "object") throw new Error("Claude's answer wasn't an object.");
  if (!ns.includes(out.pick)) throw new Error("Claude picked a take that doesn't exist.");
  if (out.runnerUp != null && (!ns.includes(out.runnerUp) || out.runnerUp === out.pick)) throw new Error("Claude's runner-up isn't another take.");
  if (typeof out.reason !== "string" || !out.reason.trim()) throw new Error("Claude gave no reason.");
  if (goodEnough && typeof out.goodEnough !== "boolean") throw new Error("Claude didn't say whether the pick is good enough.");
}

async function maxImages(host) {
  try {
    const m = Number(((i) => i?.maxCount ?? i?.max)((await host.claude.limits())?.images));
    return Number.isFinite(m) && m >= 1 ? Math.floor(m) : DEFAULT_MAX_IMAGES;
  } catch {
    return DEFAULT_MAX_IMAGES;
  }
}

export async function pickTake(host, { asset, takes: all, dir }) {
  if (!all?.length) throw new ClaudeError("invalid", "There are no takes to choose from.");
  if (!(await canSendImages(host))) {
    const takes = all;
    const sorted = [...takes].sort((a, b) => b.n - a.n);
    return { n: sorted[0].n, runnerUp: sorted[1]?.n ?? null, goodEnough: true, reason: NO_PICTURES_REASON };
  }
  const max = await maxImages(host);
  const takes = [...all].sort((a, b) => b.n - a.n).slice(0, max).sort((a, b) => a.n - b.n); // newest `max` takes, in order
  const count = Math.min(3, Math.floor(max / takes.length));
  const paths = [], listed = [];
  for (const t of takes) {
    // dir: the folder for the stills (the film's tmp folder); without it they sit beside the take.
    const base = dir ? join(dir, `${asset.id}_t${t.n}`) : String(t.file).replace(/\.[^.\\/]+$/, "");
    const stills = await stillsFor(host, t.file, { lengthS: t.lengthS, outBase: base, count });
    listed.push({ n: t.n, tool: t.tool, stills: stills.map((_, i) => paths.length + i + 1) });
    paths.push(...stills);
  }
  const ns = takes.map((t) => t.n);
  const out = await askJson(host, {
    instructions: PICK_INSTRUCTIONS,
    data: { asset: { id: asset.id, desc: asset.desc, line: asset.line }, takes: listed },
    images: await readImages(host, paths),
    tier: "default",
    validate: (o) => checkPick(o, ns, { goodEnough: true }),
  });
  return { n: out.pick, runnerUp: out.runnerUp ?? null, reason: out.reason.trim(), goodEnough: out.goodEnough };
}

export async function pickScore(host, { brief, filmS, takes }) {
  if (!takes?.length) throw new ClaudeError("invalid", "There are no score takes to choose from.");
  const ns = takes.map((t) => t.n);
  const out = await askJson(host, {
    instructions: SCORE_INSTRUCTIONS,
    data: { brief, filmS, takes: takes.map((t) => ({ n: t.n, lengthS: t.lengthS, meanDb: t.meanDb, peakDb: t.peakDb, quiet: !!t.quiet })) },
    tier: "default",
    validate: (o) => checkPick(o, ns, {}),
  });
  return { n: out.pick, runnerUp: out.runnerUp ?? null, reason: out.reason.trim() };
}
