import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { ClaudeError } from "../js/claude.js";
import { searchWords, clipsForWords, WORDS_INSTRUCTIONS } from "../js/archiveclaude.js";

const host = (reply) => {
  const h = new FakeHost();
  h.seen = [];
  h.claudeScript((kind, input, opts) => {
    h.seen.push({ kind, input, opts });
    return structuredClone(reply);
  });
  return h;
};
const dataOf = (seen) => JSON.parse(seen.input.split("DATA (JSON):\n")[1].split("\n\nAnswer with JSON only.")[0]);

test("a good reply passes through and the data is small", async () => {
  const h = host({ words: ["Royal Charter wreck 1859 engraving", "Royal Charter storm 1859 painting"], where: "clips 1, 3" });
  const clips = [{ n: 1, text: "A storm sank the Royal Charter." }];
  const out = await searchWords(h, { item: "The Royal Charter", film: "Shipping", clips });
  assert.deepEqual(out, { words: ["Royal Charter wreck 1859 engraving", "Royal Charter storm 1859 painting"], where: "clips 1, 3" });
  assert.deepEqual(dataOf(h.seen[0]), { item: "The Royal Charter", film: "Shipping", clips });
  assert.match(h.seen[0].input, /British|colour|two/i);
  assert.ok(WORDS_INSTRUCTIONS.includes("exactly two"));
});

test("an empty where is fine", async () => {
  const h = host({ words: ["a", "b"], where: "" });
  assert.equal((await searchWords(h, { item: "x", film: "f", clips: [] })).where, "");
});

for (const [name, reply] of [
  ["one search", { words: ["only one"], where: "" }],
  ["200-char search", { words: ["x".repeat(200), "ok"], where: "" }],
  ["empty search", { words: ["ok", " "], where: "" }],
  ["missing where", { words: ["a", "b"] }],
]) {
  test(`rejects ${name}`, async () => {
    await assert.rejects(searchWords(host(reply), { item: "x", film: "f", clips: [] }), (e) => e instanceof ClaudeError && e.code === "invalid");
  });
}

test("clipsForWords numbers narration, empty for no script", () => {
  assert.deepEqual(clipsForWords(null), []);
  const script = { sections: [{ clips: [{ narration: "One." }] }, { clips: [{ narration: "Two." }] }] };
  assert.deepEqual(clipsForWords(script), [{ n: 1, text: "One." }, { n: 2, text: "Two." }]);
});
