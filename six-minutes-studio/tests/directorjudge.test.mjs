import { test } from "node:test";
import assert from "node:assert/strict";
import { FakeHost } from "./fake-host.mjs";
import { ClaudeError } from "../js/claude.js";
import { stillArgs, stillsFor, pickTake, pickScore, PICK_INSTRUCTIONS, SCORE_INSTRUCTIONS } from "../js/director/judge.js";

const DIR = "S:\\Film A\\studio\\media";
const png = new Uint8Array([137, 80, 78, 71]);

function setup({ images = true, answer } = {}) {
  const host = new FakeHost();
  host.limitsScript(() => (images ? { images: { maxCount: 6 } } : {}));
  const procs = [], asks = [];
  host.fs.mkdir(DIR);
  host.spawnScript(async (cmd, args, opts, p) => {
    procs.push({ cmd, args });
    await host.fs.write(args[args.length - 1], png);
    p.exit(0);
  });
  host.claudeScript((kind, input, opts) => { asks.push({ input, opts }); return typeof answer === "function" ? answer(input, opts) : answer; });
  return { host, procs, asks };
}

test("stillArgs is the plain ffmpeg still command", () => {
  assert.deepEqual(stillArgs("a.mp4", "b.png", 5), ["-y", "-ss", "5", "-i", "a.mp4", "-frames:v", "1", "-vf", "scale=640:-2", "b.png"]);
});

test("stills from a video at 10, 50 and 90 per cent", async () => {
  const t = setup();
  const out = await stillsFor(t.host, DIR + "\\HF-01_t1.mp4", { lengthS: 10, outBase: DIR + "\\HF-01_t1" });
  assert.deepEqual(t.procs.map((p) => p.args[p.args.indexOf("-ss") + 1]), ["1", "5", "9"]);
  assert.deepEqual(out, [DIR + "\\HF-01_t1_s1.png", DIR + "\\HF-01_t1_s2.png", DIR + "\\HF-01_t1_s3.png"]);
});

test("stills already there are not made again", async () => {
  const t = setup();
  await t.host.fs.mkdir(DIR);
  await t.host.fs.write(DIR + "\\x_s2.png", png);
  await stillsFor(t.host, DIR + "\\x.mp4", { lengthS: 10, outBase: DIR + "\\x" });
  assert.equal(t.procs.length, 2);
});

test("a still image is its own still", async () => {
  const t = setup();
  assert.deepEqual(await stillsFor(t.host, DIR + "\\a.png", { lengthS: 0, outBase: DIR + "\\a" }), [DIR + "\\a.png"]);
  assert.equal(t.procs.length, 0);
});

const asset = { id: "HF-01", desc: "harbour at dusk", line: "The harbour was quiet." };
const takes = [
  { n: 1, tool: "comfy", file: DIR + "\\HF-01_t1.png", lengthS: 0 },
  { n: 2, tool: "comfy", file: DIR + "\\HF-01_t2.mp4", lengthS: 10 },
];

async function withFiles(t) {
  await t.host.fs.mkdir(DIR);
  await t.host.fs.write(takes[0].file, png);
  await t.host.fs.write(takes[1].file, "v");
}

test("pick sends stills in take order and says which belong to which", async () => {
  const t = setup({ answer: () => ({ pick: 2, runnerUp: 1, reason: "Better light.", goodEnough: true }) });
  await withFiles(t);
  const r = await pickTake(t.host, { asset, takes, dir: DIR });
  assert.deepEqual(r, { n: 2, runnerUp: 1, reason: "Better light.", goodEnough: true });
  assert.equal(t.asks[0].opts.images.length, 4);
  assert.equal(t.asks[0].opts.tier, "default");
  assert.match(t.asks[0].input, /"stills":\[1\]/);
  assert.match(t.asks[0].input, /"stills":\[2,3,4\]/);
});

test("pick is one of the takes", async () => {
  const t = setup({ answer: () => ({ pick: 7, runnerUp: null, reason: "x", goodEnough: true }) });
  await withFiles(t);
  await assert.rejects(pickTake(t.host, { asset, takes, dir: DIR }), (e) => e instanceof ClaudeError && e.code === "invalid");
});

test("runner-up, reason and goodEnough are checked", async () => {
  for (const bad of [
    { pick: 1, runnerUp: 9, reason: "x", goodEnough: true },
    { pick: 1, runnerUp: 1, reason: "x", goodEnough: true },
    { pick: 1, runnerUp: null, reason: "  ", goodEnough: true },
    { pick: 1, runnerUp: null, reason: "x", goodEnough: "yes" },
  ]) {
    const t = setup({ answer: () => bad });
    await withFiles(t);
    await assert.rejects(pickTake(t.host, { asset, takes, dir: DIR }), (e) => e.code === "invalid");
  }
});

test("no pictures: newest take, no question asked", async () => {
  const t = setup({ images: false, answer: () => assert.fail("asked") });
  const r = await pickTake(t.host, { asset, takes, dir: DIR });
  assert.deepEqual(r, { n: 2, runnerUp: 1, goodEnough: true, reason: "Claude couldn't look at the pictures, so pick at the contact sheet." });
  assert.equal(t.asks.length, 0);
});

test("instructions carry the picture rules", () => {
  for (const w of ["dark documentary", "single-weight", "pure black", "no fill", "no text", "no frame", "logos", "hands", "goodEnough"]) assert.match(PICK_INSTRUCTIONS, new RegExp(w));
  assert.match(SCORE_INSTRUCTIONS, /can't hear/);
  assert.match(SCORE_INSTRUCTIONS, /10%/);
});

const scoreTakes = [
  { n: 1, lengthS: 300, meanDb: -18, peakDb: -1, quiet: false },
  { n: 2, lengthS: 360, meanDb: -22, peakDb: -4, quiet: false },
];

test("score pick from measurements", async () => {
  const t = setup({ answer: () => ({ pick: 2, runnerUp: 1, reason: "Right length." }) });
  const r = await pickScore(t.host, { brief: "slow strings", filmS: 360, takes: scoreTakes });
  assert.deepEqual(r, { n: 2, runnerUp: 1, reason: "Right length." });
  const data = JSON.parse(t.asks[0].input.split("DATA (JSON):\n")[1].split("\n\nAnswer")[0]);
  assert.equal(data.filmS, 360);
  assert.equal(data.takes[0].lengthS, 300);
  assert.equal(data.takes[1].meanDb, -22);
});

test("score pick must be one of the takes", async () => {
  const t = setup({ answer: () => ({ pick: 5, runnerUp: null, reason: "x" }) });
  await assert.rejects(pickScore(t.host, { brief: "b", filmS: 1, takes: scoreTakes }), (e) => e.code === "invalid");
});

test("stills per take follow the image limit", async () => {
  const four = [1, 2, 3, 4].map((n) => ({ n, tool: "comfy", file: DIR + `\\T${n}.mp4`, lengthS: 10 }));
  const t = setup({ answer: () => ({ pick: 4, runnerUp: 3, reason: "ok", goodEnough: true }) });
  t.host.limitsScript(() => ({ images: { maxCount: 6 } }));
  for (const x of four) await t.host.fs.write(x.file, "v");
  await pickTake(t.host, { asset, takes: four, dir: DIR });
  assert.equal(t.asks[0].opts.images.length, 4); // 1 still each, the middle one
  assert.deepEqual(t.procs.map((p) => p.args[p.args.indexOf("-ss") + 1]), ["5", "5", "5", "5"]);
});

test("more takes than the limit: only the newest are compared", async () => {
  const four = [1, 2, 3, 4].map((n) => ({ n, tool: "comfy", file: DIR + `\\T${n}.png`, lengthS: 0 }));
  const t = setup({ answer: () => ({ pick: 3, runnerUp: 4, reason: "ok", goodEnough: true }) });
  t.host.limitsScript(() => ({ images: { maxCount: 2 } }));
  for (const x of four) await t.host.fs.write(x.file, png);
  await pickTake(t.host, { asset, takes: four, dir: DIR });
  assert.equal(t.asks[0].opts.images.length, 2);
  assert.doesNotMatch(t.asks[0].input, /"n":1,|"n":2,/);
});

test("a webp take is its own still", async () => {
  const t = setup();
  assert.deepEqual(await stillsFor(t.host, DIR + "\\a.webp", { lengthS: 0, outBase: DIR + "\\a" }), [DIR + "\\a.webp"]);
});

test("no takes: same error whether or not pictures can be sent", async () => {
  for (const images of [true, false]) {
    const t = setup({ images });
    await assert.rejects(pickTake(t.host, { asset, takes: [], dir: DIR }), (e) => e instanceof ClaudeError && e.code === "invalid");
  }
});

test("stills go into the folder given, never beside the takes", async () => {
  const stills = "S:\\Film A\\studio\\tmp\\director_stills";
  const t = setup({ answer: () => ({ pick: 2, runnerUp: 1, reason: "ok", goodEnough: true }) });
  await withFiles(t);
  await t.host.fs.mkdir(stills);
  await pickTake(t.host, { asset, takes, dir: stills });
  assert.deepEqual(t.procs.map((p) => p.args[p.args.length - 1]), [1, 2, 3].map((i) => `${stills}\\${asset.id}_t2_s${i}.png`));
});
