import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { needsPreview, hasAlpha, previewArgs, previewPath, parseProgress, createPreviews, prunePreviews, ffmpegTranscode, ffmpegAvailable } from "../preview.mjs";

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), "fn-prev-"));

test("needsPreview picks out the editing formats the app can't play", () => {
  for (const c of ["prores", "dnxhd", "qtrle", "png", "ProRes"]) assert.equal(needsPreview(c), true, c);
  for (const c of ["h264", "vp9", "av1", "hevc", "", null, undefined]) assert.equal(needsPreview(c), false, String(c));
});

test("hasAlpha knows which pixel formats carry transparency", () => {
  for (const f of ["yuva444p10le", "yuva444p12le", "argb", "rgba", "gbrap", "bgra"]) assert.equal(hasAlpha(f), true, f);
  for (const f of ["yuv422p10le", "yuv420p", "rgb24", "", null]) assert.equal(hasAlpha(f), false, String(f));
});

test("previewArgs keeps every frame, caps the width and writes to the given file", () => {
  const a = previewArgs({ input: "in.mov", output: "out.tmp", pixFmt: "yuv422p10le" });
  const after = (flag) => a[a.indexOf(flag) + 1];
  assert.equal(after("-i"), "in.mov");
  assert.equal(after("-fps_mode"), "passthrough");
  assert.equal(after("-c:v"), "libx264");
  assert.equal(after("-pix_fmt"), "yuv420p");
  assert.equal(after("-g"), "15");
  assert.equal(after("-f"), "mp4");
  assert.equal(after("-vf"), "scale=w='trunc(min(1920,iw)/2)*2':h=-2");  // H.264 needs an even width
  assert.equal(after("-ac"), "2");  // any number of sound channels is mixed down to stereo
  assert.equal(a.at(-1), "out.tmp");
  assert.ok(a.includes("-progress"));
});

test("previewArgs puts a transparent layer over black", () => {
  const vf = (pixFmt) => { const a = previewArgs({ input: "i", output: "o", pixFmt }); return a[a.indexOf("-vf") + 1]; };
  assert.match(vf("yuva444p10le"), /^format=yuva444p,premultiply=inplace=1,scale=/);
  assert.doesNotMatch(vf("yuv422p10le"), /premultiply/);
});

test("previewPath is steady for the same file and changes when the file is rendered again", () => {
  const dir = path.resolve("/cache");
  const a = previewPath(dir, "S:\\films\\layer.mov", { size: 100, mtimeMs: 1000 });
  assert.equal(a, previewPath(dir, "S:\\films\\layer.mov", { size: 100, mtimeMs: 1000 }));
  assert.notEqual(a, previewPath(dir, "S:\\films\\layer.mov", { size: 100, mtimeMs: 2000 }));
  assert.notEqual(a, previewPath(dir, "S:\\films\\other.mov", { size: 100, mtimeMs: 1000 }));
  assert.equal(path.dirname(a), dir);
  assert.match(path.basename(a), /^layer-[0-9a-f]{16}\.mp4$/);
});

test("parseProgress reads ffmpeg's progress as a percentage that never claims to be finished", () => {
  assert.equal(parseProgress("frame=10\nout_time_us=2000000\nprogress=continue\n", 4), 50);
  assert.equal(parseProgress("out_time_us=1000000\nout_time_us=3000000\n", 4), 75);
  assert.equal(parseProgress("out_time_us=9000000\n", 4), 99);
  assert.equal(parseProgress("out_time_us=N/A\n", 4), null);
  assert.equal(parseProgress("out_time_us=2000000\n", 0), null);
});

const fakeVideo = async (dir, name = "layer.mov") => { const f = path.join(dir, name); await fs.writeFile(f, "prores bytes"); return f; };

test("a preview goes from none, to working with a percentage, to ready", async () => {
  const dir = await tmp();
  try {
    const file = await fakeVideo(dir);
    let finish, seen;
    const transcode = ({ input, output, pixFmt, duration, onProgress }) => { seen = { input, pixFmt, duration }; onProgress(40); return new Promise((r) => { finish = async () => { await fs.writeFile(output, "mp4 bytes"); r(); }; }); };
    const p = createPreviews({ cacheDir: path.join(dir, "cache"), transcode, available: async () => true });
    assert.deepEqual(await p.status(file), { state: "none" });
    assert.equal(await p.file(file), null);
    assert.equal((await p.start(file, { pixFmt: "yuva444p10le", duration: 4 })).state, "working");
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(seen, { input: file, pixFmt: "yuva444p10le", duration: 4 });
    assert.deepEqual(await p.status(file), { state: "working", percent: 40 });
    seen = null;
    assert.deepEqual(await p.start(file, {}), { state: "working", percent: 40 });  // a second click joins the first
    assert.equal(seen, null);
    await finish(); await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(await p.status(file), { state: "ready" });
    assert.equal(await fs.readFile(await p.file(file), "utf8"), "mp4 bytes");
    assert.deepEqual((await fs.readdir(path.join(dir, "cache"))).filter((f) => !f.endsWith(".mp4")), []);
    // A fresh start of the app finds the copy that is already there.
    const again = createPreviews({ cacheDir: path.join(dir, "cache"), transcode: () => assert.fail("should not run again"), available: async () => true });
    assert.deepEqual(await again.status(file), { state: "ready" });
    assert.deepEqual(await again.start(file, {}), { state: "ready" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("a preview that fails says why, leaves nothing behind and can be tried again", async () => {
  const dir = await tmp();
  try {
    const file = await fakeVideo(dir);
    let fail = true;
    const transcode = async ({ output }) => { await fs.writeFile(output, "half"); if (fail) throw new Error("Invalid data found"); };
    const p = createPreviews({ cacheDir: path.join(dir, "cache"), transcode, available: async () => true });
    await p.start(file, {}); await new Promise((r) => setTimeout(r, 30));
    const s = await p.status(file);
    assert.equal(s.state, "failed"); assert.match(s.error, /Invalid data/);
    assert.deepEqual(await fs.readdir(path.join(dir, "cache")), []);
    fail = false;
    await p.start(file, {}); await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(await p.status(file), { state: "ready" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("without ffmpeg a preview is unavailable, and a missing file is none", async () => {
  const dir = await tmp();
  try {
    const file = await fakeVideo(dir);
    const none = createPreviews({ cacheDir: path.join(dir, "cache"), transcode: () => assert.fail("no ffmpeg"), available: async () => false });
    assert.deepEqual(await none.status(file), { state: "unavailable" });
    assert.deepEqual(await none.start(file, {}), { state: "unavailable" });
    const p = createPreviews({ cacheDir: path.join(dir, "cache"), transcode: async () => {}, available: async () => true });
    assert.deepEqual(await p.status(path.join(dir, "gone.mov")), { state: "none" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("prunePreviews deletes copies not used for a month and half-made leftovers, and keeps recent ones", async () => {
  const dir = await tmp();
  try {
    const day = 24 * 3600 * 1000, now = Date.now();
    for (const [name, age] of [["old-0000000000000000.mp4", 40], ["new-1111111111111111.mp4", 2], ["half-2222222222222222.mp4.tmp", 0]]) {
      const f = path.join(dir, name); await fs.writeFile(f, "x"); const t = new Date(now - age * day); await fs.utimes(f, t, t);
    }
    await prunePreviews(dir, 30 * day, now);
    assert.deepEqual(await fs.readdir(dir), ["new-1111111111111111.mp4"]);
    await prunePreviews(path.join(dir, "never-existed"), 30 * day, now);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

const haveFfmpeg = await ffmpegAvailable();
test("real ffmpeg: a ProRes 4444 layer with transparency becomes an H.264 copy with the same frames", { skip: !haveFfmpeg && "ffmpeg is not installed" }, async () => {
  const dir = await tmp();
  try {
    const src = path.join(dir, "layer.mov"), out = path.join(dir, "copy.tmp");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:duration=1,format=yuva444p10le", "-c:v", "prores_ks", "-profile:v", "4444", src], { windowsHide: true });
    const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=codec_name,pix_fmt,nb_read_frames,r_frame_rate", "-of", "json", f], { windowsHide: true })).streams[0];
    const before = probe(src);
    assert.equal(before.codec_name, "prores");
    const seen = [];
    await ffmpegTranscode({ input: src, output: out, pixFmt: before.pix_fmt, duration: 1, onProgress: (n) => seen.push(n) });
    const after = probe(out);
    assert.equal(after.codec_name, "h264");
    assert.equal(after.pix_fmt, "yuv420p");
    assert.equal(after.nb_read_frames, before.nb_read_frames);
    assert.equal(after.r_frame_rate, before.r_frame_rate);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("real ffmpeg: a file it can't read fails with a reason", { skip: !haveFfmpeg && "ffmpeg is not installed" }, async () => {
  const dir = await tmp();
  try {
    const src = await fakeVideo(dir);
    await assert.rejects(ffmpegTranscode({ input: src, output: path.join(dir, "o.tmp"), pixFmt: null, duration: 1, onProgress: () => {} }), /\S/);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("two requests for the same copy at the same moment make it once", async () => {
  const dir = await tmp();
  try {
    const file = await fakeVideo(dir);
    let runs = 0;
    const p = createPreviews({ cacheDir: path.join(dir, "cache"), transcode: async ({ output }) => { runs++; await new Promise((r) => setTimeout(r, 30)); await fs.writeFile(output, "x"); }, available: async () => true });
    const [a, b] = await Promise.all([p.start(file, {}), p.start(file, {})]);
    assert.equal(a.state, "working"); assert.equal(b.state, "working");
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(runs, 1);
    assert.deepEqual(await p.status(file), { state: "ready" });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("real ffmpeg: an odd-width Animation layer with 16 sound channels still gets a copy", { skip: !haveFfmpeg && "ffmpeg is not installed" }, async () => {
  const dir = await tmp();
  try {
    const src = path.join(dir, "odd.mov"), out = path.join(dir, "copy.tmp");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=853x480:rate=25:duration=1,format=argb", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
      "-c:v", "qtrle", "-ac", "16", "-c:a", "pcm_s16le", src], { windowsHide: true });
    const probe = (f) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=codec_name,width,nb_read_frames", "-of", "json", f], { windowsHide: true })).streams[0];
    const before = probe(src);
    assert.equal(before.width, 853);
    await ffmpegTranscode({ input: src, output: out, pixFmt: "argb", duration: 1 });
    const after = probe(out);
    assert.equal(after.codec_name, "h264");
    assert.equal(after.width, 852);
    assert.equal(after.nb_read_frames, before.nb_read_frames);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("real ffmpeg: a failure gives ffmpeg's actual reason, without its log prefix", { skip: !haveFfmpeg && "ffmpeg is not installed" }, async () => {
  const dir = await tmp();
  try {
    const src = await fakeVideo(dir);
    await assert.rejects(ffmpegTranscode({ input: src, output: path.join(dir, "o.tmp"), pixFmt: null, duration: 1 }),
      (e) => { assert.doesNotMatch(e.message, /^\[/); assert.doesNotMatch(e.message, /Nothing was written/); assert.ok(e.message.length > 8); return true; });
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
