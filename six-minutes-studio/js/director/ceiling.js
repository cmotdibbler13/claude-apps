// The credit ceiling: what the director may spend on Higgsfield, never more than the user approved.
// Estimates are free to ask. A shot may need two Higgsfield takes, a presenter clip one.
import { pictures } from "./plan.js";
import { shotParams } from "../tools/higgsfield.js";
import { clipParams, clipSeconds, clipPrompt, lineLengthS } from "../presenter.js";

const FALLBACK = new Set(["broll", "lineart"]);
const ask = async (estimate, tool, params) => {
  try { const v = await estimate(tool, { params }); return Number.isFinite(v) ? v : null; } catch { return null; }
};

// estimate(tool, input) -> Promise<number|null>. Returns { shots: {[id]: n|null}, clips: {[id]: n|null} }.
export async function estimateAll(estimate, state, { settings, transcript }) {
  const library = state.director?.library ?? {};
  const shots = {}, clips = {};
  const jobs = [];
  for (const a of pictures(state)) {
    if (!FALLBACK.has(a.kind) || library[a.id]?.match) continue;
    const video = a.kind === "broll";
    const params = shotParams(settings, a.kind, a.draftPrompt ?? a.desc ?? "");
    jobs.push(ask(estimate, video ? "estimate_video_cost" : "estimate_image_cost", params).then((v) => { shots[a.id] = v; }));
  }
  for (const a of (state.assets ?? [])) {
    if (a.kind !== "presenter" || a.removedAt) continue;
    const len = lineLengthS(transcript, a.lineId);
    const params = len == null ? null : clipParams({ seconds: clipSeconds(len), prompt: clipPrompt() });
    jobs.push((params ? ask(estimate, "estimate_video_cost", params) : Promise.resolve(null)).then((v) => { clips[a.id] = v; }));
  }
  await Promise.all(jobs);
  return { shots, clips };
}

// Two Higgsfield takes per shot, one per clip. unknown = estimates that could not be had (counted as 0).
export function proposedCeiling(estimates) {
  let total = 0, unknown = 0;
  const add = (v, times) => { if (typeof v === "number") total += v * times; else unknown++; };
  for (const v of Object.values(estimates?.shots ?? {})) add(v, 2);
  for (const v of Object.values(estimates?.clips ?? {})) add(v, 1);
  return { total, unknown };
}

export function addSpend(director, cost) {
  if (!Number.isFinite(cost)) throw new Error("Cannot record spend: the cost is not a number.");
  return { ...director, spent: (director.spent ?? 0) + cost };
}

export const raise = (director, by) => {
  if (!(Number.isFinite(by) && by > 0)) throw new Error("Raise by a positive number of credits.");
  return { ...director, ceiling: (director.ceiling ?? 0) + by, raiseNeed: null };
};
