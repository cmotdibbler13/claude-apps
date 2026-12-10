// Library match: before making a new clip, ask Claude whether a clip already in the user's B-roll library fits.
import { askJson } from "../claude.js";
import { join } from "../paths.js";

export const NO_MATCH_REASON = "Nothing in the library like this.";
const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "into", "over", "under", "was", "were", "are", "has", "have", "its", "their", "his", "her", "out", "off", "all", "but", "not", "you", "one", "who", "what", "when", "then"]);
const words = (...parts) => new Set(parts.flat().join(" ").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const asList = (v) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;]/) : []);

// Live clips in the library (not rejected), best shared words first. Clips with no word in common are left out.
export function candidates(entries, asset, max = 40) {
  const want = words(asset?.desc ?? "", asset?.line ?? "");
  return (entries ?? [])
    .filter((e) => e && typeof e === "object" && e.in_library === true && e.status !== "rejected" && e.id)
    .map((e, i) => {
      let score = 0;
      for (const w of words(e.description ?? "", asList(e.tags), e.setting ?? "", e.period ?? "")) if (want.has(w)) score++;
      return { e, score, i };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map((x) => x.e);
}

export const MATCH_INSTRUCTIONS = [
  "You are checking the filmmaker's B-roll library of approved clips from earlier films for a documentary (dark, calm, precise).",
  "DATA.asset is the picture wanted (desc, and the line of narration it sits under). DATA.candidates are clips already in the library (id, description, setting, period, tags).",
  "Pick one clip only if it could go in the film in place of a new one: right subject and setting, and nothing in it that would look wrong under that line. Otherwise answer null.",
  'Answer {"id": "<candidate id>" | null, "reason": "<one plain sentence>"}.',
].join("\n");

export async function matchLibrary(host, { asset, entries, root }) {
  const list = candidates(entries, asset);
  if (!list.length) return { match: null, reason: NO_MATCH_REASON };
  const byId = new Map(list.map((e) => [e.id, e]));
  const r = await askJson(host, {
    instructions: MATCH_INSTRUCTIONS,
    data: {
      asset: { id: asset.id, desc: asset.desc, line: asset.line },
      candidates: list.map((e) => ({ id: e.id, description: e.description, setting: e.setting, period: e.period, tags: e.tags })),
    },
    tier: "quick",
    validate: (v) => {
      if (!v || typeof v !== "object") throw new Error("Claude's answer wasn't an object.");
      if (v.id !== null && !byId.has(v.id)) throw new Error("Claude picked a clip that isn't a candidate.");
      if (typeof v.reason !== "string" || !v.reason.trim()) throw new Error("Claude gave no reason.");
    },
  });
  if (r.id === null) return { match: null, reason: r.reason.trim() };
  const e = byId.get(r.id);
  return { match: { id: e.id, file: join(root, e.library_path), description: e.description }, reason: r.reason.trim() };
}
