import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { quickMixArgs, quickMix } from "../js/tools/quickmix.js";

const OUT = "S:\\Film A\\studio\\score_previews\\a.wav";

test("quick mix args duck the score under the voice", () => {
  const args = quickMixArgs({ voice: "v.wav", score: "s.wav", out: OUT });
  assert.ok(args.join(" ").includes("sidechaincompress"));
  assert.equal(args[args.indexOf("-t") + 1], "60");
  const ins = args.map((a, i) => (a === "-i" ? args[i + 1] : null)).filter(Boolean);
  assert.deepEqual(ins, ["v.wav", "s.wav"]);
  assert.ok(args.join(" ").includes("volume=-26dB"));
  assert.equal(args[args.indexOf("-ar") + 1], "48000");
  assert.equal(args[args.indexOf("-ac") + 1], "2");
  assert.equal(args.at(-1), OUT);
  const q = quickMixArgs({ voice: "v", score: "s", out: "o", seconds: 30, musicDb: -20 });
  assert.equal(q[q.indexOf("-t") + 1], "30");
  assert.ok(q.join(" ").includes("volume=-20dB"));
});

test("an existing preview is not replaced", async () => {
  const h = new FakeHost();
  await h.fs.mkdir("S:\\Film A\\studio\\score_previews");
  await h.fs.write(OUT, "keep");
  let ran = 0;
  h.spawnScript((c, a, o, p) => { ran++; p.exit(0); });
  assert.equal(await quickMix(h, { voice: "v.wav", score: "s.wav", out: OUT }), OUT);
  assert.equal(ran, 0);
  assert.equal(await h.fs.read(OUT, "utf8"), "keep");
});

test("a new preview is made by ffmpeg through a part file", async () => {
  const h = new FakeHost();
  await h.fs.mkdir("S:\\Film A\\studio\\score_previews");
  let seen;
  h.spawnScript(async (c, a, o, p) => { seen = a; await h.fs.write(a.at(-1), "wav"); p.exit(0); });
  assert.equal(await quickMix(h, { voice: "v.wav", score: "s.wav", out: OUT }), OUT);
  assert.notEqual(seen.at(-1), OUT);
  assert.equal(await h.fs.read(OUT, "utf8"), "wav");
  assert.equal(await h.fs.exists(seen.at(-1)), false);
});

test("a failed ffmpeg leaves no preview and says why", async () => {
  const h = new FakeHost();
  h.spawnScript((c, a, o, p) => { p.err("boom"); p.exit(1); });
  await assert.rejects(quickMix(h, { voice: "v", score: "s", out: OUT }), /boom/);
  assert.equal(await h.fs.exists(OUT), false);
});
