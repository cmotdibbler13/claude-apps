// Search words from Claude for one archive picture item.
import { askJson } from "./claude.js";
import { clipList } from "./part1script.js";

export const WORDS_INSTRUCTIONS = [
  "You help a documentary maker find an archive picture on Wikimedia Commons.",
  "DATA gives one archive item, the film title, and the film's clips (n = clip number, text = narration).",
  'Reply as JSON: {"words": [search1, search2], "where": text}.',
  "Give exactly two short searches, in English, each different from the other.",
  'Use plain period words such as "engraving", "photograph", "map" or "painting", and the year when it is known.',
  "No quotation marks and no search operators.",
  '"where" names the clips whose narration mentions the item, written like "clips 3, 7" (or "clip 3" for one).',
  'Use "" when no clip mentions it.',
].join("\n");

const text = (v) => typeof v === "string";

function validate(out) {
  const w = out?.words;
  if (!Array.isArray(w) || w.length !== 2) throw new Error("Expected exactly two searches.");
  for (const s of w) {
    if (!text(s) || !s.trim()) throw new Error("A search was empty.");
    if (s.length > 80) throw new Error("A search was longer than 80 characters.");
  }
  if (!text(out.where)) throw new Error("`where` must be text.");
}

export function clipsForWords(script) {
  return clipList(script).map(({ n, clip }) => ({ n, text: String(clip?.narration ?? "") }));
}

export function searchWords(host, { item, film, clips }) {
  return askJson(host, { instructions: WORDS_INSTRUCTIONS, data: { item, film, clips: clips ?? [] }, validate });
}
